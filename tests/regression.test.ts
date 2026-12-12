import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import dns from "node:dns";
import type { AddressInfo } from "node:net";

process.env.SKIP_SERVER_LISTEN = "1";

import {
  createServerApp,
  classifySmtpError,
  isAmbiguousSmtpDeliveryError,
  resolveCanonicalOrigin,
  signUnsubscribeToken,
  signClickTrackToken,
  buildUnsubscribeHeaders,
} from "../server";
import { evaluate10Rules } from "../src/lib/studioQa";

function makeTempDbPath(): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cea-reg-test-"));
  return { dir, dbPath: path.join(dir, "test_state.db") };
}

async function withServer(
  opts: {
    dbPath?: string;
    unsubscribeSecret?: string;
    configuredAppUrl?: string;
    nodeEnv?: string;
    firestoreConfig?: { projectId?: string; databaseId?: string };
    smtpTransportFactory?: () => any;
  },
  fn: (ctx: {
    baseUrl: string;
    unsubscribeSecret: string;
    acquireIdempotencyLock: (key: string, sentTtlMs?: number, uid?: string, idToken?: string) => Promise<any>;
    completeIdempotencyLock: (key: string, messageId?: string, threadId?: string, uid?: string, idToken?: string) => Promise<void>;
    checkAndConsumeQuota: (uid: string, category: "send" | "ai" | "dns" | "suppression", units: number, idToken?: string) => Promise<any>;
    isSuppressedEmail: (uid: string, email: string, idToken?: string) => Promise<boolean>;
    processDueScheduledJobs: (onlyUserUid?: string, idToken?: string) => Promise<any[]>;
    featureStore: any;
    db: any;
  }) => Promise<void>
) {
  const tmp = opts.dbPath || opts.nodeEnv === "production" ? null : makeTempDbPath();
  const dbPath = opts.dbPath || tmp?.dbPath;
  const ctx = await createServerApp({
    dbPath,
    unsubscribeSecret: opts.unsubscribeSecret,
    configuredAppUrl: opts.configuredAppUrl ?? "https://app.example.com",
    nodeEnv: opts.nodeEnv,
    firestoreConfig: opts.firestoreConfig,
    smtpTransportFactory: opts.smtpTransportFactory,
    authVerifier: async (token: string) => {
      if (token === "token-user-a" || token === "fb-token-a") return { uid: "user-a", email: "a@studio.test" };
      if (token === "token-user-b" || token === "fb-token-b") return { uid: "user-b", email: "b@studio.test" };
      if (token === "token-user-c" || token === "fb-token-c") return { uid: "user-c", email: "c@studio.test" };
      return null;
    },
  });

  const server = ctx.app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await fn({
      baseUrl,
      unsubscribeSecret: ctx.unsubscribeSecret,
      acquireIdempotencyLock: ctx.acquireIdempotencyLock,
      completeIdempotencyLock: ctx.completeIdempotencyLock,
      checkAndConsumeQuota: ctx.checkAndConsumeQuota,
      isSuppressedEmail: ctx.isSuppressedEmail,
      processDueScheduledJobs: ctx.processDueScheduledJobs,
      featureStore: ctx.featureStore,
      db: ctx.db,
    });
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      ctx.db?.close();
    } catch {}
    if (tmp) {
      fs.rmSync(tmp.dir, { recursive: true, force: true });
    }
  }
}

test("RFC 8058 unsubscribe: GET does not mutate; POST suppresses; invalid token rejected", async () => {
  await withServer({ unsubscribeSecret: "test-secret-123" }, async ({ baseUrl, unsubscribeSecret, isSuppressedEmail }) => {
    const email = "founder@brand.test";
    const uid = "user-a";
    const token = signUnsubscribeToken(email, unsubscribeSecret, uid);

    // 1. Link scanner GET must never mutate state
    const getRes = await fetch(
      `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}&uid=${uid}`
    );
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get("cache-control"), "no-store");
    const html = await getRes.text();
    assert.match(html, /<form method="POST" action="\/api\/unsubscribe"/);
    assert.equal(await isSuppressedEmail(uid, email), false);

    // 2. Tampered token rejected
    const badRes = await fetch(
      `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(email)}&token=tampered&uid=${uid}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }
    );
    assert.equal(badRes.status, 400);
    assert.equal(await isSuppressedEmail(uid, email), false);

    // 3. Valid RFC 8058 POST suppresses recipient cleanly
    const postRes = await fetch(
      `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}&uid=${uid}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }
    );
    assert.equal(postRes.status, 200);
    const json = (await postRes.json()) as { success: boolean; email: string };
    assert.equal(json.success, true);
    assert.equal(await isSuppressedEmail(uid, email), true);
  });
});

test("Persisted unsubscribe secret survives server restart on SQLite", async () => {
  const { dir, dbPath } = makeTempDbPath();
  let issuedToken = "";
  const email = "persist@brand.test";

  try {
    await withServer({ dbPath }, async ({ unsubscribeSecret }) => {
      issuedToken = signUnsubscribeToken(email, unsubscribeSecret, "user-a");
    });

    await withServer({ dbPath }, async ({ baseUrl, isSuppressedEmail }) => {
      const postRes = await fetch(
        `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(issuedToken)}&uid=user-a`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "List-Unsubscribe=One-Click",
        }
      );
      assert.equal(postRes.status, 200);
      assert.equal(await isSuppressedEmail("user-a", email), true);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Canonical origin prefers validated HTTPS APP_URL over Host headers", () => {
  const origin = resolveCanonicalOrigin(
    "https://outreach.ivoragraphica.com/some/path",
    "http",
    "evil.attacker.example",
    "production"
  );
  assert.equal(origin, "https://outreach.ivoragraphica.com");
});

test("Conservative SMTP bounce classifier fixtures", () => {
  assert.equal(
    classifySmtpError({ responseCode: 550, response: "550 5.7.1 Message rejected due to policy" }).errorType,
    "soft_bounce"
  );
  assert.equal(
    classifySmtpError({ responseCode: 554, response: "554 5.7.1 Relay access denied" }).errorType,
    "soft_bounce"
  );
  assert.equal(
    classifySmtpError({ code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND mx.invalid" }).errorType,
    "soft_bounce"
  );
  assert.equal(
    classifySmtpError({ code: "ECONNECTION", message: "Connection closed unexpectedly" }).errorType,
    "config_or_auth"
  );
  assert.equal(
    classifySmtpError({ code: "ETIMEDOUT", message: "Connection timed out" }).errorType,
    "soft_bounce"
  );
  assert.equal(
    classifySmtpError({ responseCode: 550, response: "550 5.1.1 The email account does not exist" }).errorType,
    "hard_bounce"
  );
});

test("Atomic idempotency reservation prevents concurrent duplicate reservations", async () => {
  await withServer({}, async ({ acquireIdempotencyLock, completeIdempotencyLock }) => {
    const first = await acquireIdempotencyLock("smtp:user-a:camp1:foo@bar.com");
    const second = await acquireIdempotencyLock("smtp:user-a:camp1:foo@bar.com");
    assert.equal(first.state, "acquired");
    assert.equal(second.state, "in_flight");

    await completeIdempotencyLock("smtp:user-a:camp1:foo@bar.com", "msg-1");
    const third = await acquireIdempotencyLock("smtp:user-a:camp1:foo@bar.com");
    assert.equal(third.state, "already_sent");
    assert.equal(third.messageId, "msg-1");
  });
});

test("Protected endpoints reject anonymous callers with 401 and isolate per-user suppressions", async () => {
  await withServer({}, async ({ baseUrl }) => {
    for (const ep of [
      "/api/suggest-subjects",
      "/api/validate-contacts",
      "/api/verify-mailbox",
      "/api/seed-spam-test",
      "/api/enrich-company",
      "/api/ai-writer/from-website",
      "/api/ai-writer/ivoragraphica-studio",
      "/api/generate-template",
      "/api/gmail/sync-replies",
      "/api/gmail/send",
      "/api/send-bulk",
    ]) {
      const res = await fetch(`${baseUrl}${ep}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      assert.equal(res.status, 401, `${ep} should require auth`);
    }

    // Per-user suppression isolation
    await fetch(`${baseUrl}/api/suppression`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({ email: "private-a@brand.test", reason: "manual_blacklist" }),
    });

    const bList = (await (
      await fetch(`${baseUrl}/api/suppression`, {
        headers: { Authorization: "Bearer token-user-b" },
      })
    ).json()) as { entries: any[] };
    assert.equal(bList.entries.length, 0);

    // User B deleting cannot remove User A's suppression
    await fetch(`${baseUrl}/api/suppression`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-b" },
      body: JSON.stringify({ email: "private-a@brand.test" }),
    });

    const aList = (await (
      await fetch(`${baseUrl}/api/suppression`, {
        headers: { Authorization: "Bearer token-user-a" },
      })
    ).json()) as { entries: any[] };
    assert.equal(aList.entries.length, 1);
  });
});

test("Shared 10-rule QA gate catches ungrounded metrics and enforces server-side Gmail rejection (422)", async () => {
  const dossier = {
    Contact_Name: "Claire Vance",
    Company: "Atelier Solenne",
    Industry: "Home Decor",
    Founder_Background: "Former ceramicist crafting stoneware vessels in Lisbon",
    Key_Facts: "Small-batch ash glaze tableware",
    Visual_Gap: "Glaze highlights clip against stark white studio backdrops",
  };

  // Bad draft with ungrounded metric + missing opening salutation
  const badQa = evaluate10Rules({
    ...dossier,
    generatedSubject: "Stoneware light study for Atelier Solenne",
    generatedBody: `We helped brands grow 45% ROAS last quarter.\n\n1. Macro glaze angle showing rim texture.\n2. Warm stone shadow framing in daylight.\n\nSee ivoragraphica.lovable.app for our lean crew.\n\nP.S. Claire, loved your stoneware vessels.`,
  });
  assert.equal(badQa.allPassed, false);
  assert.equal(badQa.rules.find((r) => r.id === "zeroFakeSocialProof")?.passed, false);
  assert.equal(badQa.rules.find((r) => r.id === "founderNameUsed")?.passed, false);

  // Valid grounded draft passes 10/10
  const goodDraft = {
    ...dossier,
    generatedSubject: "Soft window light for Atelier Solenne glazes",
    generatedBody: `Hi Claire,\n\nLooking at Atelier Solenne, your glaze highlights clip against stark white backdrops where subtle stoneware warmth gets lost.\n\nTwo quick ideas for our 2-person crew:\n1. Angled afternoon room light across the stoneware rim so glaze variation reads naturally.\n2. Tactile tabletop still life pairing wood and stone vessels without harsh studio bounce.\n\nIf helpful, grab a 15-minute slot at ivoragraphica.lovable.app or reply here.\n\nBest,\nIvoragraphica Studio\n\nP.S. Curious how your ash glaze tableware series in Lisbon was fired this season.`,
  };
  const goodQa = evaluate10Rules(goodDraft);
  assert.equal(goodQa.allPassed, true);

  // Server /api/gmail/send enforces 422 before contacting Gmail when studioMode QA fails
  await withServer({}, async ({ baseUrl }) => {
    const res = await fetch(`${baseUrl}/api/gmail/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-a",
      },
      body: JSON.stringify({
        to: "claire@ateliersolenne.test",
        subject: "ROAS boost",
        body: "We got 250% growth for past clients.",
        studioMode: true,
        qaContext: dossier,
      }),
    });
    assert.equal(res.status, 422);
  });
});

test("Gmail reply sync returns empty array when knownContacts have zero sender matches", async () => {
  await withServer({}, async ({ baseUrl }) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages?")) {
        return new Response(JSON.stringify({ messages: [{ id: "m1", threadId: "t-unrelated" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/m1")) {
        return new Response(
          JSON.stringify({
            id: "m1",
            threadId: "t-unrelated",
            snippet: "Your personal electric bill is ready",
            payload: {
              headers: [
                { name: "From", value: "billing@utility.example" },
                { name: "Subject", value: "Monthly statement" },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const res = await fetch(`${baseUrl}/api/gmail/sync-replies`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-a",
        },
        body: JSON.stringify({ knownContacts: ["claire@ateliersolenne.test"] }),
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as { newReplies: any[]; matchedCount: number };
      assert.equal(data.matchedCount, 0);
      assert.equal(data.newReplies.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("Quota limiter enforces per-minute 429 limit cleanly", async () => {
  await withServer({}, async ({ checkAndConsumeQuota }) => {
    for (let i = 0; i < 20; i++) {
      assert.equal((await checkAndConsumeQuota("user-q", "ai", 1)).allowed, true);
    }
    const blocked = await checkAndConsumeQuota("user-q", "ai", 1);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.status, 429);
  });
});

test("RFC 8058 headers combine List-Unsubscribe canonical URL with List-Unsubscribe-Post", () => {
  const origin = resolveCanonicalOrigin(
    "https://outreach.ivoragraphica.com",
    "http",
    "spoofed.host",
    "production"
  );
  const token = signUnsubscribeToken("founder@brand.test", "secret-key", "user-a");
  const unsubUrl = `${origin}/api/unsubscribe?email=founder%40brand.test&token=${token}&uid=user-a`;
  const headers = buildUnsubscribeHeaders(unsubUrl);
  assert.equal(headers["List-Unsubscribe"], `<${unsubUrl}>`);
  assert.equal(headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});

test("Fallback content-fingerprint idempotency key deduplicates within 120s TTL", async () => {
  await withServer({}, async ({ acquireIdempotencyLock, completeIdempotencyLock }) => {
    const autoKey = "smtp_auto:user-a:abc123fingerprint";
    const first = await acquireIdempotencyLock(autoKey, 120_000);
    assert.equal(first.state, "acquired");
    await completeIdempotencyLock(autoKey, "smtp-ok");

    const retryWithinWindow = await acquireIdempotencyLock(autoKey, 120_000);
    assert.equal(retryWithinWindow.state, "already_sent");
  });
});

test("Verify-mailbox reports A-record-only domain honestly without claiming mailbox existence", async () => {
  const origMx = dns.resolveMx;
  const orig4 = dns.resolve4;
  const origTxt = dns.resolveTxt;

  (dns as any).resolveMx = (_domain: string, cb: (err: any, addrs: any[]) => void) => cb(new Error("ENODATA"), []);
  (dns as any).resolve4 = (_domain: string, cb: (err: any, addrs: string[]) => void) => cb(null, ["93.184.216.34"]);
  (dns as any).resolveTxt = (_host: string, cb: (err: any, recs: string[][]) => void) => cb(null, []);

  try {
    await withServer({}, async ({ baseUrl }) => {
      const res = await fetch(`${baseUrl}/api/verify-mailbox`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-a",
        },
        body: JSON.stringify({ email: "founder@a-record-only.test" }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.mxRecordsFound, false);
      assert.equal(body.aRecordFallback, true);
      assert.equal(body.deliverable, false);
      assert.equal(body.verificationScope, "dns_domain_only");
      assert.equal(body.mailboxExistence, "unknown");
    });
  } finally {
    (dns as any).resolveMx = origMx;
    (dns as any).resolve4 = orig4;
    (dns as any).resolveTxt = origTxt;
  }
});

test("Production mode requires HTTPS APP_URL and persistent UNSUBSCRIBE_SECRET (fail-closed)", async () => {
  assert.throws(() => {
    resolveCanonicalOrigin(undefined, "https", "evil.attacker.example", "production");
  }, /APP_URL must be configured/);

  assert.throws(() => {
    resolveCanonicalOrigin("http://insecure.example.com", "https", "evil.attacker.example", "production");
  }, /APP_URL must be configured/);

  const tmp = makeTempDbPath();
  try {
    await assert.rejects(
      () =>
        createServerApp({
          dbPath: tmp.dbPath,
          nodeEnv: "production",
          configuredAppUrl: "https://app.example.com",
          unsubscribeSecret: "",
        }),
      /UNSUBSCRIBE_SECRET/
    );
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test("Suppression endpoints enforce per-user quota (429)", async () => {
  await withServer({}, async ({ baseUrl, checkAndConsumeQuota }) => {
    assert.equal((await checkAndConsumeQuota("user-a", "suppression", 60)).allowed, true);
    const res = await fetch(`${baseUrl}/api/suppression`, {
      headers: { Authorization: "Bearer token-user-a" },
    });
    assert.equal(res.status, 429);
  });
});

test("Gmail send enforces 10-rule QA gate even when studioMode and qaContext are omitted", async () => {
  await withServer({}, async ({ baseUrl }) => {
    const res = await fetch(`${baseUrl}/api/gmail/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-a",
      },
      body: JSON.stringify({
        to: "claire@ateliersolenne.test",
        subject: "Quick question",
        body: "Hello without QA context or studioMode flag.",
      }),
    });
    assert.equal(res.status, 422);
  });
});

test("Ambiguous network/SMTP failures retain idempotency lock and block duplicate retries (409)", async () => {
  assert.equal(isAmbiguousSmtpDeliveryError({ code: "ETIMEDOUT", message: "Socket timed out" }), true);
  assert.equal(isAmbiguousSmtpDeliveryError({ code: "ECONNRESET", message: "Connection reset" }), true);
  assert.equal(isAmbiguousSmtpDeliveryError({ responseCode: 550, response: "550 5.1.1 User unknown" }), false);
  assert.equal(isAmbiguousSmtpDeliveryError({ code: "EAUTH", message: "Invalid login" }), false);

  await withServer({}, async ({ baseUrl }) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")) {
        throw new Error("ETIMEDOUT network timeout mid-request");
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const dossier = {
        Contact_Name: "Claire Vance",
        Company: "Atelier Solenne",
        Industry: "Home Decor",
        Founder_Background: "Former ceramicist crafting stoneware vessels in Lisbon",
        Key_Facts: "Small-batch ash glaze tableware",
        Visual_Gap: "Glaze highlights clip against stark white studio backdrops",
      };
      const payload = {
        to: "claire@ateliersolenne.test",
        subject: "Soft window light for Atelier Solenne glazes",
        body: `Hi Claire,\n\nLooking at Atelier Solenne, your glaze highlights clip against stark white backdrops where subtle stoneware warmth gets lost.\n\nTwo quick ideas for our 2-person crew:\n1. Angled afternoon room light across the stoneware rim so glaze variation reads naturally.\n2. Tactile tabletop still life pairing wood and stone vessels without harsh studio bounce.\n\nIf helpful, grab a 15-minute slot at ivoragraphica.lovable.app or reply here.\n\nBest,\nIvoragraphica Studio\n\nP.S. Curious how your ash glaze tableware series in Lisbon was fired this season.`,
        idempotencyKey: "ambiguous-gmail-key-1",
        qaContext: dossier,
      };

      const first = await fetch(`${baseUrl}/api/gmail/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify(payload),
      });
      assert.equal(first.status, 503);

      const second = await fetch(`${baseUrl}/api/gmail/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify(payload),
      });
      assert.equal(second.status, 409);
      const body2 = (await second.json()) as { ambiguousDelivery?: boolean };
      assert.equal(body2.ambiguousDelivery, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("Production mode requires valid Firestore config, disables local SQLite, and fails honestly on unauthenticated POST /api/unsubscribe", async () => {
  await assert.rejects(
    () =>
      createServerApp({
        nodeEnv: "production",
        configuredAppUrl: "https://app.example.com",
        unsubscribeSecret: "prod-secret-0123456789",
        firestoreConfig: { projectId: "", databaseId: "" },
      }),
    /Cloud Firestore configuration/
  );

  await withServer(
    {
      nodeEnv: "production",
      configuredAppUrl: "https://app.example.com",
      unsubscribeSecret: "prod-secret-0123456789",
      firestoreConfig: { projectId: "test-proj", databaseId: "test-db" },
    },
    async ({ db, baseUrl, unsubscribeSecret }) => {
      assert.equal(db, null);

      const email = "recipient@brand.test";
      const token = signUnsubscribeToken(email, unsubscribeSecret, "user-a");
      const res = await fetch(
        `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}&uid=user-a`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "List-Unsubscribe=One-Click",
        }
      );
      assert.equal(res.status, 503);
    }
  );
});

test("Firestore REST persistence handles suppression CRUD, quotas with REQUEST_TIME, and atomic idempotency locks without SQLite", async () => {
  const fsStore = new Map<string, { fields: Record<string, any>; updateTime: string }>();
  const committedWrites: any[] = [];
  let versionCounter = 1;

  await withServer(
    {
      nodeEnv: "production",
      configuredAppUrl: "https://app.example.com",
      unsubscribeSecret: "prod-secret-0123456789",
      firestoreConfig: { projectId: "test-proj", databaseId: "test-db" },
    },
    async ({ baseUrl, db, acquireIdempotencyLock }) => {
      assert.equal(db, null);

      const originalFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const prefix = "https://firestore.googleapis.com/v1/projects/test-proj/databases/test-db/documents";
        if (!url.startsWith(prefix)) {
          return originalFetch(input, init);
        }

        const method = (init?.method || "GET").toUpperCase();
        if (url === `${prefix}:commit` && method === "POST") {
          const authHeader = (init?.headers as Record<string, string>)?.Authorization || "";
          if (authHeader !== "Bearer fb-token-a") {
            return new Response(JSON.stringify({ error: { message: "PERMISSION_DENIED" } }), { status: 403 });
          }

          const payload = JSON.parse(String(init?.body || "{}")) as { writes: any[] };
          for (const w of payload.writes || []) {
            committedWrites.push(w);
            if (w.delete) {
              const rel = String(w.delete).replace(/^projects\/test-proj\/databases\/test-db\/documents\//, "");
              fsStore.delete(rel);
              continue;
            }
            const rel = String(w.update.name).replace(/^projects\/test-proj\/databases\/test-db\/documents\//, "");
            const existing = fsStore.get(rel);
            if (w.currentDocument?.exists === false && existing) {
              return new Response(JSON.stringify({ error: { message: "ALREADY_EXISTS" } }), { status: 409 });
            }
            if (w.currentDocument?.exists === true && !existing) {
              return new Response(JSON.stringify({ error: { message: "NOT_FOUND" } }), { status: 404 });
            }
            const nextFields = w.updateMask?.fieldPaths
              ? { ...(existing?.fields || {}), ...(w.update.fields || {}) }
              : { ...(w.update.fields || {}) };
            fsStore.set(rel, {
              fields: nextFields,
              updateTime: `2026-12-09T00:00:0${versionCounter++}Z`,
            });
          }
          return new Response(JSON.stringify({ writeResults: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        const relOrColl = url.slice(prefix.length + 1).split("?")[0];
        if (method === "GET") {
          // Document read
          if (fsStore.has(relOrColl)) {
            const doc = fsStore.get(relOrColl)!;
            return new Response(
              JSON.stringify({
                name: `projects/test-proj/databases/test-db/documents/${relOrColl}`,
                fields: doc.fields,
                updateTime: doc.updateTime,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }

          // Collection list check
          const collPrefix = `${relOrColl}/`;
          const matching = [...fsStore.entries()]
            .filter(([k]) => k.startsWith(collPrefix) && !k.slice(collPrefix.length).includes("/"))
            .map(([k, doc]) => ({
              name: `projects/test-proj/databases/test-db/documents/${k}`,
              fields: doc.fields,
              updateTime: doc.updateTime,
            }));
          if (matching.length > 0 || url.includes("pageSize=")) {
            return new Response(JSON.stringify({ documents: matching }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          return new Response("NOT_FOUND", { status: 404 });
        }

        return new Response("BAD_REQUEST", { status: 400 });
      }) as typeof fetch;

      try {
        const postRes = await fetch(`${baseUrl}/api/suppression`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer fb-token-a",
          },
          body: JSON.stringify({ email: "cloud-blocked@brand.test", reason: "manual_blacklist" }),
        });
        assert.equal(postRes.status, 200);

        // Verify Firestore commit carried REQUEST_TIME transforms
        assert.ok(committedWrites.some((w) => Array.isArray(w.updateTransforms) && w.updateTransforms.some((t: any) => t.setToServerValue === "REQUEST_TIME")));

        const listRes = await fetch(`${baseUrl}/api/suppression`, {
          headers: { Authorization: "Bearer fb-token-a" },
        });
        assert.equal(listRes.status, 200);
        const listJson = (await listRes.json()) as { entries: Array<{ email: string }> };
        assert.equal(listJson.entries.length, 1);
        assert.equal(listJson.entries[0].email, "cloud-blocked@brand.test");

        // Verify atomic { exists: false } idempotency lock via Firestore REST
        const firstLock = await acquireIdempotencyLock("gmail:user-a:camp99:cloud-blocked@brand.test", undefined, "user-a", "fb-token-a");
        const secondLock = await acquireIdempotencyLock("gmail:user-a:camp99:cloud-blocked@brand.test", undefined, "user-a", "fb-token-a");
        assert.equal(firstLock.state, "acquired");
        assert.equal(secondLock.state, "in_flight");

        // Second independent production server instance sees identical Cloud Firestore suppression & lock state
        await withServer(
          {
            nodeEnv: "production",
            configuredAppUrl: "https://app.example.com",
            unsubscribeSecret: "prod-secret-0123456789",
            firestoreConfig: { projectId: "test-proj", databaseId: "test-db" },
          },
          async ({ baseUrl: baseUrl2, db: db2, acquireIdempotencyLock: acquireLock2 }) => {
            assert.equal(db2, null);
            const listRes2 = await fetch(`${baseUrl2}/api/suppression`, {
              headers: { Authorization: "Bearer fb-token-a" },
            });
            assert.equal(listRes2.status, 200);
            const listJson2 = (await listRes2.json()) as { entries: Array<{ email: string }> };
            assert.equal(listJson2.entries.length, 1);
            assert.equal(listJson2.entries[0].email, "cloud-blocked@brand.test");

            const crossInstanceLock = await acquireLock2(
              "gmail:user-a:camp99:cloud-blocked@brand.test",
              undefined,
              "user-a",
              "fb-token-a"
            );
            assert.equal(crossInstanceLock.state, "in_flight");
          }
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    }
  );
});

test("Stateless HMAC-signed click tracking redirects in production without SQLite and rejects tampering", async () => {
  await withServer(
    {
      nodeEnv: "production",
      configuredAppUrl: "https://app.example.com",
      unsubscribeSecret: "prod-secret-0123456789",
      firestoreConfig: { projectId: "test-proj", databaseId: "test-db" },
    },
    async ({ baseUrl, db, unsubscribeSecret }) => {
      assert.equal(db, null);

      const trackingId = "trk_stateless_1";
      const destUrl = "https://ivoragraphica.lovable.app/case-study?ref=cold";
      const encoded = Buffer.from(destUrl, "utf8").toString("base64url");
      const sig = signClickTrackToken(trackingId, destUrl, unsubscribeSecret);

      const validRes = await fetch(
        `${baseUrl}/api/track/click/${trackingId}?u=${encodeURIComponent(encoded)}&sig=${encodeURIComponent(sig)}`,
        { redirect: "manual" }
      );
      assert.equal(validRes.status, 302);
      assert.equal(validRes.headers.get("location"), destUrl);

      const tamperedRes = await fetch(
        `${baseUrl}/api/track/click/${trackingId}?u=${encodeURIComponent(encoded)}&sig=bad-signature`,
        { redirect: "manual" }
      );
      assert.equal(tamperedRes.status, 400);

      const xssUrl = "javascript:alert(1)";
      const xssEncoded = Buffer.from(xssUrl, "utf8").toString("base64url");
      const xssSig = signClickTrackToken(trackingId, xssUrl, unsubscribeSecret);
      const xssRes = await fetch(
        `${baseUrl}/api/track/click/${trackingId}?u=${encodeURIComponent(xssEncoded)}&sig=${encodeURIComponent(xssSig)}`,
        { redirect: "manual" }
      );
      assert.equal(xssRes.status, 400);
    }
  );
});

test("Gmail reply sync reconciles strictly against tracked outbound campaign threads and attaches campaign attribution", async () => {
  await withServer({}, async ({ baseUrl }) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")) {
        return new Response(JSON.stringify({ id: "gmail-msg-1", threadId: "t-outbound-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages?")) {
        return new Response(
          JSON.stringify({
            messages: [
              { id: "m-personal", threadId: "t-personal" },
              { id: "m-reply", threadId: "t-outbound-1" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/messages/m-personal")) {
        return new Response(
          JSON.stringify({
            id: "m-personal",
            threadId: "t-personal",
            snippet: "Separate coffee chat thread unrelated to outreach",
            payload: {
              headers: [
                { name: "From", value: "Claire <claire@ateliersolenne.test>" },
                { name: "Subject", value: "Coffee next week" },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/messages/m-reply")) {
        return new Response(
          JSON.stringify({
            id: "m-reply",
            threadId: "t-outbound-1",
            snippet: "Thanks, Tuesday at 11am EST works for us.",
            payload: {
              headers: [
                { name: "From", value: "Claire <claire@ateliersolenne.test>" },
                { name: "Subject", value: "Re: Soft window light for Atelier Solenne glazes" },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      // 1. Before any tracked outbound send, sync-replies must ignore personal emails even for knownContacts
      const zeroSyncRes = await fetch(`${baseUrl}/api/gmail/sync-replies`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-a",
        },
        body: JSON.stringify({ knownContacts: ["claire@ateliersolenne.test"] }),
      });
      assert.equal(zeroSyncRes.status, 200);
      const zeroSync = (await zeroSyncRes.json()) as {
        sentThreadsCount: number;
        matchedCount: number;
        newReplies: any[];
      };
      assert.equal(zeroSync.sentThreadsCount, 0);
      assert.equal(zeroSync.matchedCount, 0);
      assert.equal(zeroSync.newReplies.length, 0);

      // 2. Send an email tracked to campaignId "cmp_reconcile_1"
      const dossier = {
        Contact_Name: "Claire Vance",
        Company: "Atelier Solenne",
        Industry: "Home Decor",
        Founder_Background: "Former ceramicist crafting stoneware vessels in Lisbon",
        Key_Facts: "Small-batch ash glaze tableware",
        Visual_Gap: "Glaze highlights clip against stark white studio backdrops",
      };
      const sendRes = await fetch(`${baseUrl}/api/gmail/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-a",
        },
        body: JSON.stringify({
          to: "claire@ateliersolenne.test",
          subject: "Soft window light for Atelier Solenne glazes",
          body: `Hi Claire,\n\nLooking at Atelier Solenne, your glaze highlights clip against stark white backdrops where subtle stoneware warmth gets lost.\n\nTwo quick ideas for our 2-person crew:\n1. Angled afternoon room light across the stoneware rim so glaze variation reads naturally.\n2. Tactile tabletop still life pairing wood and stone vessels without harsh studio bounce.\n\nIf helpful, grab a 15-minute slot at ivoragraphica.lovable.app or reply here.\n\nBest,\nIvoragraphica Studio\n\nP.S. Curious how your ash glaze tableware series in Lisbon was fired this season.`,
          campaignId: "cmp_reconcile_1",
          idempotencyKey: "reconcile-key-1",
          qaContext: dossier,
        }),
      });
      assert.equal(sendRes.status, 200);

      const threadsRes = await fetch(`${baseUrl}/api/gmail/sent-threads`, {
        headers: { Authorization: "Bearer token-user-a" },
      });
      assert.equal(threadsRes.status, 200);
      const threadsData = (await threadsRes.json()) as {
        sentThreadsCount: number;
        sentThreadIds: string[];
        sentThreads: Array<{ threadId: string; campaignId: string; messageId: string }>;
      };
      assert.equal(threadsData.sentThreadsCount, 1);
      assert.deepEqual(threadsData.sentThreadIds, ["t-outbound-1"]);
      assert.equal(threadsData.sentThreads[0].campaignId, "cmp_reconcile_1");

      // 3. Reconciled sync ignores m-personal and returns ONLY t-outbound-1 with campaign attribution
      const matchedRes = await fetch(`${baseUrl}/api/gmail/sync-replies`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-a",
        },
        body: JSON.stringify({ knownContacts: ["claire@ateliersolenne.test"] }),
      });
      assert.equal(matchedRes.status, 200);
      const matched = (await matchedRes.json()) as {
        sentThreadsCount: number;
        matchedCount: number;
        newReplies: Array<{
          threadId: string;
          campaignId: string;
          outboundMessageId: string;
          reconciled: boolean;
        }>;
        unattributedReplies?: Array<{
          threadId: string;
          reconciled: boolean;
          attribution: string;
        }>;
      };
      assert.equal(matched.sentThreadsCount, 1);
      assert.equal(matched.matchedCount, 1);
      assert.equal(matched.newReplies.length, 1);
      assert.equal(matched.newReplies[0].threadId, "t-outbound-1");
      assert.equal(matched.newReplies[0].campaignId, "cmp_reconcile_1");
      assert.equal(matched.newReplies[0].outboundMessageId, "gmail-msg-1");
      assert.equal(matched.newReplies[0].reconciled, true);
      assert.equal(matched.unattributedReplies?.length, 1);
      assert.equal(matched.unattributedReplies?.[0].threadId, "t-personal");
      assert.equal(matched.unattributedReplies?.[0].reconciled, false);
      assert.equal(matched.unattributedReplies?.[0].attribution, "unattributed_inbox_match");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("Protected opt-outs block bulk wipe (403) and require documented re-consent with audit log", async () => {
  await withServer({}, async ({ baseUrl }) => {
    await fetch(`${baseUrl}/api/suppression`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({
        entries: [
          { email: "optout@brand.test", reason: "unsubscribed", source: "One-Click Unsubscribe" },
          { email: "bounced@brand.test", reason: "bounced", source: "SMTP Hard Bounce" },
        ],
      }),
    });

    // 1. Bulk clear of unsubscribes blocked (403)
    const bulkUnsubRes = await fetch(`${baseUrl}/api/suppression`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({ reason: "unsubscribed" }),
    });
    assert.equal(bulkUnsubRes.status, 403);

    // 2. Single deletion of opt-out without re-consent rejected (400)
    const missingConsentRes = await fetch(`${baseUrl}/api/suppression`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({ email: "optout@brand.test" }),
    });
    assert.equal(missingConsentRes.status, 400);
    const missingBody = (await missingConsentRes.json()) as { requiresReConsent?: boolean };
    assert.equal(missingBody.requiresReConsent, true);

    // Short note (< 8 chars) also rejected
    const shortNoteRes = await fetch(`${baseUrl}/api/suppression`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({
        email: "optout@brand.test",
        confirmedReConsent: true,
        reConsentNote: "ok",
      }),
    });
    assert.equal(shortNoteRes.status, 400);

    // 3. Valid documented re-consent reinstates opt-out and records append-only audit entry
    const reinstateRes = await fetch(`${baseUrl}/api/suppression`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({
        email: "optout@brand.test",
        confirmedReConsent: true,
        reConsentNote: "Written reply on 2026-12-08 asking to rejoin updates",
      }),
    });
    assert.equal(reinstateRes.status, 200);
    const reinstateData = (await reinstateRes.json()) as { auditEntry?: { email: string; confirmedBy: string } };
    assert.equal(reinstateData.auditEntry?.email, "optout@brand.test");
    assert.equal(reinstateData.auditEntry?.confirmedBy, "a@studio.test");

    const auditRes = await fetch(`${baseUrl}/api/suppression/audit`, {
      headers: { Authorization: "Bearer token-user-a" },
    });
    assert.equal(auditRes.status, 200);
    const auditData = (await auditRes.json()) as {
      entries: Array<{ email: string; reConsentNote: string; previousReason: string }>;
    };
    assert.equal(auditData.entries.length, 1);
    assert.equal(auditData.entries[0].email, "optout@brand.test");
    assert.equal(auditData.entries[0].previousReason, "unsubscribed");
    assert.match(auditData.entries[0].reConsentNote, /Written reply on 2026-12-08/);

    // 4. Bulk clear of bounces still succeeds (200)
    const clearBounceRes = await fetch(`${baseUrl}/api/suppression`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({ reason: "bounced" }),
    });
    assert.equal(clearBounceRes.status, 200);
  });
});

test("API routes never fall through to HTML and /api/engagement returns valid JSON", async () => {
  await withServer({}, async ({ baseUrl }) => {
    const missingApiRes = await fetch(`${baseUrl}/api/non-existent-endpoint`);
    assert.equal(missingApiRes.status, 404);
    assert.match(missingApiRes.headers.get("content-type") || "", /application\/json/);
    const missingJson = (await missingApiRes.json()) as { error?: string };
    assert.ok(missingJson.error);

    const unauthEngRes = await fetch(`${baseUrl}/api/engagement`);
    assert.equal(unauthEngRes.status, 401);
    assert.match(unauthEngRes.headers.get("content-type") || "", /application\/json/);

    const authEngRes = await fetch(`${baseUrl}/api/engagement`, {
      headers: { Authorization: "Bearer token-user-a" },
    });
    assert.equal(authEngRes.status, 200);
    assert.match(authEngRes.headers.get("content-type") || "", /application\/json/);
    const engData = (await authEngRes.json()) as {
      sent: number;
      opens: number;
      clicks: number;
      emails: Record<string, unknown>;
    };
    assert.equal(typeof engData.sent, "number");
    assert.equal(typeof engData.opens, "number");
    assert.equal(typeof engData.clicks, "number");
    assert.equal(typeof engData.emails, "object");
  });
});

test("Bulk SMTP dispatch blocks empty subject or empty email body with 400", async () => {
  await withServer({}, async ({ baseUrl }) => {
    const emptyBodyRes = await fetch(`${baseUrl}/api/send-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-a",
      },
      body: JSON.stringify({
        contacts: [{ Email: "claire@ateliersolenne.test", First_Name: "Claire" }],
        subjects: ["Valid Subject"],
        body: "   ",
      }),
    });
    assert.equal(emptyBodyRes.status, 400);
    const emptyBodyJson = (await emptyBodyRes.json()) as { error?: string };
    assert.match(emptyBodyJson.error || "", /Non-empty campaign subject and email body/i);

    const emptySubjectRes = await fetch(`${baseUrl}/api/send-bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-a",
      },
      body: JSON.stringify({
        contacts: [{ Email: "claire@ateliersolenne.test", First_Name: "Claire" }],
        subjects: ["   "],
        body: "Hello Claire, quick studio note.",
      }),
    });
    assert.equal(emptySubjectRes.status, 400);
    const emptySubjectJson = (await emptySubjectRes.json()) as { error?: string };
    assert.match(emptySubjectJson.error || "", /Non-empty campaign subject and email body/i);
  });
});

test("Server-side follow-up sequences persist, exclude repliers & suppressed contacts, execute via SMTP without browser tab, and cancel cleanly", async () => {
  const sentMessages: Array<{ to: string; subject: string; text: string }> = [];
  await withServer(
    {
      smtpTransportFactory: () => ({
        sendMail: async (mail: any) => {
          sentMessages.push({ to: String(mail.to), subject: String(mail.subject), text: String(mail.text) });
          return { messageId: `smtp_${sentMessages.length}` };
        },
      }),
    },
    async ({ baseUrl, featureStore }) => {
      // 1. Save custom follow-up sequences
      const saveSeqRes = await fetch(`${baseUrl}/api/follow-ups/sequences`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({
          sequences: [
            {
              id: "seq_1",
              stepNumber: 1,
              delayDays: 2,
              subject: "Follow-up for {{company}}",
              body: "Hi {{name}}, checking back on {{company}}.",
              enabled: true,
            },
          ],
        }),
      });
      assert.equal(saveSeqRes.status, 200);

      const getSeqRes = await fetch(`${baseUrl}/api/follow-ups/sequences`, {
        headers: { Authorization: "Bearer token-user-a" },
      });
      assert.equal(getSeqRes.status, 200);
      const seqData = (await getSeqRes.json()) as { sequences: Array<{ id: string; delayDays: number }> };
      assert.equal(seqData.sequences.length, 1);
      assert.equal(seqData.sequences[0].delayDays, 2);

      // 2. Seed a reconciled reply and a suppressed address
      await featureStore.saveReconciledReplies("user-a", [
        {
          email: "replied@brand.test",
          subject: "Re: Intro",
          snippet: "Let's talk Friday",
          repliedAt: Date.now(),
          threadId: "t-replied-1",
          reconciled: true,
        },
      ]);
      await fetch(`${baseUrl}/api/suppression`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({ email: "suppressed@brand.test", reason: "unsubscribed" }),
      });

      // 3. Schedule a due follow-up job with mixed recipients
      const schedRes = await fetch(`${baseUrl}/api/follow-ups/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({
          jobType: "followup",
          sequenceId: "seq_1",
          stepNumber: 1,
          subject: "Follow-up for {{company}}",
          body: "Hi {{name}}, checking back on {{company}}.",
          recipients: [
            { email: "replied@brand.test", name: "Replied", company: "Replied Co" },
            { email: "suppressed@brand.test", name: "OptOut", company: "OptOut Co" },
            { email: "target@brand.test", name: "Nadia", company: "Maison Nord" },
          ],
          scheduledAtMs: Date.now() - 1000,
        }),
      });
      assert.equal(schedRes.status, 201);
      const schedData = (await schedRes.json()) as {
        job: { jobId: string; recipients: Array<{ email: string }> };
        excludedRepliersCount: number;
        excludedSuppressedCount: number;
      };
      assert.equal(schedData.excludedRepliersCount, 1);
      assert.equal(schedData.excludedSuppressedCount, 1);
      assert.equal(schedData.job.recipients.length, 1);
      assert.equal(schedData.job.recipients[0].email, "target@brand.test");

      // 4. Execute due jobs on the backend via SMTP (no browser tab or Gmail token needed)
      const dueRes = await fetch(`${baseUrl}/api/follow-ups/process-due`, {
        method: "POST",
        headers: { Authorization: "Bearer token-user-a" },
      });
      assert.equal(dueRes.status, 200);
      const dueData = (await dueRes.json()) as {
        processedCount: number;
        jobs: Array<{ status: string; sentCount: number }>;
      };
      assert.equal(dueData.processedCount, 1);
      assert.equal(dueData.jobs[0].status, "completed");
      assert.equal(dueData.jobs[0].sentCount, 1);
      assert.equal(sentMessages.length, 1);
      assert.equal(sentMessages[0].to, "target@brand.test");
      assert.equal(sentMessages[0].subject, "Follow-up for Maison Nord");
      assert.match(sentMessages[0].text, /Hi Nadia, checking back on Maison Nord\./);

      // 5. Schedule a future job and cancel it
      const futureRes = await fetch(`${baseUrl}/api/campaigns/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({
          subject: "Future launch",
          body: "Hello {{name}}",
          recipients: [{ email: "target@brand.test", name: "Nadia" }],
          scheduledAtMs: Date.now() + 3600_000,
        }),
      });
      assert.equal(futureRes.status, 201);
      const futureData = (await futureRes.json()) as { job: { jobId: string } };
      const cancelRes = await fetch(`${baseUrl}/api/follow-ups/jobs/${futureData.job.jobId}/cancel`, {
        method: "POST",
        headers: { Authorization: "Bearer token-user-a" },
      });
      assert.equal(cancelRes.status, 200);

      const listJobsRes = await fetch(`${baseUrl}/api/follow-ups/jobs`, {
        headers: { Authorization: "Bearer token-user-a" },
      });
      const listJobsData = (await listJobsRes.json()) as { jobs: Array<{ jobId: string; status: string }> };
      const cancelledJob = listJobsData.jobs.find((j) => j.jobId === futureData.job.jobId);
      assert.equal(cancelledJob?.status, "cancelled");
    }
  );
});

test("Server-side ROI attribution verifies outbound threads, blocks SSRF webhook URLs, and pushes to safe CRM webhooks", async () => {
  await withServer({}, async ({ baseUrl }) => {
    const originalFetch = globalThis.fetch;
    const originalDnsLookup = dns.promises.lookup;
    const webhookPayloads: any[] = [];

    (dns.promises as any).lookup = async (hostname: string) => {
      if (hostname === "hooks.crm.example.com") {
        return [{ address: "93.184.216.34", family: 4 }];
      }
      if (hostname === "rebind.evil.test") {
        return [{ address: "127.0.0.1", family: 4 }];
      }
      return [{ address: "93.184.216.34", family: 4 }];
    };

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")) {
        return new Response(JSON.stringify({ id: "gmail-roi-1", threadId: "thread-roi-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "https://hooks.crm.example.com/deals") {
        webhookPayloads.push(JSON.parse(String(init?.body || "{}")));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      // 1. Send an outbound tracked email to Claire
      const dossier = {
        Contact_Name: "Claire Vance",
        Company: "Atelier Solenne",
        Industry: "Home Decor",
        Founder_Background: "Former ceramicist crafting stoneware vessels in Lisbon",
        Key_Facts: "Small-batch ash glaze tableware",
        Visual_Gap: "Glaze highlights clip against stark white studio backdrops",
      };
      const sendRes = await fetch(`${baseUrl}/api/gmail/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({
          to: "claire@ateliersolenne.test",
          subject: "Soft window light for Atelier Solenne glazes",
          body: `Hi Claire,\n\nLooking at Atelier Solenne, your glaze highlights clip against stark white backdrops where subtle stoneware warmth gets lost.\n\nTwo quick ideas for our 2-person crew:\n1. Angled afternoon room light across the stoneware rim so glaze variation reads naturally.\n2. Tactile tabletop still life pairing wood and stone vessels without harsh studio bounce.\n\nIf helpful, grab a 15-minute slot at ivoragraphica.lovable.app or reply here.\n\nBest,\nIvoragraphica Studio\n\nP.S. Curious how your ash glaze tableware series in Lisbon was fired this season.`,
          campaignId: "cmp_q4_outreach",
          idempotencyKey: "roi-send-1",
          qaContext: dossier,
        }),
      });
      assert.equal(sendRes.status, 200);

      // 2. Log matched deal and manual deal
      const matchedDealRes = await fetch(`${baseUrl}/api/roi/deals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({
          email: "claire@ateliersolenne.test",
          clientName: "Claire Vance",
          companyName: "Atelier Solenne",
          dealValue: 4800,
          stage: "closed_won",
        }),
      });
      assert.equal(matchedDealRes.status, 201);
      const matchedDeal = (await matchedDealRes.json()) as {
        deal: { attributionStatus: string; attributedThreadId?: string; campaignSource: string };
      };
      assert.equal(matchedDeal.deal.attributionStatus, "verified_outbound_match");
      assert.equal(matchedDeal.deal.attributedThreadId, "thread-roi-1");
      assert.equal(matchedDeal.deal.campaignSource, "cmp_q4_outreach");

      const manualDealRes = await fetch(`${baseUrl}/api/roi/deals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({
          email: "inbound@referral.test",
          dealValue: 2000,
          stage: "pipeline",
        }),
      });
      assert.equal(manualDealRes.status, 201);
      const manualDeal = (await manualDealRes.json()) as { deal: { attributionStatus: string } };
      assert.equal(manualDeal.deal.attributionStatus, "manual_unlinked");

      // 3. SSRF blocking on CRM webhook settings
      const badUrls = [
        "http://hooks.crm.example.com/deals",
        "https://localhost/hook",
        "https://127.0.0.1/hook",
        "https://169.254.169.254/latest/meta-data",
        "https://10.0.0.5/hook",
        "https://rebind.evil.test/hook",
      ];
      for (const badUrl of badUrls) {
        const res = await fetch(`${baseUrl}/api/roi/settings`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
          body: JSON.stringify({ crmProvider: "hubspot", crmWebhookUrl: badUrl }),
        });
        assert.equal(res.status, 400, `Expected 400 for blocked URL ${badUrl}`);
      }

      // 4. Configure safe HTTPS webhook and push deals to CRM
      const saveSettingsRes = await fetch(`${baseUrl}/api/roi/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
        body: JSON.stringify({
          campaignCost: 400,
          crmProvider: "hubspot",
          crmWebhookUrl: "https://hooks.crm.example.com/deals",
          autoSyncOnCreate: true,
        }),
      });
      assert.equal(saveSettingsRes.status, 200);

      const syncRes = await fetch(`${baseUrl}/api/roi/crm-sync`, {
        method: "POST",
        headers: { Authorization: "Bearer token-user-a" },
      });
      assert.equal(syncRes.status, 200);
      const syncData = (await syncRes.json()) as {
        syncedCount: number;
        deals: Array<{ crmSyncStatus: string }>;
      };
      assert.equal(syncData.syncedCount, 2);
      assert.ok(syncData.deals.every((d) => d.crmSyncStatus === "synced"));
      assert.equal(webhookPayloads.length, 1);
      assert.equal(webhookPayloads[0].event, "bulkmail.roi_sync");
      assert.equal(webhookPayloads[0].dealsCount, 2);
    } finally {
      globalThis.fetch = originalFetch;
      (dns.promises as any).lookup = originalDnsLookup;
    }
  });
});

test("Team Workspaces enforce invitations, RBAC role restrictions (403 for Copywriter), and member removal", async () => {
  await withServer({}, async ({ baseUrl }) => {
    // 1. User A creates a shared workspace
    const createWsRes = await fetch(`${baseUrl}/api/workspaces`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({ name: "Agency Growth Desk" }),
    });
    assert.equal(createWsRes.status, 201);
    const { workspace } = (await createWsRes.json()) as { workspace: { workspaceId: string } };
    const wsId = workspace.workspaceId;

    // 2. User A invites User B as Copywriter
    const inviteRes = await fetch(`${baseUrl}/api/workspaces/invites`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-a",
        "X-Workspace-Id": wsId,
      },
      body: JSON.stringify({ email: "b@studio.test", role: "Copywriter" }),
    });
    assert.equal(inviteRes.status, 201);
    const inviteData = (await inviteRes.json()) as {
      invite: { inviteId: string };
      sig: string;
    };

    // 3. User C (wrong email) cannot accept User B's invite (403)
    const wrongAcceptRes = await fetch(`${baseUrl}/api/workspaces/invites/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-c" },
      body: JSON.stringify({ inviteId: inviteData.invite.inviteId, sig: inviteData.sig }),
    });
    assert.equal(wrongAcceptRes.status, 403);

    // 4. User B accepts invite cleanly
    const acceptRes = await fetch(`${baseUrl}/api/workspaces/invites/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-b" },
      body: JSON.stringify({ inviteId: inviteData.invite.inviteId, sig: inviteData.sig }),
    });
    assert.equal(acceptRes.status, 200);

    // 5. Copywriter User B can read workspace & ROI summary, but is blocked (403) from sending, scheduling, CRM settings, or inviting
    const readWsRes = await fetch(`${baseUrl}/api/workspaces`, {
      headers: { Authorization: "Bearer token-user-b", "X-Workspace-Id": wsId },
    });
    assert.equal(readWsRes.status, 200);
    const readWsData = (await readWsRes.json()) as { currentRole: string };
    assert.equal(readWsData.currentRole, "Copywriter");

    const copywriterBlockedCalls = [
      fetch(`${baseUrl}/api/send-bulk`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-b",
          "X-Workspace-Id": wsId,
        },
        body: JSON.stringify({ contacts: [{ Email: "x@y.test" }], subjects: ["Hi"], body: "Body" }),
      }),
      fetch(`${baseUrl}/api/follow-ups/schedule`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-b",
          "X-Workspace-Id": wsId,
        },
        body: JSON.stringify({ subject: "Sub", body: "Body", recipients: [{ email: "x@y.test" }] }),
      }),
      fetch(`${baseUrl}/api/roi/settings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-b",
          "X-Workspace-Id": wsId,
        },
        body: JSON.stringify({ campaignCost: 999 }),
      }),
      fetch(`${baseUrl}/api/workspaces/invites`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-user-b",
          "X-Workspace-Id": wsId,
        },
        body: JSON.stringify({ email: "c@studio.test", role: "Copywriter" }),
      }),
    ];
    for (const reqPromise of copywriterBlockedCalls) {
      const resp = await reqPromise;
      assert.equal(resp.status, 403);
    }

    // 6. Admin promotes User B to SDR / Campaign Specialist -> now allowed to schedule follow-ups, still blocked (403) from Admin CRM settings
    const promoteRes = await fetch(`${baseUrl}/api/workspaces/members/user-b/role`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-a",
        "X-Workspace-Id": wsId,
      },
      body: JSON.stringify({ role: "SDR / Campaign Specialist" }),
    });
    assert.equal(promoteRes.status, 200);

    const sdrScheduleRes = await fetch(`${baseUrl}/api/follow-ups/schedule`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-b",
        "X-Workspace-Id": wsId,
      },
      body: JSON.stringify({
        subject: "SDR Follow-up",
        body: "Hello from SDR",
        recipients: [{ email: "prospect@brand.test" }],
        scheduledAtMs: Date.now() + 60_000,
      }),
    });
    assert.equal(sdrScheduleRes.status, 201);

    const sdrAdminRes = await fetch(`${baseUrl}/api/roi/settings`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-b",
        "X-Workspace-Id": wsId,
      },
      body: JSON.stringify({ campaignCost: 500 }),
    });
    assert.equal(sdrAdminRes.status, 403);

    // 7. Admin removes User B -> immediately denied access to workspace (403)
    const removeRes = await fetch(`${baseUrl}/api/workspaces/members/user-b`, {
      method: "DELETE",
      headers: {
        Authorization: "Bearer token-user-a",
        "X-Workspace-Id": wsId,
      },
    });
    assert.equal(removeRes.status, 200);

    const afterRemoveRes = await fetch(`${baseUrl}/api/workspaces`, {
      headers: { Authorization: "Bearer token-user-b", "X-Workspace-Id": wsId },
    });
    assert.equal(afterRemoveRes.status, 403);
  });
});

test("OAuth status persists non-secret Gmail integration metadata across requests without storing tokens", async () => {
  await withServer({}, async ({ baseUrl }) => {
    const saveRes = await fetch(`${baseUrl}/api/oauth/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-user-a" },
      body: JSON.stringify({
        connectedEmail: "a@studio.test",
        scopes: [
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://www.googleapis.com/auth/gmail.send",
        ],
        accessToken: "secret-should-not-be-stored",
      }),
    });
    assert.equal(saveRes.status, 200);

    const getRes = await fetch(`${baseUrl}/api/oauth/status`, {
      headers: { Authorization: "Bearer token-user-a" },
    });
    assert.equal(getRes.status, 200);
    const rawText = await getRes.text();
    assert.equal(rawText.includes("secret-should-not-be-stored"), false);
    const parsed = JSON.parse(rawText) as {
      oauthStatus: { provider: string; connectedEmail: string; scopes: string[] };
    };
    assert.equal(parsed.oauthStatus.provider, "google_gmail");
    assert.equal(parsed.oauthStatus.connectedEmail, "a@studio.test");
    assert.equal(parsed.oauthStatus.scopes.length, 2);
  });
});

