import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { DatabaseSync } from "node:sqlite";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { GoogleGenAI, Type } from "@google/genai";
import dns from "dns";
import { evaluate10Rules } from "./src/lib/studioQa";
import firebaseConfigJson from "./firebase-applet-config.json";
import {
  FirestoreRestClient,
  FirestoreRestConfig,
  getFirestoreRestConfig,
  safeFirestoreDocId,
} from "./src/lib/firestoreRest";
import { validateSafeOutboundWebhookUrl } from "./src/lib/urlSafety";
import {
  WorkspaceFeatureStore,
  initWorkspaceFeatureTables,
  VALID_WORKSPACE_ROLES,
  WorkspaceRole,
  ScheduledJobRecord,
  RoiDealRecord,
  FollowUpSequenceRecord,
  RoiSettingsRecord,
  signInviteToken,
} from "./src/server/workspaceFeatures";

dotenv.config();

const isTestRunner =
  process.env.SKIP_SERVER_LISTEN === "1" ||
  process.argv.some((arg) => arg === "--test" || arg.endsWith(".test.ts"));

export const escapeHtml = (str: string): string =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const FIREBASE_APP_CONFIG: {
  apiKey?: string;
  projectId?: string;
  firestoreDatabaseId?: string;
} = firebaseConfigJson || {};

export function resolveCanonicalOrigin(
  configuredAppUrl: string | undefined,
  reqProtocol: string,
  reqHost: string | undefined,
  nodeEnv: string | undefined
): string {
  const raw = (configuredAppUrl || "").trim();
  if (raw && raw !== "MY_APP_URL") {
    try {
      const parsed = new URL(raw);
      const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (parsed.protocol === "https:" || (parsed.protocol === "http:" && (nodeEnv !== "production" || isLocal))) {
        return parsed.origin;
      }
    } catch {
      // fall through to validation below
    }
  }
  if (nodeEnv === "production") {
    throw new Error("APP_URL must be configured as a valid HTTPS URL in production.");
  }
  const safeHost = (reqHost || "localhost:3000").replace(/[^a-zA-Z0-9.:-]/g, "");
  const proto = reqProtocol === "https" ? "https" : "http";
  return `${proto}://${safeHost}`;
}

export function signUnsubscribeToken(email: string, secret: string, ownerUid = ""): string {
  const payload = ownerUid ? `${email.trim().toLowerCase()}|${ownerUid}` : email.trim().toLowerCase();
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

export function verifyUnsubscribeToken(
  email: string,
  token: string,
  secret: string,
  ownerUid = ""
): boolean {
  if (!email || !token || typeof token !== "string") return false;
  const check = (expected: string) => {
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(token.trim(), "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  if (ownerUid && check(signUnsubscribeToken(email, secret, ownerUid))) {
    return true;
  }
  return check(signUnsubscribeToken(email, secret, ""));
}

export function buildUnsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  if (!unsubscribeUrl) return {};
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export function signClickTrackToken(trackingId: string, destUrl: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(`click|${trackingId}|${destUrl}`).digest("hex");
}

export function verifyClickTrackToken(
  trackingId: string,
  encodedUrl: string,
  sig: string,
  secret: string
): string | null {
  if (!trackingId || !encodedUrl || !sig) return null;
  let destUrl = "";
  try {
    destUrl = Buffer.from(encodedUrl, "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!/^https?:\/\//i.test(destUrl)) return null;
  const expected = signClickTrackToken(trackingId, destUrl, secret);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig.trim(), "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return destUrl;
}

export function classifySmtpError(err: any): {
  errorType: "hard_bounce" | "soft_bounce" | "config_or_auth";
  smtpCode?: string;
} {
  const code = err?.responseCode ? String(err.responseCode) : undefined;
  const nodeCode = err?.code ? String(err.code).toUpperCase() : "";
  const command = err?.command ? String(err.command).toUpperCase() : "";
  const msg = String(err?.response || err?.message || "");
  const lower = msg.toLowerCase();

  // 1. Auth or SMTP server connection/DNS configuration failures (never suppress recipients)
  const smtpHost = (process.env.SMTP_HOST || "").toLowerCase();
  const isConnectionNodeError =
    nodeCode === "EAUTH" ||
    nodeCode === "ECONNREFUSED" ||
    nodeCode === "EHOSTUNREACH" ||
    nodeCode === "ECONNECTION" ||
    (command === "CONN" && (nodeCode === "ENOTFOUND" || nodeCode === "EAI_AGAIN" || nodeCode === "ETIMEDOUT")) ||
    (smtpHost && lower.includes(smtpHost) && /enotfound|econnrefused|econnection|eai_again|etimedout/i.test(lower));

  if (
    code === "535" ||
    isConnectionNodeError ||
    /authentication failed|invalid login|username and password not accepted|5\.7\.8\b|\b535\b/i.test(lower)
  ) {
    return { errorType: "config_or_auth", smtpCode: code || nodeCode || "AUTH" };
  }

  // 2. Temporary failures, quota full, rate limits, greylisting, or policy/reputation blocks (soft bounce — never blacklist)
  const isTransientOrPolicy =
    (code !== undefined && code.startsWith("4")) ||
    /\b4\.\d+\.\d+\b/.test(lower) ||
    /\b5\.7\.\d+\b/.test(lower) ||
    /\b5\.2\.2\b/.test(lower) ||
    nodeCode === "ENOTFOUND" ||
    nodeCode === "EAI_AGAIN" ||
    nodeCode === "ETIMEDOUT" ||
    /policy|spam|reputation|blocked|blocklist|blacklist|dmarc|dkim|spf|relay access denied|relaying denied|rate limit|too many|greylist|try again|temporarily|mailbox full|over quota|quota exceeded/i.test(
      lower
    );

  if (isTransientOrPolicy) {
    return {
      errorType: "soft_bounce",
      smtpCode: code || nodeCode || undefined,
    };
  }

  // 3. Strict permanent mailbox-nonexistent hard bounce only
  const hasExplicitUnknownUserPhrase =
    /user unknown|no such user|does not exist|mailbox not found|no mailbox|unknown user|invalid mailbox|unknown recipient|no such recipient|account has been disabled|account does not exist|address not found|recipient address rejected.*(unknown|not exist|not found)/i.test(
      lower
    );
  const hasPermanentDsnCode = /\b5\.1\.(1|2|3|10)\b|\b5\.2\.1\b/.test(lower);

  if (code === "551" || hasPermanentDsnCode || ((code === "550" || code === "553" || !code) && hasExplicitUnknownUserPhrase)) {
    return { errorType: "hard_bounce", smtpCode: code || nodeCode || "550" };
  }

  // Generic 550/554 or unknown errors default conservatively to soft_bounce
  return {
    errorType: "soft_bounce",
    smtpCode: code || nodeCode || undefined,
  };
}

export function isAmbiguousSmtpDeliveryError(err: any): boolean {
  if (err?.responseCode) return false;
  const nodeCode = err?.code ? String(err.code).toUpperCase() : "";
  const command = err?.command ? String(err.command).toUpperCase() : "";
  if (nodeCode === "EAUTH" || nodeCode === "ECONNREFUSED" || nodeCode === "EHOSTUNREACH") {
    return false;
  }
  if (command === "CONN" && (nodeCode === "ENOTFOUND" || nodeCode === "EAI_AGAIN")) {
    return false;
  }
  return (
    nodeCode === "ETIMEDOUT" ||
    nodeCode === "ECONNRESET" ||
    nodeCode === "ESOCKET" ||
    nodeCode === "EPIPE" ||
    /timed?\s*out|econnreset|esocket|socket\s*closed|epipe|connection closed/i.test(
      String(err?.message || err?.response || "")
    )
  );
}

export const checkDomainDns = (
  domain: string
): Promise<{ mxFound: boolean; aRecordFallback: boolean; domainReachable: boolean }> => {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      resolve({ mxFound: false, aRecordFallback: false, domainReachable: false });
    }, 2000);

    dns.resolveMx(domain, (err, addresses) => {
      if (!err && addresses && addresses.length > 0) {
        clearTimeout(timeout);
        resolve({ mxFound: true, aRecordFallback: false, domainReachable: true });
      } else {
        dns.resolve4(domain, (err2, addresses2) => {
          clearTimeout(timeout);
          if (!err2 && addresses2 && addresses2.length > 0) {
            resolve({ mxFound: false, aRecordFallback: true, domainReachable: true });
          } else {
            resolve({ mxFound: false, aRecordFallback: false, domainReachable: false });
          }
        });
      }
    });
  });
};

const checkDomainSpfDmarc = async (
  domain: string
): Promise<{ spfFound: boolean; dmarcFound: boolean; spfRecord?: string; dmarcRecord?: string }> => {
  const resolveTxtSafe = (host: string): Promise<string[]> =>
    new Promise((resolve) => {
      const timeout = setTimeout(() => resolve([]), 2000);
      dns.resolveTxt(host, (err, records) => {
        clearTimeout(timeout);
        if (err || !records) return resolve([]);
        resolve(records.map((chunks) => chunks.join("")));
      });
    });

  const [rootTxt, dmarcTxt] = await Promise.all([
    resolveTxtSafe(domain),
    resolveTxtSafe(`_dmarc.${domain}`),
  ]);

  const spfRecord = rootTxt.find((r) => r.toLowerCase().startsWith("v=spf1"));
  const dmarcRecord = dmarcTxt.find((r) => r.toLowerCase().startsWith("v=dmarc1"));
  return {
    spfFound: Boolean(spfRecord),
    dmarcFound: Boolean(dmarcRecord),
    spfRecord,
    dmarcRecord,
  };
};

let genAIClient: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI {
  if (!genAIClient) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY environment variable is required. Please configure it in Settings > Secrets.");
    }
    genAIClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return genAIClient;
}

async function generateContentWithRetry(ai: GoogleGenAI, params: any, maxRetries = 3): Promise<any> {
  let attempt = 0;
  let delay = 600; // start with 600ms delay

  while (true) {
    try {
      return await ai.models.generateContent(params);
    } catch (error: any) {
      attempt++;
      const errorMessage = error.message || String(error);
      const isRetryable =
        errorMessage.includes("503") ||
        errorMessage.includes("UNAVAILABLE") ||
        errorMessage.includes("429") ||
        errorMessage.includes("RESOURCE_EXHAUSTED") ||
        errorMessage.includes("high demand") ||
        errorMessage.includes("temporary");

      if (isRetryable && attempt <= maxRetries) {
        console.warn(`Gemini API 503/429 encountered on attempt ${attempt}. Retrying in ${delay}ms... Error:`, errorMessage);
        await new Promise((resolve) => setTimeout(resolve, delay));
        delay *= 2; // exponential backoff
        continue;
      }

      // If we failed after all retries on the main model, try gemini-3.1-flash-lite
      if ((params.model === "gemini-4-hydrogen" || params.model === "gemini-3.6-flash" || params.model === "gemini-3.5-flash") && attempt > maxRetries) {
        console.warn(`Attempting fallback to 'gemini-3.1-flash-lite' due to persistent high demand on '${params.model}'...`);
        try {
          const fallbackParams = { ...params, model: "gemini-3.1-flash-lite" };
          return await ai.models.generateContent(fallbackParams);
        } catch (fallbackError: any) {
          console.error("Fallback model 'gemini-3.1-flash-lite' also failed:", fallbackError);
          throw fallbackError;
        }
      }

      throw error;
    }
  }
}

// Persistent per-user engagement store
interface EngagementEvent {
  timestamp: number;
  email: string;
}
interface EngagementStats {
  sent: number;
  opens: number;
  clicks: number;
  emails: Record<string, { opens: number; clicks: number; subject: string; email: string }>;
  openEvents: EngagementEvent[];
  clickEvents: EngagementEvent[];
}
interface PersistedEngagementStore {
  byUser: Record<string, EngagementStats>;
  trackingOwnerById: Record<string, string>;
  trackedLinksById: Record<string, Record<string, string>>;
}

const createEmptyEngagement = (): EngagementStats => ({
  sent: 0,
  opens: 0,
  clicks: 0,
  emails: {},
  openEvents: [],
  clickEvents: [],
});

interface AuthUser {
  uid: string;
  email: string;
}

interface AuthedRequest extends express.Request {
  authUser?: AuthUser;
  firebaseIdToken?: string;
  workspaceId?: string;
  workspaceRole?: WorkspaceRole;
}

interface SuppressedEntry {
  email: string;
  reason: "bounced" | "unsubscribed" | "manual_blacklist";
  source: string;
  addedAt: number;
}

export function initDatabase(customDbPath?: string): DatabaseSync {
  const targetDbPath = customDbPath || path.join(process.env.DATA_DIR || path.join(process.cwd(), ".data"), "app_state.db");
  fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
  const db = new DatabaseSync(targetDbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS server_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      user_uid TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS engagement_users (
      user_uid TEXT PRIMARY KEY,
      stats_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_owners (
      tracking_id TEXT PRIMARY KEY,
      user_uid TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_links (
      tracking_id TEXT NOT NULL,
      link_id TEXT NOT NULL,
      dest_url TEXT NOT NULL,
      PRIMARY KEY (tracking_id, link_id)
    );

    CREATE TABLE IF NOT EXISTS quotas (
      user_uid TEXT NOT NULL,
      category TEXT NOT NULL,
      window_date TEXT NOT NULL,
      daily_count INTEGER NOT NULL DEFAULT 0,
      minute_timestamps_json TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (user_uid, category)
    );

    CREATE TABLE IF NOT EXISTS idempotency_locks (
      key TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      message_id TEXT,
      thread_id TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sent_threads (
      user_uid TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      message_id TEXT,
      campaign_id TEXT,
      sent_at INTEGER NOT NULL,
      PRIMARY KEY (user_uid, thread_id)
    );

    CREATE TABLE IF NOT EXISTS suppression_audit (
      id TEXT PRIMARY KEY,
      user_uid TEXT NOT NULL,
      email TEXT NOT NULL,
      previous_reason TEXT NOT NULL,
      re_consent_note TEXT NOT NULL,
      confirmed_by TEXT NOT NULL,
      reinstated_at INTEGER NOT NULL
    );
  `);

  const sentThreadCols = db.prepare("PRAGMA table_info(sent_threads)").all() as { name: string }[];
  if (sentThreadCols.length > 0 && !sentThreadCols.some((c) => c.name === "campaign_id")) {
    db.exec("ALTER TABLE sent_threads ADD COLUMN campaign_id TEXT;");
  }

  // User-scoped suppression table (with automatic migration from legacy global table)
  const suppCols = db.prepare("PRAGMA table_info(suppression)").all() as { name: string }[];
  if (suppCols.length === 0) {
    db.exec(`
      CREATE TABLE suppression (
        user_uid TEXT NOT NULL,
        email TEXT NOT NULL,
        reason TEXT NOT NULL,
        source TEXT NOT NULL,
        added_at INTEGER NOT NULL,
        PRIMARY KEY (user_uid, email)
      );
    `);
  } else if (!suppCols.some((c) => c.name === "user_uid")) {
    db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE suppression RENAME TO suppression_legacy;
      CREATE TABLE suppression (
        user_uid TEXT NOT NULL,
        email TEXT NOT NULL,
        reason TEXT NOT NULL,
        source TEXT NOT NULL,
        added_at INTEGER NOT NULL,
        PRIMARY KEY (user_uid, email)
      );
      INSERT OR IGNORE INTO suppression (user_uid, email, reason, source, added_at)
      SELECT '__global_unsub__', email, reason, source, added_at FROM suppression_legacy;
      DROP TABLE suppression_legacy;
      COMMIT;
    `);
  }

  initWorkspaceFeatureTables(db);
  return db;
}

type QuotaCategory = "send" | "ai" | "dns" | "suppression";

const QUOTA_LIMITS: Record<
  QuotaCategory,
  { maxBatch: number; perMinute: number; perDay: number; label: string }
> = {
  send: { maxBatch: 100, perMinute: 30, perDay: 500, label: "outbound sends" },
  ai: { maxBatch: 1, perMinute: 20, perDay: 250, label: "AI generation requests" },
  dns: { maxBatch: 150, perMinute: 60, perDay: 1500, label: "DNS/inbox check units" },
  suppression: { maxBatch: 100, perMinute: 60, perDay: 1000, label: "suppression operations" },
};

export type AuthVerifierFn = (token: string) => Promise<AuthUser | null>;

export interface CreateServerOptions {
  dbPath?: string;
  authVerifier?: AuthVerifierFn;
  unsubscribeSecret?: string;
  configuredAppUrl?: string;
  nodeEnv?: string;
  firestoreConfig?: Partial<FirestoreRestConfig>;
  smtpTransportFactory?: () => nodemailer.Transporter;
}

export async function createServerApp(options: CreateServerOptions = {}) {
  const effectiveNodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  const app = express();
  app.set("trust proxy", 1);

  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: false }));

  // Fail closed in production if APP_URL is missing or non-HTTPS before serving traffic
  if (effectiveNodeEnv === "production") {
    resolveCanonicalOrigin(
      options.configuredAppUrl ?? process.env.APP_URL,
      "https",
      undefined,
      "production"
    );
  }

  const fsCfg = getFirestoreRestConfig(options.firestoreConfig);
  if (effectiveNodeEnv === "production" && !fsCfg) {
    throw new Error(
      "Cloud Firestore configuration (projectId and firestoreDatabaseId) is required in production."
    );
  }
  const fsClient = fsCfg ? new FirestoreRestClient(fsCfg) : null;

  // Never open disposable local SQLite in production; local SQLite serves only non-production dev/tests
  const db: DatabaseSync | null =
    effectiveNodeEnv !== "production" ? initDatabase(options.dbPath) : null;
  const featureStore = new WorkspaceFeatureStore(db, fsClient);

  // Stable unsubscribe secret: mandatory in production; persisted dev/test fallback only outside production
  const resolveUnsubscribeSecret = (): string => {
    const envSecret = (options.unsubscribeSecret ?? process.env.UNSUBSCRIBE_SECRET ?? "").trim();
    if (envSecret && envSecret !== "MY_UNSUBSCRIBE_SECRET") {
      if (effectiveNodeEnv === "production" && envSecret.length < 16) {
        throw new Error("UNSUBSCRIBE_SECRET must be at least 16 characters in production.");
      }
      return envSecret;
    }
    if (effectiveNodeEnv === "production") {
      throw new Error("UNSUBSCRIBE_SECRET environment variable must be set to a persistent secret in production.");
    }
    if (db) {
      const row = db.prepare("SELECT value FROM server_meta WHERE key = 'unsubscribe_secret'").get() as
        | { value?: string }
        | undefined;
      if (row?.value) return row.value;
      const generated = crypto.randomBytes(32).toString("hex");
      db.prepare("INSERT OR IGNORE INTO server_meta (key, value) VALUES ('unsubscribe_secret', ?)").run(
        generated
      );
      return (
        (
          db.prepare("SELECT value FROM server_meta WHERE key = 'unsubscribe_secret'").get() as
            | { value?: string }
            | undefined
        )?.value || generated
      );
    }
    return crypto.randomBytes(32).toString("hex");
  };
  const unsubscribeSecret = resolveUnsubscribeSecret();

  const getCanonicalBaseOrigin = (req: express.Request): string =>
    resolveCanonicalOrigin(
      options.configuredAppUrl ?? process.env.APP_URL,
      req.protocol,
      req.get("host"),
      effectiveNodeEnv
    );

  const runInTransaction = <T>(fn: () => T): T => {
    if (!db) {
      throw new Error("Local SQLite database is disabled.");
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
  };

  // Optional local SQLite prepared statements (disabled in production)
  const stmtHasSuppression = db?.prepare(
    "SELECT 1 AS found FROM suppression WHERE (user_uid = ? OR user_uid = '__global_unsub__') AND email = ?"
  );
  const stmtListSuppression = db?.prepare(
    "SELECT email, reason, source, added_at AS addedAt FROM suppression WHERE user_uid = ? ORDER BY added_at DESC"
  );
  const stmtInsertSuppression = db?.prepare(
    "INSERT OR IGNORE INTO suppression (user_uid, email, reason, source, added_at) VALUES (?, ?, ?, ?, ?)"
  );
  const stmtGetSuppressionByEmail = db?.prepare(
    "SELECT email, reason, source, added_at AS addedAt FROM suppression WHERE user_uid = ? AND email = ?"
  );
  const stmtDeleteSuppressionByEmail = db?.prepare(
    "DELETE FROM suppression WHERE user_uid = ? AND email = ?"
  );
  const stmtDeleteSuppressionByReason = db?.prepare(
    "DELETE FROM suppression WHERE user_uid = ? AND reason = ?"
  );
  const stmtInsertSuppressionAudit = db?.prepare(
    "INSERT INTO suppression_audit (id, user_uid, email, previous_reason, re_consent_note, confirmed_by, reinstated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  const stmtListSuppressionAudit = db?.prepare(
    "SELECT id, email, previous_reason AS previousReason, re_consent_note AS reConsentNote, confirmed_by AS confirmedBy, reinstated_at AS reinstatedAt FROM suppression_audit WHERE user_uid = ? ORDER BY reinstated_at DESC LIMIT 200"
  );

  const stmtInsertSentThread = db?.prepare(
    "INSERT OR REPLACE INTO sent_threads (user_uid, thread_id, recipient_email, message_id, campaign_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const stmtListSentThreads = db?.prepare(
    "SELECT thread_id AS threadId, recipient_email AS recipientEmail, message_id AS messageId, campaign_id AS campaignId, sent_at AS sentAt FROM sent_threads WHERE user_uid = ?"
  );

  const stmtGetCampaign = db?.prepare("SELECT state_json FROM campaigns WHERE user_uid = ?");
  const stmtUpsertCampaign = db?.prepare(`
    INSERT INTO campaigns (user_uid, state_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_uid) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at
  `);
  const stmtDeleteCampaign = db?.prepare("DELETE FROM campaigns WHERE user_uid = ?");

  const stmtGetEngagement = db?.prepare("SELECT stats_json FROM engagement_users WHERE user_uid = ?");
  const stmtUpsertEngagement = db?.prepare(`
    INSERT INTO engagement_users (user_uid, stats_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_uid) DO UPDATE SET stats_json = excluded.stats_json, updated_at = excluded.updated_at
  `);
  const stmtGetTrackingOwner = db?.prepare("SELECT user_uid FROM tracking_owners WHERE tracking_id = ?");
  const stmtInsertTrackingOwner = db?.prepare(
    "INSERT OR REPLACE INTO tracking_owners (tracking_id, user_uid, created_at) VALUES (?, ?, ?)"
  );
  const stmtDeleteTrackingOwner = db?.prepare("DELETE FROM tracking_owners WHERE tracking_id = ?");
  const stmtInsertTrackingLink = db?.prepare(
    "INSERT OR REPLACE INTO tracking_links (tracking_id, link_id, dest_url) VALUES (?, ?, ?)"
  );
  const stmtGetTrackingLink = db?.prepare(
    "SELECT dest_url FROM tracking_links WHERE tracking_id = ? AND link_id = ?"
  );
  const stmtDeleteTrackingLinks = db?.prepare("DELETE FROM tracking_links WHERE tracking_id = ?");

  const stmtGetIdem = db?.prepare(
    "SELECT status, message_id, thread_id, error, created_at FROM idempotency_locks WHERE key = ?"
  );
  const stmtInsertIdem = db?.prepare(
    "INSERT INTO idempotency_locks (key, status, created_at, updated_at) VALUES (?, 'in_flight', ?, ?)"
  );
  const stmtCompleteIdem = db?.prepare(
    "UPDATE idempotency_locks SET status = 'sent', message_id = ?, thread_id = ?, updated_at = ? WHERE key = ?"
  );
  const stmtMarkAmbiguousIdem = db?.prepare(
    "UPDATE idempotency_locks SET status = 'ambiguous_in_doubt', error = ?, updated_at = ? WHERE key = ?"
  );
  const stmtReleaseIdem = db?.prepare(
    "DELETE FROM idempotency_locks WHERE key = ? AND status = 'in_flight'"
  );
  const stmtDeleteIdem = db?.prepare("DELETE FROM idempotency_locks WHERE key = ?");

  const stmtGetQuota = db?.prepare(
    "SELECT window_date, daily_count, minute_timestamps_json FROM quotas WHERE user_uid = ? AND category = ?"
  );
  const stmtUpsertQuota = db?.prepare(`
    INSERT INTO quotas (user_uid, category, window_date, daily_count, minute_timestamps_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_uid, category) DO UPDATE SET
      window_date = excluded.window_date,
      daily_count = excluded.daily_count,
      minute_timestamps_json = excluded.minute_timestamps_json
  `);

  const useFirestoreForUser = (idToken?: string): boolean => Boolean(fsClient && idToken);

  // User-scoped Suppression Store (Cloud Firestore when idToken available; local SQLite fallback in dev/test)
  const isSuppressedEmail = async (
    userUid: string,
    email: string,
    idToken?: string
  ): Promise<boolean> => {
    const clean = email.trim().toLowerCase();
    if (!clean) return false;
    if (useFirestoreForUser(idToken)) {
      const doc = await fsClient!.getDoc(
        `users/${userUid}/suppressions/${safeFirestoreDocId(clean)}`,
        idToken!
      );
      return doc.exists;
    }
    if (stmtHasSuppression) {
      return Boolean(stmtHasSuppression.get(userUid, clean));
    }
    return false;
  };

  const listSuppressions = async (userUid: string, idToken?: string): Promise<SuppressedEntry[]> => {
    if (useFirestoreForUser(idToken)) {
      const docs = await fsClient!.listDocs(`users/${userUid}/suppressions`, idToken!, 300);
      return docs
        .map((d) => ({
          email: String(d.data.email || "").toLowerCase(),
          reason: (d.data.reason === "bounced" || d.data.reason === "unsubscribed"
            ? d.data.reason
            : "manual_blacklist") as SuppressedEntry["reason"],
          source: String(d.data.source || ""),
          addedAt: Number(d.data.addedAt || 0),
        }))
        .filter((e) => Boolean(e.email))
        .sort((a, b) => b.addedAt - a.addedAt);
    }
    if (stmtListSuppression) {
      return stmtListSuppression.all(userUid) as unknown as SuppressedEntry[];
    }
    return [];
  };

  const addServerSuppression = async (
    userUid: string,
    email: string,
    reason: SuppressedEntry["reason"],
    source: string,
    idToken?: string
  ): Promise<void> => {
    const clean = email.trim().toLowerCase().slice(0, 320);
    if (!clean || clean.length < 3) return;
    const cleanSource = String(source || "Manual").slice(0, 200);
    const now = Date.now();
    if (useFirestoreForUser(idToken)) {
      const relPath = `users/${userUid}/suppressions/${safeFirestoreDocId(clean)}`;
      const existing = await fsClient!.getDoc(relPath, idToken!);
      const write = existing.exists
        ? fsClient!.buildPatchWrite(
            relPath,
            { reason, source: cleanSource, addedAt: now },
            { updateTime: existing.updateTime }
          )
        : fsClient!.buildUpsertWrite(
            relPath,
            {
              userId: userUid,
              email: clean,
              reason,
              source: cleanSource,
              addedAt: now,
            },
            { isCreate: true, currentDocument: { exists: false } }
          );
      const res = await fsClient!.commitWrites([write], idToken!);
      if (!res.ok) {
        throw new Error(`Firestore suppression write failed (${res.status}): ${res.error || ""}`);
      }
      return;
    }
    if (stmtInsertSuppression) {
      stmtInsertSuppression.run(userUid || "__global_unsub__", clean, reason, cleanSource, now);
      return;
    }
    throw new Error("Server-side unauthenticated suppression persistence requires Firebase service IAM or an active user session.");
  };

  const addServerSuppressionsBatch = async (
    userUid: string,
    entries: Array<{ email: string; reason?: string; source?: string }>,
    idToken?: string
  ): Promise<void> => {
    const cleanList = entries
      .filter((e) => e?.email && typeof e.email === "string" && e.email.trim().length >= 3)
      .map((e) => ({
        email: e.email.trim().toLowerCase().slice(0, 320),
        reason: (e.reason === "bounced" || e.reason === "unsubscribed"
          ? e.reason
          : "manual_blacklist") as SuppressedEntry["reason"],
        source: String(e.source || "Client Sync").slice(0, 200),
      }));
    if (cleanList.length === 0) return;

    if (useFirestoreForUser(idToken)) {
      const existingDocs = await fsClient!.listDocs(`users/${userUid}/suppressions`, idToken!, 500);
      const existingIds = new Set(existingDocs.map((d) => d.id));
      const now = Date.now();
      const writes: Array<Record<string, any>> = [];
      const seenDocIds = new Set<string>();
      for (const item of cleanList) {
        const docId = safeFirestoreDocId(item.email);
        if (seenDocIds.has(docId)) continue;
        seenDocIds.add(docId);
        const relPath = `users/${userUid}/suppressions/${docId}`;
        if (existingIds.has(docId)) {
          writes.push(
            fsClient!.buildPatchWrite(relPath, {
              reason: item.reason,
              source: item.source,
              addedAt: now,
            })
          );
        } else {
          writes.push(
            fsClient!.buildUpsertWrite(
              relPath,
              {
                userId: userUid,
                email: item.email,
                reason: item.reason,
                source: item.source,
                addedAt: now,
              },
              { isCreate: true, currentDocument: { exists: false } }
            )
          );
        }
      }
      if (writes.length > 0) {
        const res = await fsClient!.commitWrites(writes, idToken!);
        if (!res.ok) {
          throw new Error(`Firestore suppression batch commit failed (${res.status}): ${res.error || ""}`);
        }
      }
      return;
    }

    if (db && stmtInsertSuppression) {
      runInTransaction(() => {
        const now = Date.now();
        for (const item of cleanList) {
          stmtInsertSuppression.run(userUid, item.email, item.reason, item.source, now);
        }
      });
    }
  };

  const getSuppressionEntry = async (
    userUid: string,
    email: string,
    idToken?: string
  ): Promise<SuppressedEntry | null> => {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;
    if (useFirestoreForUser(idToken)) {
      const doc = await fsClient!.getDoc(
        `users/${userUid}/suppressions/${safeFirestoreDocId(clean)}`,
        idToken!
      );
      if (!doc.exists || !doc.data) return null;
      return {
        email: String(doc.data.email || clean).toLowerCase(),
        reason: (doc.data.reason === "bounced" || doc.data.reason === "unsubscribed"
          ? doc.data.reason
          : "manual_blacklist") as SuppressedEntry["reason"],
        source: String(doc.data.source || ""),
        addedAt: Number(doc.data.addedAt || 0),
      };
    }
    if (stmtGetSuppressionByEmail) {
      const row = stmtGetSuppressionByEmail.get(userUid, clean) as Record<string, unknown> | undefined;
      if (!row) return null;
      return {
        email: String(row.email || clean).toLowerCase(),
        reason: (row.reason === "bounced" || row.reason === "unsubscribed"
          ? row.reason
          : "manual_blacklist") as SuppressedEntry["reason"],
        source: String(row.source || ""),
        addedAt: Number(row.addedAt || 0),
      };
    }
    return null;
  };

  interface SuppressionAuditEntry {
    id: string;
    email: string;
    previousReason: SuppressedEntry["reason"];
    reConsentNote: string;
    confirmedBy: string;
    reinstatedAt: number;
  }

  const recordSuppressionAudit = async (
    userUid: string,
    entry: Omit<SuppressionAuditEntry, "id">,
    idToken?: string
  ): Promise<SuppressionAuditEntry> => {
    const auditId = `aud_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const cleanEmail = entry.email.trim().toLowerCase().slice(0, 320);
    const cleanNote = entry.reConsentNote.trim().slice(0, 500);
    const cleanConfirmedBy = entry.confirmedBy.trim().slice(0, 320);
    const record: SuppressionAuditEntry = {
      id: auditId,
      email: cleanEmail,
      previousReason: entry.previousReason,
      reConsentNote: cleanNote,
      confirmedBy: cleanConfirmedBy,
      reinstatedAt: entry.reinstatedAt,
    };
    if (useFirestoreForUser(idToken)) {
      const relPath = `users/${userUid}/suppressionAudit/${safeFirestoreDocId(auditId)}`;
      const write = fsClient!.buildUpsertWrite(
        relPath,
        {
          userId: userUid,
          email: record.email,
          previousReason: record.previousReason,
          reConsentNote: record.reConsentNote,
          confirmedBy: record.confirmedBy,
          reinstatedAt: record.reinstatedAt,
        },
        { isCreate: true, currentDocument: { exists: false } }
      );
      const res = await fsClient!.commitWrites([write], idToken!);
      if (!res.ok) {
        throw new Error(`Firestore suppression audit write failed (${res.status}): ${res.error || ""}`);
      }
      return record;
    }
    if (stmtInsertSuppressionAudit) {
      stmtInsertSuppressionAudit.run(
        record.id,
        userUid,
        record.email,
        record.previousReason,
        record.reConsentNote,
        record.confirmedBy,
        record.reinstatedAt
      );
    }
    return record;
  };

  const listSuppressionAudit = async (
    userUid: string,
    idToken?: string
  ): Promise<SuppressionAuditEntry[]> => {
    if (useFirestoreForUser(idToken)) {
      const docs = await fsClient!.listDocs(`users/${userUid}/suppressionAudit`, idToken!, 200);
      return docs
        .map((d) => ({
          id: d.id,
          email: String(d.data.email || "").toLowerCase(),
          previousReason: (d.data.previousReason === "bounced" || d.data.previousReason === "manual_blacklist"
            ? d.data.previousReason
            : "unsubscribed") as SuppressedEntry["reason"],
          reConsentNote: String(d.data.reConsentNote || ""),
          confirmedBy: String(d.data.confirmedBy || ""),
          reinstatedAt: Number(d.data.reinstatedAt || 0),
        }))
        .filter((e) => Boolean(e.email))
        .sort((a, b) => b.reinstatedAt - a.reinstatedAt);
    }
    if (stmtListSuppressionAudit) {
      return stmtListSuppressionAudit.all(userUid) as unknown as SuppressionAuditEntry[];
    }
    return [];
  };

  const deleteServerSuppression = async (
    userUid: string,
    target: { email?: string; reason?: "bounced" | "manual_blacklist" },
    idToken?: string
  ): Promise<void> => {
    if (useFirestoreForUser(idToken)) {
      if (target.email) {
        const docId = safeFirestoreDocId(target.email);
        const relPath = `users/${userUid}/suppressions/${docId}`;
        const existing = await fsClient!.getDoc(relPath, idToken!);
        if (existing.exists) {
          const res = await fsClient!.commitWrites([fsClient!.buildDeleteWrite(relPath)], idToken!);
          if (!res.ok) throw new Error(`Firestore suppression delete failed (${res.status})`);
        }
      } else if (target.reason) {
        const docs = await fsClient!.listDocs(`users/${userUid}/suppressions`, idToken!, 300);
        const writes = docs
          .filter((d) => d.data.reason === target.reason)
          .map((d) => fsClient!.buildDeleteWrite(`users/${userUid}/suppressions/${d.id}`));
        if (writes.length > 0) {
          const res = await fsClient!.commitWrites(writes, idToken!);
          if (!res.ok) throw new Error(`Firestore suppression bulk delete failed (${res.status})`);
        }
      }
      return;
    }
    if (target.email && stmtDeleteSuppressionByEmail) {
      stmtDeleteSuppressionByEmail.run(userUid, target.email.trim().toLowerCase());
    } else if (target.reason && stmtDeleteSuppressionByReason) {
      stmtDeleteSuppressionByReason.run(userUid, target.reason);
    }
  };

  interface SentThreadMeta {
    threadId: string;
    recipientEmail: string;
    messageId?: string;
    campaignId?: string;
    sentAt: number;
  }

  const recordSentThread = async (
    userUid: string,
    threadId: string,
    recipientEmail: string,
    messageId?: string,
    campaignId?: string,
    idToken?: string
  ): Promise<void> => {
    const cleanThreadId = String(threadId).slice(0, 128);
    const cleanEmail = recipientEmail.trim().toLowerCase().slice(0, 320);
    const cleanMsgId = messageId ? String(messageId).slice(0, 128) : undefined;
    const cleanCampaignId = campaignId ? String(campaignId).slice(0, 128) : undefined;
    const now = Date.now();
    if (useFirestoreForUser(idToken)) {
      const docId = safeFirestoreDocId(cleanThreadId);
      const relPath = `users/${userUid}/sentThreads/${docId}`;
      const existing = await fsClient!.getDoc(relPath, idToken!);
      const write = existing.exists
        ? fsClient!.buildPatchWrite(
            relPath,
            {
              recipientEmail: cleanEmail,
              ...(cleanMsgId ? { messageId: cleanMsgId } : {}),
              ...(cleanCampaignId ? { campaignId: cleanCampaignId } : {}),
              sentAt: now,
            },
            { updateTime: existing.updateTime }
          )
        : fsClient!.buildUpsertWrite(
            relPath,
            {
              userId: userUid,
              threadId: cleanThreadId,
              recipientEmail: cleanEmail,
              ...(cleanMsgId ? { messageId: cleanMsgId } : {}),
              ...(cleanCampaignId ? { campaignId: cleanCampaignId } : {}),
              sentAt: now,
            },
            { isCreate: true, currentDocument: { exists: false } }
          );
      await fsClient!.commitWrites([write], idToken!);
      return;
    }
    if (stmtInsertSentThread) {
      stmtInsertSentThread.run(
        userUid,
        cleanThreadId,
        cleanEmail,
        cleanMsgId || null,
        cleanCampaignId || null,
        now
      );
    }
  };

  const listSentThreads = async (
    userUid: string,
    idToken?: string
  ): Promise<Map<string, SentThreadMeta>> => {
    const out = new Map<string, SentThreadMeta>();
    if (useFirestoreForUser(idToken)) {
      const docs = await fsClient!.listDocs(`users/${userUid}/sentThreads`, idToken!, 500);
      for (const d of docs) {
        const tid = String(d.data.threadId || d.id || "").trim();
        if (!tid) continue;
        out.set(tid, {
          threadId: tid,
          recipientEmail: String(d.data.recipientEmail || "").toLowerCase(),
          messageId: d.data.messageId ? String(d.data.messageId) : undefined,
          campaignId: d.data.campaignId ? String(d.data.campaignId) : undefined,
          sentAt: Number(d.data.sentAt || 0),
        });
      }
      return out;
    }
    if (stmtListSentThreads) {
      const rows = stmtListSentThreads.all(userUid) as unknown as SentThreadMeta[];
      for (const r of rows) {
        if (r.threadId) out.set(r.threadId, r);
      }
    }
    return out;
  };

  const getCampaignCheckpoint = async (userUid: string, idToken?: string): Promise<any | null> => {
    if (useFirestoreForUser(idToken)) {
      const doc = await fsClient!.getDoc(`users/${userUid}/campaigns/active`, idToken!);
      if (!doc.exists || !doc.data || doc.data.status === "completed") return null;
      return {
        campaignId: doc.data.campaignId,
        status: doc.data.status,
        scheduledAtMs: doc.data.scheduledAtMs,
        campaignIndex: doc.data.campaignIndex ?? doc.data.processedCount ?? 0,
        subjects: doc.data.subjects || (doc.data.subject ? [doc.data.subject] : []),
        body: doc.data.body || "",
        campaignContacts: doc.data.campaignContacts || [],
        results: doc.data.results || [],
      };
    }
    if (stmtGetCampaign) {
      const row = stmtGetCampaign.get(userUid) as { state_json?: string } | undefined;
      if (!row?.state_json) return null;
      try {
        return JSON.parse(row.state_json);
      } catch {
        return null;
      }
    }
    return null;
  };

  const upsertCampaignCheckpoint = async (
    userUid: string,
    payload: Record<string, any>,
    idToken?: string
  ): Promise<any> => {
    const now = Date.now();
    const state = {
      ...payload,
      updatedAt: now,
    };
    if (useFirestoreForUser(idToken)) {
      const relPath = `users/${userUid}/campaigns/active`;
      const cleanContacts = Array.isArray(payload.campaignContacts)
        ? payload.campaignContacts.slice(0, 200).map((c: any) =>
            c && typeof c === "object"
              ? Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined))
              : {}
          )
        : undefined;
      const cleanResults = Array.isArray(payload.results)
        ? payload.results.slice(0, 200).map((r: any) =>
            r && typeof r === "object"
              ? Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined))
              : {}
          )
        : undefined;
      const cleanSubjects = Array.isArray(payload.subjects)
        ? payload.subjects.slice(0, 10).map((s: any) => String(s ?? "").slice(0, 300))
        : undefined;
      const campaignIdStr = String(payload.campaignId || "active").slice(0, 128);
      const processedCount = Number.isInteger(payload.campaignIndex)
        ? Math.max(0, Number(payload.campaignIndex))
        : 0;
      const totalCount = cleanContacts ? cleanContacts.length : 0;
      const successCount = cleanResults
        ? cleanResults.filter((r: any) => r?.status === "success").length
        : 0;
      const mutableFields: Record<string, unknown> = {
        campaignId: campaignIdStr,
        status: payload.scheduledAtMs ? "paused" : "running",
        subject: (cleanSubjects?.[0] || "").slice(0, 300),
        processedCount,
        totalCount,
        successCount,
        ...(Number.isFinite(payload.scheduledAtMs) && Number(payload.scheduledAtMs) >= 0
          ? { scheduledAtMs: Number(payload.scheduledAtMs) }
          : {}),
        ...(Number.isInteger(payload.campaignIndex) && Number(payload.campaignIndex) >= 0
          ? { campaignIndex: Number(payload.campaignIndex) }
          : {}),
        ...(cleanSubjects ? { subjects: cleanSubjects } : {}),
        ...(typeof payload.body === "string" ? { body: payload.body.slice(0, 30000) } : {}),
        ...(cleanContacts ? { campaignContacts: cleanContacts } : {}),
        ...(cleanResults ? { results: cleanResults } : {}),
      };
      const existing = await fsClient!.getDoc(relPath, idToken!);
      const writes: Array<Record<string, any>> = [];
      if (existing.exists && existing.data?.status !== "completed") {
        writes.push(
          fsClient!.buildPatchWrite(relPath, mutableFields, { updateTime: existing.updateTime })
        );
      } else {
        if (existing.exists) {
          writes.push(fsClient!.buildDeleteWrite(relPath));
        }
        writes.push(
          fsClient!.buildUpsertWrite(
            relPath,
            { userId: userUid, ...mutableFields },
            { isCreate: true }
          )
        );
      }
      const res = await fsClient!.commitWrites(writes, idToken!);
      if (!res.ok) {
        throw new Error(`Firestore campaign checkpoint write failed (${res.status}): ${res.error || ""}`);
      }
      return state;
    }
    if (stmtUpsertCampaign) {
      stmtUpsertCampaign.run(userUid, JSON.stringify(state), now);
    }
    return state;
  };

  const deleteCampaignCheckpoint = async (userUid: string, idToken?: string): Promise<void> => {
    if (useFirestoreForUser(idToken)) {
      const relPath = `users/${userUid}/campaigns/active`;
      const existing = await fsClient!.getDoc(relPath, idToken!);
      if (existing.exists) {
        await fsClient!.commitWrites([fsClient!.buildDeleteWrite(relPath)], idToken!);
      }
      return;
    }
    if (stmtDeleteCampaign) {
      stmtDeleteCampaign.run(userUid);
    }
  };

  const readUserEngagement = async (uid: string, idToken?: string): Promise<EngagementStats> => {
    if (useFirestoreForUser(idToken)) {
      const doc = await fsClient!.getDoc(`users/${uid}/engagement/summary`, idToken!);
      if (!doc.exists || !doc.data) return createEmptyEngagement();
      return {
        ...createEmptyEngagement(),
        sent: Number(doc.data.sent || 0),
        opens: Number(doc.data.opens || 0),
        clicks: Number(doc.data.clicks || 0),
      };
    }
    if (!stmtGetEngagement) return createEmptyEngagement();
    const row = stmtGetEngagement.get(uid) as { stats_json?: string } | undefined;
    if (!row?.stats_json) return createEmptyEngagement();
    try {
      const parsed = JSON.parse(row.stats_json);
      return { ...createEmptyEngagement(), ...parsed };
    } catch {
      return createEmptyEngagement();
    }
  };

  const resetUserEngagement = async (uid: string, idToken?: string): Promise<void> => {
    if (useFirestoreForUser(idToken)) {
      const relPath = `users/${uid}/engagement/summary`;
      const existing = await fsClient!.getDoc(relPath, idToken!);
      const write = existing.exists
        ? fsClient!.buildPatchWrite(relPath, { sent: 0, opens: 0, clicks: 0 }, { updateTime: existing.updateTime })
        : fsClient!.buildUpsertWrite(
            relPath,
            { userId: uid, sent: 0, opens: 0, clicks: 0 },
            { isCreate: true, currentDocument: { exists: false } }
          );
      await fsClient!.commitWrites([write], idToken!);
      return;
    }
    if (db && stmtUpsertEngagement) {
      runInTransaction(() => {
        stmtUpsertEngagement.run(uid, JSON.stringify(createEmptyEngagement()), Date.now());
      });
    }
  };

  const registerTrackingMessage = (
    uid: string,
    trackingId: string,
    subject: string,
    email: string,
    links: { linkId: string; destUrl: string }[]
  ) => {
    if (!db || !stmtUpsertEngagement || !stmtInsertTrackingOwner || !stmtInsertTrackingLink) return;
    const now = Date.now();
    runInTransaction(() => {
      const row = stmtGetEngagement?.get(uid) as { stats_json?: string } | undefined;
      const stats = row?.stats_json ? { ...createEmptyEngagement(), ...JSON.parse(row.stats_json) } : createEmptyEngagement();
      stats.emails[trackingId] = { opens: 0, clicks: 0, subject, email };
      stmtUpsertEngagement.run(uid, JSON.stringify(stats), now);
      stmtInsertTrackingOwner.run(trackingId, uid, now);
      for (const l of links) {
        stmtInsertTrackingLink.run(trackingId, l.linkId, l.destUrl);
      }
    });
  };

  const deleteTrackingMessage = (uid: string, trackingId: string) => {
    if (!db || !stmtUpsertEngagement || !stmtDeleteTrackingOwner || !stmtDeleteTrackingLinks) return;
    runInTransaction(() => {
      const row = stmtGetEngagement?.get(uid) as { stats_json?: string } | undefined;
      const stats = row?.stats_json ? { ...createEmptyEngagement(), ...JSON.parse(row.stats_json) } : createEmptyEngagement();
      delete stats.emails[trackingId];
      stmtUpsertEngagement.run(uid, JSON.stringify(stats), Date.now());
      stmtDeleteTrackingOwner.run(trackingId);
      stmtDeleteTrackingLinks.run(trackingId);
    });
  };

  const incrementUserSent = async (uid: string, idToken?: string): Promise<void> => {
    if (useFirestoreForUser(idToken)) {
      const relPath = `users/${uid}/engagement/summary`;
      const existing = await fsClient!.getDoc(relPath, idToken!);
      const curSent = Number(existing.data?.sent || 0);
      const curOpens = Number(existing.data?.opens || 0);
      const curClicks = Number(existing.data?.clicks || 0);
      const write = existing.exists
        ? fsClient!.buildPatchWrite(relPath, { sent: curSent + 1 }, { updateTime: existing.updateTime })
        : fsClient!.buildUpsertWrite(
            relPath,
            { userId: uid, sent: 1, opens: curOpens, clicks: curClicks },
            { isCreate: true, currentDocument: { exists: false } }
          );
      await fsClient!.commitWrites([write], idToken!);
      return;
    }
    if (db && stmtUpsertEngagement && stmtGetEngagement) {
      runInTransaction(() => {
        const row = stmtGetEngagement.get(uid) as { stats_json?: string } | undefined;
        const stats = row?.stats_json ? { ...createEmptyEngagement(), ...JSON.parse(row.stats_json) } : createEmptyEngagement();
        stats.sent += 1;
        stmtUpsertEngagement.run(uid, JSON.stringify(stats), Date.now());
      });
    }
  };

  const recordOpenEvent = (trackingId: string) => {
    if (!db || !stmtGetTrackingOwner || !stmtGetEngagement || !stmtUpsertEngagement) return;
    runInTransaction(() => {
      const ownerRow = stmtGetTrackingOwner.get(trackingId) as { user_uid?: string } | undefined;
      if (!ownerRow?.user_uid) return;
      const row = stmtGetEngagement.get(ownerRow.user_uid) as { stats_json?: string } | undefined;
      const stats = row?.stats_json ? { ...createEmptyEngagement(), ...JSON.parse(row.stats_json) } : createEmptyEngagement();
      if (!stats.emails[trackingId]) return;
      stats.emails[trackingId].opens += 1;
      stats.opens += 1;
      stats.openEvents.push({ timestamp: Date.now(), email: stats.emails[trackingId].email });
      stmtUpsertEngagement.run(ownerRow.user_uid, JSON.stringify(stats), Date.now());
    });
  };

  const recordClickEventLocal = (trackingId: string) => {
    if (!db || !stmtGetTrackingOwner || !stmtGetEngagement || !stmtUpsertEngagement) return;
    runInTransaction(() => {
      const ownerRow = stmtGetTrackingOwner.get(trackingId) as { user_uid?: string } | undefined;
      if (!ownerRow?.user_uid) return;
      const row = stmtGetEngagement.get(ownerRow.user_uid) as { stats_json?: string } | undefined;
      const stats = row?.stats_json ? { ...createEmptyEngagement(), ...JSON.parse(row.stats_json) } : createEmptyEngagement();
      if (stats.emails[trackingId]) {
        stats.emails[trackingId].clicks += 1;
        stats.clicks += 1;
        stats.clickEvents.push({ timestamp: Date.now(), email: stats.emails[trackingId].email });
        stmtUpsertEngagement.run(ownerRow.user_uid, JSON.stringify(stats), Date.now());
      }
    });
  };

  const resolveTrackedClickAndRecord = (trackingId: string, linkId: string): string | null => {
    if (!db || !stmtGetTrackingLink) return null;
    return runInTransaction(() => {
      const linkRow = stmtGetTrackingLink.get(trackingId, linkId) as { dest_url?: string } | undefined;
      const destUrl = linkRow?.dest_url;
      if (!destUrl || !/^https?:\/\//i.test(destUrl)) {
        return null;
      }
      recordClickEventLocal(trackingId);
      return destUrl;
    });
  };

  const extractUidFromLockKey = (key: string): string => {
    const parts = key.split(":");
    return parts.length >= 2 ? parts[1] : "";
  };

  const acquireIdempotencyLock = async (
    key: string,
    sentTtlMs?: number,
    uid?: string,
    idToken?: string
  ): Promise<{
    state: "acquired" | "in_flight" | "already_sent" | "ambiguous_in_doubt";
    messageId?: string;
    threadId?: string;
    error?: string;
  }> => {
    const now = Date.now();
    const STALE_IN_FLIGHT_MS = 5 * 60_000;
    const ownerUid = uid || extractUidFromLockKey(key);

    if (useFirestoreForUser(idToken) && ownerUid) {
      const lockDocId = safeFirestoreDocId(key);
      const relPath = `users/${ownerUid}/idempotencyLocks/${lockDocId}`;
      const existing = await fsClient!.getDoc(relPath, idToken!);

      if (existing.exists && existing.data) {
        const st = String(existing.data.status || "");
        const createdAtMs = Number(existing.data.createdAtMs || 0);
        if (st === "sent") {
          if (sentTtlMs && now - createdAtMs > sentTtlMs) {
            await fsClient!.commitWrites(
              [fsClient!.buildDeleteWrite(relPath, { updateTime: existing.updateTime })],
              idToken!
            );
          } else {
            return {
              state: "already_sent",
              messageId: existing.data.messageId ? String(existing.data.messageId) : undefined,
              threadId: existing.data.threadId ? String(existing.data.threadId) : undefined,
            };
          }
        } else if (st === "ambiguous_in_doubt") {
          return {
            state: "ambiguous_in_doubt",
            error:
              String(existing.data.error || "") ||
              "Previous delivery attempt ended with an uncertain network or provider response; automatic retry blocked to prevent duplicate email.",
          };
        } else if (st === "in_flight") {
          if (now - createdAtMs > STALE_IN_FLIGHT_MS) {
            await fsClient!.commitWrites(
              [fsClient!.buildDeleteWrite(relPath, { updateTime: existing.updateTime })],
              idToken!
            );
          } else {
            return { state: "in_flight" };
          }
        }
      }

      const createWrite = fsClient!.buildUpsertWrite(
        relPath,
        {
          userId: ownerUid,
          lockKey: key.slice(0, 200),
          status: "in_flight",
          createdAtMs: now,
        },
        { isCreate: true, currentDocument: { exists: false } }
      );
      const res = await fsClient!.commitWrites([createWrite], idToken!);
      if (!res.ok) {
        return { state: "in_flight" };
      }
      return { state: "acquired" };
    }

    if (db && stmtGetIdem && stmtInsertIdem && stmtDeleteIdem) {
      return runInTransaction(() => {
        const existing = stmtGetIdem.get(key) as
          | { status: string; message_id?: string | null; thread_id?: string | null; error?: string | null; created_at: number }
          | undefined;

        if (existing) {
          if (existing.status === "sent") {
            if (sentTtlMs && now - existing.created_at > sentTtlMs) {
              stmtDeleteIdem.run(key);
            } else {
              return {
                state: "already_sent",
                messageId: existing.message_id || undefined,
                threadId: existing.thread_id || undefined,
              };
            }
          } else if (existing.status === "ambiguous_in_doubt") {
            return {
              state: "ambiguous_in_doubt",
              error:
                existing.error ||
                "Previous delivery attempt ended with an uncertain network or provider response; automatic retry blocked to prevent duplicate email.",
            };
          } else if (existing.status === "in_flight") {
            if (now - existing.created_at > STALE_IN_FLIGHT_MS) {
              stmtDeleteIdem.run(key);
            } else {
              return { state: "in_flight" };
            }
          }
        }

        stmtInsertIdem.run(key, now, now);
        return { state: "acquired" };
      });
    }

    return { state: "in_flight" };
  };

  const completeIdempotencyLock = async (
    key: string,
    messageId?: string,
    threadId?: string,
    uid?: string,
    idToken?: string
  ): Promise<void> => {
    const ownerUid = uid || extractUidFromLockKey(key);
    if (useFirestoreForUser(idToken) && ownerUid) {
      const relPath = `users/${ownerUid}/idempotencyLocks/${safeFirestoreDocId(key)}`;
      const patch: Record<string, unknown> = { status: "sent" };
      if (messageId) patch.messageId = String(messageId).slice(0, 128);
      if (threadId) patch.threadId = String(threadId).slice(0, 128);
      await fsClient!.commitWrites([fsClient!.buildPatchWrite(relPath, patch, { exists: true })], idToken!);
      return;
    }
    if (stmtCompleteIdem) {
      stmtCompleteIdem.run(messageId || null, threadId || null, Date.now(), key);
    }
  };

  const markIdempotencyLockAmbiguous = async (
    key: string,
    reason: string,
    uid?: string,
    idToken?: string
  ): Promise<void> => {
    const ownerUid = uid || extractUidFromLockKey(key);
    const cleanReason = reason.slice(0, 500);
    if (useFirestoreForUser(idToken) && ownerUid) {
      const relPath = `users/${ownerUid}/idempotencyLocks/${safeFirestoreDocId(key)}`;
      await fsClient!.commitWrites(
        [fsClient!.buildPatchWrite(relPath, { status: "ambiguous_in_doubt", error: cleanReason }, { exists: true })],
        idToken!
      );
      return;
    }
    if (stmtMarkAmbiguousIdem) {
      stmtMarkAmbiguousIdem.run(cleanReason, Date.now(), key);
    }
  };

  const releaseIdempotencyLockOnFailure = async (
    key: string,
    uid?: string,
    idToken?: string
  ): Promise<void> => {
    const ownerUid = uid || extractUidFromLockKey(key);
    if (useFirestoreForUser(idToken) && ownerUid) {
      const relPath = `users/${ownerUid}/idempotencyLocks/${safeFirestoreDocId(key)}`;
      await fsClient!.commitWrites([fsClient!.buildDeleteWrite(relPath)], idToken!);
      return;
    }
    if (stmtReleaseIdem) {
      stmtReleaseIdem.run(key);
    }
  };

  const checkAndConsumeQuota = async (
    uid: string,
    category: QuotaCategory,
    units: number,
    idToken?: string
  ): Promise<{ allowed: boolean; error?: string; status?: number }> => {
    const limits = QUOTA_LIMITS[category];
    if (units > limits.maxBatch) {
      return {
        allowed: false,
        status: 400,
        error: `Batch limit exceeded: max ${limits.maxBatch} ${limits.label} per request.`,
      };
    }

    if (useFirestoreForUser(idToken)) {
      const relPath = `users/${uid}/quotas/${category}`;
      for (let attempt = 0; attempt < 3; attempt++) {
        const now = Date.now();
        const today = new Date(now).toISOString().slice(0, 10);
        const existing = await fsClient!.getDoc(relPath, idToken!);
        const data = existing.data;

        let dailyCount =
          existing.exists && data?.windowDate === today ? Number(data.dailyCount || 0) : 0;
        let minuteTimestamps: number[] = Array.isArray(data?.minuteTimestamps)
          ? (data.minuteTimestamps as number[]).filter(
              (ts) => typeof ts === "number" && now - ts < 60_000
            )
          : [];

        if (minuteTimestamps.length + units > limits.perMinute) {
          return {
            allowed: false,
            status: 429,
            error: `Rate limit exceeded: max ${limits.perMinute} ${limits.label} per minute. Wait briefly and try again.`,
          };
        }

        if (dailyCount + units > limits.perDay) {
          return {
            allowed: false,
            status: 429,
            error: `Daily quota reached: max ${limits.perDay} ${limits.label} per day.`,
          };
        }

        for (let k = 0; k < units; k++) {
          minuteTimestamps.push(now);
        }
        dailyCount += units;

        const write = existing.exists
          ? fsClient!.buildPatchWrite(
              relPath,
              { windowDate: today, dailyCount, minuteTimestamps },
              { updateTime: existing.updateTime }
            )
          : fsClient!.buildUpsertWrite(
              relPath,
              {
                userId: uid,
                category,
                windowDate: today,
                dailyCount,
                minuteTimestamps,
              },
              { isCreate: true, currentDocument: { exists: false } }
            );

        const res = await fsClient!.commitWrites([write], idToken!);
        if (res.ok) return { allowed: true };
        if (res.status !== 409 && res.status !== 400) {
          throw new Error(`Firestore quota commit failed (${res.status}): ${res.error || ""}`);
        }
      }
      return {
        allowed: false,
        status: 409,
        error: "Concurrent quota conflict; please retry.",
      };
    }

    if (db && stmtGetQuota && stmtUpsertQuota) {
      const now = Date.now();
      const today = new Date(now).toISOString().slice(0, 10);

      return runInTransaction(() => {
        const row = stmtGetQuota.get(uid, category) as
          | { window_date: string; daily_count: number; minute_timestamps_json: string }
          | undefined;

        let dailyCount = row && row.window_date === today ? Number(row.daily_count || 0) : 0;
        let minuteTimestamps: number[] = [];
        if (row?.minute_timestamps_json) {
          try {
            minuteTimestamps = (JSON.parse(row.minute_timestamps_json) as number[]).filter(
              (ts) => typeof ts === "number" && now - ts < 60_000
            );
          } catch {
            minuteTimestamps = [];
          }
        }

        if (minuteTimestamps.length + units > limits.perMinute) {
          return {
            allowed: false,
            status: 429,
            error: `Rate limit exceeded: max ${limits.perMinute} ${limits.label} per minute. Wait briefly and try again.`,
          };
        }

        if (dailyCount + units > limits.perDay) {
          return {
            allowed: false,
            status: 429,
            error: `Daily quota reached: max ${limits.perDay} ${limits.label} per day.`,
          };
        }

        for (let k = 0; k < units; k++) {
          minuteTimestamps.push(now);
        }
        dailyCount += units;

        stmtUpsertQuota.run(uid, category, today, dailyCount, JSON.stringify(minuteTimestamps));
        return { allowed: true };
      });
    }

    return {
      allowed: false,
      status: 401,
      error: "Authenticated Firebase session required to verify quota.",
    };
  };

  // In-memory token verification cache (short 5-minute TTL)
  const verifiedTokenCache = new Map<
    string,
    { user: AuthUser; firebaseIdToken?: string; expiresAt: number }
  >();

  const verifyFirebaseIdTokenRemote = async (jwt: string): Promise<AuthUser | null> => {
    if (!FIREBASE_APP_CONFIG.apiKey || jwt.split(".").length !== 3) return null;
    const fbRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
        FIREBASE_APP_CONFIG.apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: jwt }),
      }
    );
    if (!fbRes.ok) return null;
    const fbData: any = await fbRes.json();
    const u = fbData?.users?.[0];
    if (!u?.localId) return null;
    return {
      uid: String(u.localId),
      email: String(u.email || u.localId).toLowerCase(),
    };
  };

  const requireAppAuth = async (
    req: AuthedRequest,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const fbHeaderRaw = req.headers["x-firebase-id-token"];
    const fbHeaderToken = typeof fbHeaderRaw === "string" ? fbHeaderRaw.trim() : "";

    if (!bearerToken && !fbHeaderToken) {
      return res.status(401).json({
        requiresAuth: true,
        error: "Sign in with Google to authorize campaign and suppression actions.",
      });
    }

    const cacheKey = `${fbHeaderToken}|${bearerToken}`;
    const cached = verifiedTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      req.authUser = cached.user;
      req.firebaseIdToken = cached.firebaseIdToken;
      return next();
    }

    try {
      let verifiedUser: AuthUser | null = null;
      let resolvedFirebaseIdToken: string | undefined = undefined;

      if (options.authVerifier) {
        const candidate = fbHeaderToken || bearerToken;
        verifiedUser = candidate ? await options.authVerifier(candidate) : null;
        if (verifiedUser && (fbHeaderToken || bearerToken.startsWith("fb-"))) {
          resolvedFirebaseIdToken = fbHeaderToken || bearerToken;
        }
      } else {
        if (fbHeaderToken) {
          verifiedUser = await verifyFirebaseIdTokenRemote(fbHeaderToken);
          if (verifiedUser) {
            resolvedFirebaseIdToken = fbHeaderToken;
          }
        } else if (bearerToken) {
          if (FIREBASE_APP_CONFIG.apiKey && bearerToken.split(".").length === 3) {
            verifiedUser = await verifyFirebaseIdTokenRemote(bearerToken);
            if (verifiedUser) {
              resolvedFirebaseIdToken = bearerToken;
            }
          }
          if (!verifiedUser) {
            const gRes = await fetch(
              `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(
                bearerToken
              )}`
            );
            if (gRes.ok) {
              const gData: any = await gRes.json();
              const expSec = Number(gData?.expires_in || 0);
              if (gData?.sub && expSec > 0) {
                verifiedUser = {
                  uid: String(gData.sub),
                  email: String(gData.email || gData.sub).toLowerCase(),
                };
              }
            }
          }
        }
      }

      if (!verifiedUser) {
        return res.status(401).json({
          requiresAuth: true,
          error: "Invalid or expired session token. Please sign in with Google again.",
        });
      }

      if (verifiedTokenCache.size > 200) {
        const now = Date.now();
        for (const [k, v] of verifiedTokenCache.entries()) {
          if (v.expiresAt <= now) verifiedTokenCache.delete(k);
        }
      }

      verifiedTokenCache.set(cacheKey, {
        user: verifiedUser,
        firebaseIdToken: resolvedFirebaseIdToken,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
      req.authUser = verifiedUser;
      req.firebaseIdToken = resolvedFirebaseIdToken;
      return next();
    } catch (err) {
      console.error("Auth verification error:", err);
      return res.status(401).json({
        requiresAuth: true,
        error: "Unable to verify session token. Please sign in again.",
      });
    }
  };

  const resolveWorkspaceAndRole = async (
    req: AuthedRequest
  ): Promise<{ ok: boolean; status?: number; error?: string }> => {
    if (!req.authUser) {
      return { ok: false, status: 401, error: "Authentication required." };
    }
    const rawHeader = req.headers["x-workspace-id"];
    const requestedWsId = typeof rawHeader === "string" ? rawHeader.trim() : "";
    const ctx = await featureStore.resolveWorkspaceContext(
      req.authUser.uid,
      req.authUser.email,
      requestedWsId || undefined,
      req.firebaseIdToken
    );
    if (!ctx) {
      return {
        ok: false,
        status: 403,
        error: "Access denied: you are not an active member of the requested workspace.",
      };
    }
    req.workspaceId = ctx.workspace.workspaceId;
    req.workspaceRole = ctx.role;
    return { ok: true };
  };

  const requireWorkspaceRole = (allowedRoles: WorkspaceRole[]) => {
    return async (
      req: AuthedRequest,
      res: express.Response,
      next: express.NextFunction
    ) => {
      try {
        const resolved = await resolveWorkspaceAndRole(req);
        if (!resolved.ok) {
          return res.status(resolved.status || 403).json({ error: resolved.error });
        }
        if (!req.workspaceRole || !allowedRoles.includes(req.workspaceRole)) {
          return res.status(403).json({
            error: `Permission denied: role '${req.workspaceRole}' cannot perform this action. Required: ${allowedRoles.join(
              " or "
            )}.`,
            requiredRoles: allowedRoles,
            currentRole: req.workspaceRole,
          });
        }
        return next();
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to verify workspace role." });
      }
    };
  };

  const personalizeEmailTemplate = (
    str: string,
    contact: Record<string, unknown>,
    globalVariables: Array<{ key?: string; value?: unknown }> = []
  ): string => {
    if (!str) return "";
    const varMap: Record<string, string> = {};
    if (contact && typeof contact === "object") {
      for (const [k, v] of Object.entries(contact)) {
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          varMap[k.toLowerCase()] = String(v);
        }
      }
    }
    if (Array.isArray(globalVariables)) {
      for (const gVar of globalVariables) {
        if (gVar?.key && gVar?.value !== undefined && String(gVar.value).trim() !== "") {
          varMap[gVar.key.toLowerCase()] = String(gVar.value);
        }
      }
    }
    return str.replace(
      /{{\s*([a-zA-Z0-9_.-]+)(?:\s*\|\s*(?:"([^"]*)"|'([^']*)'|([a-zA-Z0-9_.-]+)))?\s*}}/g,
      (_match, key, f1, f2, f3) => {
        const normKey = key.toLowerCase();
        const fallback = f1 ?? f2 ?? f3 ?? "";
        if (varMap[normKey] !== undefined) {
          return varMap[normKey];
        }
        return fallback !== "" ? fallback : "";
      }
    );
  };

  const createSmtpTransporter = () => {
    if (options.smtpTransportFactory) {
      return options.smtpTransportFactory();
    }
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return null;
    }
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || "587"),
      secure: process.env.SMTP_PORT === "465",
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  };

  const executeScheduledJob = async (
    job: ScheduledJobRecord,
    idToken?: string
  ): Promise<ScheduledJobRecord> => {
    if (!featureStore.claimJobForExecution(job.jobId, job.userId)) {
      return job;
    }

    const runningJob: ScheduledJobRecord = { ...job, status: "running" };
    featureStore.setLiveScheduledJob(runningJob);

    const transporter = createSmtpTransporter();
    if (!transporter) {
      const failedJob: ScheduledJobRecord = {
        ...runningJob,
        status: "failed",
        lastError: "SMTP credentials are not configured on the server (SMTP_HOST, SMTP_USER, SMTP_PASS).",
        completedAtMs: Date.now(),
      };
      await featureStore.updateJobState(failedJob, idToken);
      return failedJob;
    }

    const suppressedSnapshotSet = new Set(
      (job.suppressedSnapshot || []).map((e) => String(e).trim().toLowerCase())
    );
    const baseOrigin = resolveCanonicalOrigin(
      options.configuredAppUrl ?? process.env.APP_URL,
      "https",
      undefined,
      effectiveNodeEnv
    );
    const fromAddr = process.env.SMTP_USER || "outreach@localhost";

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let lastError: string | undefined;
    const results: ScheduledJobRecord["results"] = [];

    for (const recipient of job.recipients) {
      const cleanEmail = String(recipient.email || "").trim().replace(/[\r\n]/g, "").toLowerCase();
      if (!cleanEmail) continue;

      const suppressed =
        suppressedSnapshotSet.has(cleanEmail) ||
        (await isSuppressedEmail(job.userId, cleanEmail, idToken));
      if (suppressed) {
        skippedCount++;
        results.push({
          email: cleanEmail,
          status: "skipped",
          errorType: "suppressed",
          error: "Suppressed on server",
        });
        continue;
      }

      const idemKey = `smtp_job:${job.userId}:${job.jobId}:${cleanEmail}`;
      const lock = await acquireIdempotencyLock(idemKey, undefined, job.userId, idToken);
      if (lock.state !== "acquired") {
        skippedCount++;
        results.push({
          email: cleanEmail,
          status: "skipped",
          errorType: "suppressed",
          error: "Already dispatched (idempotency guard).",
        });
        continue;
      }

      const contactContext = { subject: job.subject, ...recipient };
      const subj = personalizeEmailTemplate(job.subject, contactContext).replace(/[\r\n]+/g, " ");
      let bodyText = personalizeEmailTemplate(job.body, contactContext);
      const unsubToken = signUnsubscribeToken(cleanEmail, unsubscribeSecret, job.userId);
      const unsubUrl = `${baseOrigin}/api/unsubscribe?email=${encodeURIComponent(
        cleanEmail
      )}&token=${encodeURIComponent(unsubToken)}&uid=${encodeURIComponent(job.userId)}`;
      bodyText += `\n\n--\nTo unsubscribe from future outreach emails: ${unsubUrl}`;

      try {
        await transporter.sendMail({
          from: fromAddr,
          to: cleanEmail,
          subject: subj,
          text: bodyText,
          headers: buildUnsubscribeHeaders(unsubUrl),
        });
        sentCount++;
        await completeIdempotencyLock(idemKey, undefined, undefined, job.userId, idToken);
        if (db || idToken) {
          await incrementUserSent(job.userId, idToken);
        }
        results.push({ email: cleanEmail, status: "success" });
      } catch (err: any) {
        failedCount++;
        const msg = err?.message || "SMTP delivery failed";
        lastError = msg;
        const classified = classifySmtpError(err);
        if (isAmbiguousSmtpDeliveryError(err)) {
          await markIdempotencyLockAmbiguous(idemKey, msg, job.userId, idToken);
        } else {
          await releaseIdempotencyLockOnFailure(idemKey, job.userId, idToken);
        }
        if (classified.errorType === "hard_bounce" && (db || idToken)) {
          await addServerSuppression(job.userId, cleanEmail, "bounced", "SMTP Scheduled Hard Bounce", idToken);
        }
        results.push({
          email: cleanEmail,
          status: "error",
          error: msg,
          errorType: classified.errorType,
        });
      }
    }

    const finishedJob: ScheduledJobRecord = {
      ...runningJob,
      status: sentCount === 0 && failedCount > 0 ? "failed" : "completed",
      sentCount,
      failedCount,
      skippedCount,
      lastError,
      completedAtMs: Date.now(),
      results,
    };
    await featureStore.updateJobState(finishedJob, idToken);
    return finishedJob;
  };

  const processDueScheduledJobs = async (
    filterUid?: string,
    idToken?: string
  ): Promise<ScheduledJobRecord[]> => {
    const now = Date.now();
    const candidates = new Map<string, ScheduledJobRecord>();
    for (const j of featureStore.getLiveScheduledJobs()) {
      if (j.status === "scheduled" && j.scheduledAtMs <= now) {
        if (!filterUid || j.userId === filterUid) {
          candidates.set(j.jobId, j);
        }
      }
    }
    for (const j of featureStore.listDueSqliteJobs(now)) {
      if (!filterUid || j.userId === filterUid) {
        candidates.set(j.jobId, j);
      }
    }
    const executed: ScheduledJobRecord[] = [];
    for (const job of candidates.values()) {
      const outcome = await executeScheduledJob(
        job,
        filterUid && job.userId === filterUid ? idToken : undefined
      );
      executed.push(outcome);
    }
    return executed;
  };

  const schedulerTimer = !isTestRunner
    ? setInterval(() => {
        void processDueScheduledJobs().catch((err) =>
          console.error("Background follow-up scheduler tick error:", err)
        );
      }, 15_000)
    : null;
  schedulerTimer?.unref?.();

  app.get("/api/engagement", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(await readUserEngagement(req.authUser!.uid, req.firebaseIdToken));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load engagement stats." });
    }
  });

  // Server-side Suppression Management (Authenticated, Per-User Quota Enforced, Strictly Scoped per User)
  app.get("/api/suppression", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const userUid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      const quota = await checkAndConsumeQuota(userUid, "suppression", 1, idToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      res.json({
        entries: await listSuppressions(userUid, idToken),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load suppression list." });
    }
  });

  app.post(
    "/api/suppression",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
    try {
      const userUid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      const { entries, email, reason = "manual_blacklist", source = "Client Sync" } = req.body || {};
      const requestedUnits = Array.isArray(entries) ? Math.max(1, entries.length) : 1;
      const quota = await checkAndConsumeQuota(userUid, "suppression", requestedUnits, idToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }

      if (Array.isArray(entries)) {
        await addServerSuppressionsBatch(userUid, entries, idToken);
      } else if (email && typeof email === "string") {
        const validReason: SuppressedEntry["reason"] =
          reason === "bounced" || reason === "unsubscribed" ? reason : "manual_blacklist";
        await addServerSuppression(userUid, email, validReason, String(source), idToken);
      } else {
        return res.status(400).json({ error: "Provide an email or entries array." });
      }

      return res.json({
        success: true,
        entries: await listSuppressions(userUid, idToken),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to update suppression list." });
    }
  });

  app.delete(
    "/api/suppression",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
    try {
      const userUid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      const quota = await checkAndConsumeQuota(userUid, "suppression", 1, idToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const { email, reason, confirmedReConsent, reConsentNote } = req.body || {};

      if (reason && !email && req.workspaceRole !== "Workspace Admin") {
        return res.status(403).json({
          error: "Permission denied: only Workspace Admins may bulk-clear suppression lists.",
        });
      }

      if (reason === "unsubscribed" && !email) {
        return res.status(403).json({
          error:
            "Bulk clearing unsubscribed opt-out records is prohibited. Reinstate individual contacts only with documented re-consent.",
        });
      }

      let auditEntry: SuppressionAuditEntry | null = null;
      if (email && typeof email === "string") {
        const cleanEmail = email.trim().toLowerCase();
        const existing = await getSuppressionEntry(userUid, cleanEmail, idToken);
        if (existing?.reason === "unsubscribed") {
          const cleanNote = typeof reConsentNote === "string" ? reConsentNote.trim() : "";
          if (confirmedReConsent !== true || cleanNote.length < 8) {
            return res.status(400).json({
              requiresReConsent: true,
              error:
                "Reinstating an unsubscribed contact requires confirmed re-consent and an audit note of at least 8 characters.",
            });
          }
          auditEntry = await recordSuppressionAudit(
            userUid,
            {
              email: cleanEmail,
              previousReason: "unsubscribed",
              reConsentNote: cleanNote,
              confirmedBy: req.authUser?.email || userUid,
              reinstatedAt: Date.now(),
            },
            idToken
          );
        }
        await deleteServerSuppression(userUid, { email: cleanEmail }, idToken);
      } else if (reason === "bounced" || reason === "manual_blacklist") {
        await deleteServerSuppression(userUid, { reason }, idToken);
      } else {
        return res.status(400).json({ error: "Provide an email or valid bulk clear reason (bounced/manual_blacklist)." });
      }

      return res.json({
        success: true,
        entries: await listSuppressions(userUid, idToken),
        ...(auditEntry ? { auditEntry } : {}),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to delete suppression entry." });
    }
  });

  app.get("/api/suppression/audit", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const userUid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      const quota = await checkAndConsumeQuota(userUid, "suppression", 1, idToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      res.json({
        entries: await listSuppressionAudit(userUid, idToken),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load suppression reinstatement audit log." });
    }
  });

  // Public Signed Two-Step / RFC 8058 One-Click Unsubscribe Endpoint (GET never mutates state)
  app.get("/api/unsubscribe", async (req, res) => {
    const email = typeof req.query.email === "string" ? req.query.email.trim().toLowerCase() : "";
    const token = typeof req.query.token === "string" ? req.query.token.trim() : "";
    const ownerUid = typeof req.query.uid === "string" ? req.query.uid.trim() : "";

    res.setHeader("Cache-Control", "no-store");

    if (!email || !verifyUnsubscribeToken(email, token, unsubscribeSecret, ownerUid)) {
      return res
        .status(400)
        .type("html")
        .send(
          `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>Invalid Unsubscribe Link</h2><p>This unsubscribe link is incomplete or expired.</p></body></html>`
        );
    }

    const safeEmail = escapeHtml(email);
    const safeToken = escapeHtml(token);
    const safeUid = escapeHtml(ownerUid);
    const alreadySuppressed = await isSuppressedEmail(ownerUid || "__global_unsub__", email);

    if (alreadySuppressed) {
      return res
        .status(200)
        .type("html")
        .send(
          `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>Already Unsubscribed</h2><p><strong>${safeEmail}</strong> is already on our suppression list and will not receive further outreach emails.</p></body></html>`
        );
    }

    return res
      .status(200)
      .type("html")
      .send(
        `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;">
          <h2>Confirm Unsubscribe</h2>
          <p>Click the button below to stop future outreach emails to <strong>${safeEmail}</strong>.</p>
          <form method="POST" action="/api/unsubscribe" style="margin-top:20px;">
            <input type="hidden" name="email" value="${safeEmail}" />
            <input type="hidden" name="token" value="${safeToken}" />
            <input type="hidden" name="uid" value="${safeUid}" />
            <button type="submit" style="background:#dc2626;color:#fff;border:none;padding:12px 20px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;">
              Confirm Unsubscribe
            </button>
          </form>
        </body></html>`
      );
  });

  app.post("/api/unsubscribe", async (req, res) => {
    const rawEmail =
      typeof req.body?.email === "string"
        ? req.body.email
        : typeof req.query.email === "string"
        ? req.query.email
        : "";
    const rawToken =
      typeof req.body?.token === "string"
        ? req.body.token
        : typeof req.query.token === "string"
        ? req.query.token
        : "";
    const rawUid =
      typeof req.body?.uid === "string"
        ? req.body.uid
        : typeof req.query.uid === "string"
        ? req.query.uid
        : "";

    const email = rawEmail.trim().toLowerCase();
    const token = rawToken.trim();
    const ownerUid = rawUid.trim();

    if (!email || !verifyUnsubscribeToken(email, token, unsubscribeSecret, ownerUid)) {
      if (req.accepts("html") && !req.is("application/json") && req.body?.["List-Unsubscribe"] !== "One-Click") {
        return res
          .status(400)
          .type("html")
          .send(
            `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>Invalid Unsubscribe Request</h2><p>This unsubscribe token is incomplete or expired.</p></body></html>`
          );
      }
      return res.status(400).json({ error: "Invalid unsubscribe token." });
    }

    const isOneClickPost = req.body?.["List-Unsubscribe"] === "One-Click";
    try {
      await addServerSuppression(
        ownerUid || "__global_unsub__",
        email,
        "unsubscribed",
        isOneClickPost ? "RFC 8058 One-Click Unsubscribe" : "Confirmed Unsubscribe Form"
      );
    } catch (err: any) {
      const msg =
        err?.message ||
        "Unauthenticated public unsubscribe webhook persistence requires server-side Firestore IAM.";
      if (!isOneClickPost && !req.is("application/json") && req.accepts("html")) {
        return res
          .status(503)
          .type("html")
          .send(
            `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>Unsubscribe Service Unavailable</h2><p>${escapeHtml(
              msg
            )}</p></body></html>`
          );
      }
      return res.status(503).json({ error: msg });
    }

    if (!isOneClickPost && !req.is("application/json") && req.accepts("html")) {
      const safeEmail = escapeHtml(email);
      return res
        .status(200)
        .type("html")
        .send(
          `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>You are unsubscribed</h2><p><strong>${safeEmail}</strong> has been added to our server suppression list and will not receive further outreach emails.</p></body></html>`
        );
    }

    return res.status(200).json({ success: true, email });
  });

  // Authenticated Active Campaign Checkpoint Store
  app.get("/api/campaigns/active", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const state = await getCampaignCheckpoint(req.authUser!.uid, req.firebaseIdToken);
      res.json({
        hasActiveCampaign: Boolean(state),
        state,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load campaign checkpoint." });
    }
  });

  app.post(
    "/api/campaigns/active",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
    try {
      const state = await upsertCampaignCheckpoint(
        req.authUser!.uid,
        req.body || {},
        req.firebaseIdToken
      );
      res.json({ success: true, state });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to save campaign checkpoint." });
    }
  });

  app.delete(
    "/api/campaigns/active",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
    try {
      await deleteCampaignCheckpoint(req.authUser!.uid, req.firebaseIdToken);
      res.json({ success: true, message: "Campaign state checkpoint cleared." });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to clear campaign checkpoint." });
    }
  });

  // Truthful Syntax & DNS Verification Route (Authenticated + DNS Quota; MX + SPF + DMARC)
  app.post("/api/verify-mailbox", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const quota = await checkAndConsumeQuota(req.authUser!.uid, "dns", 1, req.firebaseIdToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const { email } = req.body;
      if (!email || typeof email !== "string") {
        return res.status(400).json({ error: "Email parameter required." });
      }

      const cleanEmail = email.trim().toLowerCase();
      const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
      if (!emailRegex.test(cleanEmail)) {
        return res.json({
          email: cleanEmail,
          deliverable: false,
          syntaxValid: false,
          domainValid: false,
          score: 0,
          status: "Syntax Error",
          smtpStatus: "Invalid Syntax",
          reason: "Email format violates RFC 5322 specification.",
          mxRecordsFound: false,
          spfFound: false,
          dmarcFound: false,
          isRoleAccount: false,
          isDisposable: false,
          isCatchAll: false,
          verificationScope: "dns_mx_spf_dmarc",
        });
      }

      const [username, domain] = cleanEmail.split("@");
      const rolePrefixes = ["admin", "info", "support", "sales", "billing", "contact", "help", "jobs", "team", "hello", "press"];
      const isRoleAccount = rolePrefixes.includes(username);

      const disposableDomains = [
        "mailinator.com",
        "tempmail.com",
        "10minutemail.com",
        "guerrillamail.com",
        "throwawaymail.com",
        "trashmail.com",
        "yopmail.com",
      ];
      const isDisposable = disposableDomains.includes(domain);

      const [dnsCheck, dnsAuth] = await Promise.all([
        checkDomainDns(domain),
        checkDomainSpfDmarc(domain),
      ]);

      if (!dnsCheck.domainReachable) {
        return res.json({
          email: cleanEmail,
          deliverable: false,
          syntaxValid: true,
          domainValid: false,
          score: 10,
          status: "Domain Unreachable",
          smtpStatus: "No MX or A Records",
          reason: `No MX or A DNS records found for domain @${domain}.`,
          mxRecordsFound: false,
          aRecordFallback: false,
          spfFound: dnsAuth.spfFound,
          dmarcFound: dnsAuth.dmarcFound,
          isRoleAccount,
          isDisposable,
          isCatchAll: false,
          verificationScope: "dns_domain_only",
          mailboxExistence: "unknown",
        });
      }

      let deliverable = !isDisposable && dnsCheck.mxFound;
      let score = dnsCheck.mxFound ? 88 : 55;
      let status = dnsCheck.mxFound
        ? "Domain MX Active (Mailbox Existence Unknown)"
        : "A-Record Fallback Only (No MX Records)";
      let smtpStatus = dnsCheck.mxFound
        ? dnsAuth.spfFound
          ? "MX + SPF Active · Mailbox Unknown"
          : "MX Active · Mailbox Unknown"
        : "No MX · A-Record Only";
      let reason = dnsCheck.mxFound
        ? "Syntax and domain MX records verified via DNS. Individual mailbox existence is unknown (not SMTP-probed)."
        : "Domain resolves via A record only with no MX records; mail delivery may fail and mailbox existence is unknown.";

      if (isDisposable) {
        score = 20;
        status = "Disposable Domain";
        smtpStatus = "Disposable Blocked";
        reason = "Temporary or disposable email domain detected.";
        deliverable = false;
      } else if (isRoleAccount) {
        score = Math.min(score, 65);
        status = dnsCheck.mxFound ? "Role / Shared Inbox (MX Active)" : status;
        smtpStatus = dnsCheck.mxFound ? "Role Inbox · Mailbox Unknown" : smtpStatus;
        reason = "Address uses a shared role prefix (info@, hello@, etc.); individual mailbox existence is unknown.";
      }

      return res.json({
        email: cleanEmail,
        deliverable,
        syntaxValid: true,
        domainValid: dnsCheck.domainReachable,
        score,
        status,
        smtpStatus,
        reason,
        mxRecordsFound: dnsCheck.mxFound,
        aRecordFallback: dnsCheck.aRecordFallback,
        spfFound: dnsAuth.spfFound,
        dmarcFound: dnsAuth.dmarcFound,
        isRoleAccount,
        isDisposable,
        isCatchAll: isRoleAccount,
        verificationScope: "dns_domain_only",
        mailboxExistence: "unknown",
        verifiedAt: Date.now(),
      });
    } catch (err: any) {
      console.error("Domain DNS check error:", err);
      res.status(500).json({ error: err.message || "Failed to check domain DNS." });
    }
  });

  // Company & Decision-Maker AI Pattern Enrichment (Authenticated + AI Quota; requires GEMINI_API_KEY)
  app.post("/api/enrich-company", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const quota = await checkAndConsumeQuota(req.authUser!.uid, "ai", 1, req.firebaseIdToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const { company } = req.body;
      if (!company || typeof company !== "string") {
        return res.status(400).json({ error: "Company name or domain required." });
      }

      const cleanInput = company.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      const domain = cleanInput.includes(".")
        ? cleanInput.toLowerCase()
        : `${cleanInput.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`;
      const companyName = cleanInput.split(".")[0].toUpperCase();

      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: "GEMINI_API_KEY is required for live company enrichment. No fallback sample contacts are returned.",
        });
      }

      const [ai, dnsCheck] = [getGenAI(), await checkDomainDns(domain)];
      const domainHasMx = dnsCheck.mxFound;
      const prompt = `Analyze the company "${companyName}" (domain: ${domain}) and propose up to 3 likely decision-maker role targets and standard corporate email patterns for @${domain}.
Be truthful: mark confidence honestly (30-80) since individual inbox existence is unverified until checked, and provide LinkedIn search URLs or profile handles without fabricating certainty.
Return JSON strictly with this schema:
{
  "companyName": "${companyName}",
  "domain": "${domain}",
  "industry": "Industry / Vertical",
  "employeeCount": "Estimated headcount band",
  "location": "City, Country/State",
  "prospects": [
    {
      "name": "Contact Name or Role Lead",
      "title": "Decision-Maker Title",
      "email": "pattern@${domain}",
      "linkedinUrl": "https://www.linkedin.com/search/results/people/?keywords=...",
      "confidence": 65,
      "companyName": "${companyName}",
      "domain": "${domain}",
      "techStack": ["Tool1", "Tool2"],
      "companySize": "Estimated headcount band"
    }
  ]
}
Output ONLY valid JSON.`;

      const aiRes = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });

      const responseText = (aiRes.text ?? "").trim();
      if (!responseText) {
        throw new Error("Empty response returned from Gemini API.");
      }

      const parsed = JSON.parse(responseText);
      const prospects = Array.isArray(parsed.prospects)
        ? parsed.prospects.map((p: any) => ({
            ...p,
            domainHasMx,
            isAiSuggestedPattern: true,
          }))
        : [];

      return res.json({
        ...parsed,
        domainHasMx,
        isAiSuggestedPattern: true,
        prospects,
      });
    } catch (err: any) {
      console.error("Enrichment error:", err);
      res.status(500).json({ error: err.message || "Failed to enrich company with AI." });
    }
  });

  // AI Email Body Writer from Prospect Website URL (Authenticated + AI Quota; strictly requires live Gemini)
  app.post("/api/ai-writer/from-website", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const quota = await checkAndConsumeQuota(req.authUser!.uid, "ai", 1, req.firebaseIdToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const { websiteUrl = '', prospectName = '', offerValueProp = '', tone = 'Personalized & Value-First' } = req.body || {};
      const cleanUrl = String(websiteUrl).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!cleanUrl || !cleanUrl.includes('.')) {
        return res.status(400).json({ error: "A valid prospect website URL or domain is required." });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: "GEMINI_API_KEY is required for live AI website copywriting. No template fallback is returned.",
        });
      }

      const companyName = cleanUrl.split('.')[0].toUpperCase();
      const ai = getGenAI();
      const prompt = `You are an elite B2B cold outreach copywriter. Write a hyper-personalized, 1-to-1 cold outreach email tailored specifically to a prospect at company website "${cleanUrl}" (${companyName}).
Prospect Name: ${prospectName || '(not provided — address cleanly without placeholder brackets)'}
Sender's Value Prop/Offer: ${offerValueProp || '(keep value prop grounded and concise)'}
Tone: ${tone}

Do not use placeholders like [brackets] or {{variables}}. Never invent case studies or fake metrics.

Return JSON strictly in this schema:
{
  "subject": "Compelling subject line max 6 words",
  "body": "Full personalized email body text (use line breaks)",
  "insights": {
    "companyName": "${companyName}",
    "summary": "Brief analysis of ${cleanUrl}'s positioning",
    "hookAngle": "Why this specific hook resonates with ${companyName}"
  }
}
Output ONLY valid JSON.`;

      const aiRes = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });

      const responseText = (aiRes.text ?? "").trim();
      if (!responseText) {
        throw new Error("Empty response returned from Gemini API.");
      }

      const parsed = JSON.parse(responseText);
      return res.json(parsed);
    } catch (err: any) {
      console.error("AI Website Writer error:", err);
      res.status(500).json({ error: err.message || "Failed to generate website copy with Gemini AI." });
    }
  });

  // Ivoragraphica Studio Bulk Email Personalizer Endpoint (Authenticated + AI Quota)
  app.post("/api/ai-writer/ivoragraphica-studio", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const quota = await checkAndConsumeQuota(req.authUser!.uid, "ai", 1, req.firebaseIdToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const {
        contactName = '',
        company = '',
        industry = 'General DTC',
        status = 'PENDING',
        founderBackground = '',
        keyFacts = '',
        visualGap = '',
        outreachAngle = '',
        timezone = 'EST',
        bestCallTime = '',
        tone = 'founder',
        voiceSettings = { warmth: 65, storytelling: 60, creativeFocus: 50 },
        avoidOpenings = [],
        mode = 'email',
        existingSubject = '',
        existingBody = '',
        failingRules = [],
      } = req.body;

      if (!company.trim()) {
        return res.status(400).json({ error: "Company name is required for AI personalization." });
      }

      const ai = getGenAI();
      const firstName = (contactName || '').trim().split(' ')[0] || '';
      if (!firstName) {
        return res.status(400).json({
          error: "Founder / Contact Name is required before AI drafting (no fake 'Founder' fallback).",
        });
      }

      const STUDIO_APPROVED_FACTS = {
        studioName: "Ivoragraphica Studio",
        bookingUrl: "ivoragraphica.lovable.app",
        crewModel: "lean 2-person production crews",
        turnaround: "5 business days",
        verticals: "indie DTC fashion, beauty/skincare, activewear, jewelry, home decor, and wellness",
      };

      const toneDescriptions: Record<string, string> = {
        founder: 'Founder-to-Founder: peer respect, observant, personal, craft-conscious.',
        editorial: 'Punchy Editorial: crisp art-director sensibility, lighting/composition fluency, zero fluff.',
        dtc: 'High-Energy DTC: sharp conversion awareness, scroll-stopping ad hooks, social-native framing without bro-marketing clichés.',
        craft: 'Tactile & Heritage: sensory material vocabulary, patience for provenance, quiet authority.',
      };

      const warmthCue =
        voiceSettings.warmth >= 75
          ? 'Warm, relational, empathetic founder cadence.'
          : voiceSettings.warmth <= 35
          ? 'Ultra-direct, concise, crisp editorial cadence.'
          : 'Balanced, confident, approachable studio voice.';

      const narrativeCue =
        voiceSettings.storytelling >= 70
          ? 'Lean into brand heritage, origin story, and sensory narrative.'
          : voiceSettings.storytelling <= 35
          ? 'Lead with conversion lift, PDP clarity, and ROAS-ready visual performance.'
          : 'Balance brand story with concrete commercial visual impact.';

      const assetCue =
        voiceSettings.creativeFocus >= 70
          ? 'Emphasize 6-second motion loops, stop-motion reels, and dynamic video hooks in the 3 directions.'
          : voiceSettings.creativeFocus <= 35
          ? 'Emphasize macro still photography, lighting sculpture, and tactile surface detail in the 3 directions.'
          : 'Blend macro stills, in-situ editorial framing, and short motion loops.';

      const avoidText =
        Array.isArray(avoidOpenings) && avoidOpenings.length > 0
          ? `\nDO NOT reuse or closely echo any of these recent opening hooks used in earlier emails:\n${avoidOpenings
              .slice(-8)
              .map((o: string, idx: number) => `- (${idx + 1}) ${o}`)
              .join('\n')}`
          : '';

      const systemInstruction = `You are an expert cold email copywriter for ${STUDIO_APPROVED_FACTS.studioName}, a visual storytelling and photography agency that works with ${STUDIO_APPROVED_FACTS.verticals}.

APPROVED STUDIO FACTS (ONLY use studio capabilities listed here — never invent other awards, past clients, revenue lift numbers, or unverified claims):
- Agency: ${STUDIO_APPROVED_FACTS.studioName}
- Studio link: ${STUDIO_APPROVED_FACTS.bookingUrl} (refer to it accurately as our studio link or booking page, NOT an external calendar tool if not specified)
- Process: ${STUDIO_APPROVED_FACTS.crewModel} with ~${STUDIO_APPROVED_FACTS.turnaround} turnaround

EVIDENCE INTEGRITY:
- ONLY reference brand/founder facts explicitly provided in the Prospect Dossier below. If a field says "(not provided)", DO NOT invent products, materials, awards, store pages, or milestones—keep observations grounded strictly in what WAS provided.
- NEVER fabricate fake empathy claims like "I've been following [Brand] closely" or pretend you inspected unprovided media.

Your job is to write hyper-personalized, zero-placeholder, NON-REPETITIVE cold emails to brand founders. Every email must read like a thoughtful human writing directly—NEVER like a fill-in-the-blank template. Vary sentence cadence, opening structure, transitions, and numbered concept titles naturally for every single brand.

CRITICAL RULES (VIOLATING ANY RULE REJECTS THE DRAFT):
1. ZERO PLACEHOLDERS: Never use [brackets], {braces}, or {{template_vars}}.
2. ZERO FAKE SOCIAL PROOF: Never invent case studies, client names, statistics, or past work. Lead with capability and approach—or offer to send a short portfolio.
3. ZERO GENERIC OPENERS: Never start with "I hope this email finds you well," "My name is," "I came across your website," "I've been following [Brand]," or "Just wanted to touch base."
4. ZERO FLUFF: No "synergy," "leverage," "scalable solutions," "game-changer," "revolutionary," "best-in-class," or "circle back."
5. ALWAYS USE FOUNDER NAME: Address the email to ${firstName} (${contactName}). Never "Hi there" or "Dear Team."
6. ALWAYS INCLUDE ivoragraphica.lovable.app: Include "${STUDIO_APPROVED_FACTS.bookingUrl}" in the CTA (plus a reply alternative) and signature.
7. ALWAYS IDENTIFY THE SUPPLIED VISUAL GAP: Name the specific visual disconnect grounded strictly in their supplied Visual Gap field—as a helpful creative insight, not an insult.
8. ALWAYS PROPOSE 2-3 CONCRETE DIRECTIONS: Numbered (1., 2., 3.) specific visual concepts tailored to their supplied dossier.
9. UNDER 500 WORDS (ideal target 180-300 words) and Subject Line strictly under 60 characters with zero emojis.
10. INCLUDE A 1-SENTENCE P.S.: End with one authentic "P.S." line referencing a specific supplied detail from Key Facts or Founder Background.

VERTICAL TONE GUIDE:
- Fashion: Bold, energetic, trend-aware. Reference drops, collections, styling, drape.
- Beauty/Skincare: Clean but warm. Reference ingredients, texture, formulation, skin finish.
- Activewear: Motivational, grounded. Reference performance, community, movement, real bodies.
- Jewelry: Precise, artistic, detail-oriented. Treat pieces as small sculptures.
- Home: Atmospheric, lifestyle-focused. Reference rooms, light, provenance.
- Wellness: Authentic, mission-driven. Avoid wellness clichés.

VOICE TUNING:
- Preset: ${toneDescriptions[tone] || toneDescriptions.founder}
- Warmth (${voiceSettings.warmth}/100): ${warmthCue}
- Storytelling vs Conversion (${voiceSettings.storytelling}/100): ${narrativeCue}
- Visual Asset Focus (${voiceSettings.creativeFocus}/100): ${assetCue}

STATUS CONTEXT: Status is ${status}.
- If FAILED (email bounced): Frame this cleanly for recovery/alternate inbox reach-out or note that an earlier note bounced, keeping it concise and natural.
- If SENT (no reply yet): Frame as a fresh creative follow-up angle offering a new visual idea rather than repeating the first pitch.
- If PENDING / STAGED: Write an original first-touch pitch.${avoidText}`;

      let userPrompt = '';
      if (mode === 'repair') {
        userPrompt = `Repair the existing draft for ${company} (${contactName}, ${industry}) ONLY to fix these failing QA rules: ${
          Array.isArray(failingRules) && failingRules.length > 0 ? failingRules.join(', ') : 'all 10 rules'
        }.
Preserve the user's supplied evidence and personal voice while guaranteeing 100% pass across all 10 Ivoragraphica Studio rules.

Prospect Dossier:
- Contact Name: ${contactName}
- Company: ${company}
- Industry: ${industry}
- Founder Background: ${founderBackground || '(not provided)'}
- Key Facts: ${keyFacts || '(not provided)'}
- Visual Gap: ${visualGap || '(not provided)'}
- Outreach Angle: ${outreachAngle || '(not provided)'}

Current Subject: ${existingSubject}
Current Body:
${existingBody}`;
      } else if (mode === 'dm') {
        userPrompt = `Write a natural, zero-fluff Instagram DM / WhatsApp recovery message (STRICTLY under 80 words) for ${contactName} at ${company} (${industry}), whose email bounced (${status}).
Reference their supplied founder background or key fact (${keyFacts || founderBackground || 'not provided — keep strictly to brand & visual gap'}), mention the specific visual gap (${visualGap || 'not provided'}), offer 1 quick visual idea, and mention ivoragraphica.lovable.app casually as a low-pressure next step. Also keep or refine the email fields if needed.`;
      } else {
        userPrompt = `Write an original, hyper-personalized cold email AND a short <80-word Instagram DM backup script grounded ONLY in these supplied dossier fields:
- Contact Name: ${contactName}
- Company: ${company}
- Industry: ${industry}
- Status: ${status}
- Founder Background: ${founderBackground || '(not provided)'}
- Key Facts: ${keyFacts || '(not provided)'}
- Visual Gap: ${visualGap || '(not provided)'}
- Outreach Angle: ${outreachAngle || '(not provided)'}
- Timezone / Window: ${timezone || bestCallTime || 'EST'}`;
      }

      const aiRes = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subject: {
                type: Type.STRING,
                description: "Specific subject line under 60 characters, zero emojis.",
              },
              body: {
                type: Type.STRING,
                description: "Complete email body including greeting, opening, gap, 1-3 numbered visual directions, lean crew process, CTA with ivoragraphica.lovable.app, warm sign-off, and P.S. line.",
              },
              ps: {
                type: Type.STRING,
                description: "The standalone 1-sentence P.S. line.",
              },
              dmScript: {
                type: Type.STRING,
                description: "Punchy <80-word Instagram DM / WhatsApp recovery script tailored to this brand.",
              },
              openingHook: {
                type: Type.STRING,
                description: "First sentence of the email body for tracking structural diversity.",
              },
              wordCount: {
                type: Type.INTEGER,
                description: "Word count of the email body.",
              },
              qaChecklist: {
                type: Type.OBJECT,
                properties: {
                  zeroPlaceholders: { type: Type.BOOLEAN },
                  zeroFakeSocialProof: { type: Type.BOOLEAN },
                  zeroGenericOpeners: { type: Type.BOOLEAN },
                  zeroFluff: { type: Type.BOOLEAN },
                  founderNameUsed: { type: Type.BOOLEAN },
                  bookingLinkIncluded: { type: Type.BOOLEAN },
                  visualGapSpecific: { type: Type.BOOLEAN },
                  concreteDirections: { type: Type.BOOLEAN },
                  verticalToneMatched: { type: Type.BOOLEAN },
                  under500WordsWithPs: { type: Type.BOOLEAN },
                },
                required: [
                  "zeroPlaceholders",
                  "zeroFakeSocialProof",
                  "zeroGenericOpeners",
                  "zeroFluff",
                  "founderNameUsed",
                  "bookingLinkIncluded",
                  "visualGapSpecific",
                  "concreteDirections",
                  "verticalToneMatched",
                  "under500WordsWithPs",
                ],
              },
            },
            required: ["subject", "body", "ps", "dmScript", "openingHook", "wordCount", "qaChecklist"],
          },
        },
      });

      const responseText = (aiRes.text ?? "").trim();
      if (!responseText) {
        throw new Error("Empty response returned from Gemini API.");
      }

      const parsed = JSON.parse(responseText);
      const computedWords = parsed.body ? String(parsed.body).trim().split(/\s+/).length : 0;
      return res.json({
        ...parsed,
        wordCount: computedWords,
      });
    } catch (err: any) {
      console.error("Ivoragraphica Writer error:", err);
      const message = err?.message || "Failed to generate personalized outreach copy.";
      return res.status(500).json({ error: message });
    }
  });

  // Honest Pre-Flight Copy Risk & Optional Sender Domain DNS Auth Analysis Route (Authenticated + DNS Quota)
  app.post("/api/seed-spam-test", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const quota = await checkAndConsumeQuota(req.authUser!.uid, "dns", 1, req.firebaseIdToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const { subject = "", body = "", senderDomain = "" } = req.body || {};
      const lowerText = (subject + " " + body).toLowerCase();

      const triggerWords = [
        "free",
        "guaranteed",
        "100%",
        "click here",
        "act now",
        "urgent",
        "make money",
        "no risk",
        "special offer",
        "winner",
        "cash",
        "buy now",
        "limited time",
      ];
      const matchedTriggers = triggerWords.filter((w) => lowerText.includes(w));
      const hasAllCapsSubject = subject.trim().length > 5 && subject === subject.toUpperCase();
      const exclamationCount = (subject + body).match(/!/g)?.length || 0;
      const linkCount = (body.match(/https?:\/\/[^\s]+/gi) || []).length;
      const wordCount = body.trim() ? body.trim().split(/\s+/).length : 0;
      const hasUnresolvedTags = /\{\{[^}]+\}\}|\[[^\]]+\]/.test(subject + " " + body);

      let score = 100;
      score -= matchedTriggers.length * 10;
      if (hasAllCapsSubject) score -= 18;
      if (exclamationCount > 3) score -= 8;
      if (linkCount > 2) score -= 10;
      if (wordCount < 25) score -= 12;
      if (hasUnresolvedTags) score -= 20;
      score = Math.max(0, Math.min(100, score));

      const riskLevel = score >= 85 ? "Low Risk" : score >= 65 ? "Moderate Risk" : "High Risk";

      let dnsAuth: {
        checked: boolean;
        domain?: string;
        mxFound?: boolean;
        spfFound?: boolean;
        dmarcFound?: boolean;
      } = { checked: false };

      const cleanDomain = String(senderDomain || "")
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/\/.*$/, "")
        .replace(/^.*@/, "");

      if (cleanDomain && cleanDomain.includes(".")) {
        const [dnsCheck, spfDmarc] = await Promise.all([
          checkDomainDns(cleanDomain),
          checkDomainSpfDmarc(cleanDomain),
        ]);
        dnsAuth = {
          checked: true,
          domain: cleanDomain,
          mxFound: dnsCheck.mxFound,
          spfFound: spfDmarc.spfFound,
          dmarcFound: spfDmarc.dmarcFound,
        };
      }

      const checks = [
        {
          label: "Spam Trigger Language",
          status: matchedTriggers.length === 0 ? "Pass" : matchedTriggers.length <= 2 ? "Warn" : "Fail",
          detail:
            matchedTriggers.length === 0
              ? "No promotional spam trigger phrases detected."
              : `Matched: ${matchedTriggers.join(", ")}`,
        },
        {
          label: "Subject Header Case",
          status: !hasAllCapsSubject && subject.trim().length <= 60 ? "Pass" : "Warn",
          detail: hasAllCapsSubject
            ? "Subject is ALL CAPS, which triggers automated filters."
            : subject.trim().length > 60
            ? `Subject is ${subject.trim().length} chars (keep ≤60 for mobile inbox preview).`
            : `Clean casing (${subject.trim().length} chars).`,
        },
        {
          label: "Link & Punctuation Density",
          status: linkCount <= 2 && exclamationCount <= 3 ? "Pass" : "Warn",
          detail: `${linkCount} link(s), ${exclamationCount} exclamation mark(s). Keep cold outreach ≤2 links.`,
        },
        {
          label: "Unresolved Merge Tags",
          status: hasUnresolvedTags ? "Fail" : "Pass",
          detail: hasUnresolvedTags
            ? "Unfilled {{variables}} or [brackets] detected in copy."
            : "Zero unresolved placeholders detected.",
        },
      ];

      const recommendations: string[] = [];
      if (matchedTriggers.length > 0) {
        recommendations.push(
          `Replace trigger phrases (${matchedTriggers.slice(0, 3).join(", ")}) with conversational phrasing.`
        );
      }
      if (hasAllCapsSubject) {
        recommendations.push("Convert subject line from ALL CAPS to natural sentence case.");
      }
      if (hasUnresolvedTags) {
        recommendations.push("Fill or remove remaining {{variable}} / [bracket] placeholders before sending.");
      }
      if (linkCount > 2) {
        recommendations.push("Reduce URLs to 1–2 links max for first-touch cold outreach.");
      }
      if (wordCount < 25) {
        recommendations.push("Add a brief personalized context sentence so the email doesn't look sparse.");
      }
      if (dnsAuth.checked && (!dnsAuth.spfFound || !dnsAuth.dmarcFound)) {
        recommendations.push(
          `DNS check for @${dnsAuth.domain}: ${!dnsAuth.spfFound ? "Missing SPF TXT record. " : ""}${!dnsAuth.dmarcFound ? "Missing _dmarc TXT record." : ""}`
        );
      }
      if (recommendations.length === 0) {
        recommendations.push(
          "Copy heuristics look clean. Note: actual inbox tab placement depends on sender domain reputation and recipient engagement."
        );
      }

      return res.json({
        analysisScope: "copy_and_dns_preflight",
        overallScore: score,
        riskLevel,
        checks,
        dnsAuth,
        recommendations,
        testedAt: Date.now(),
      });
    } catch (err: any) {
      console.error("Pre-flight spam check error:", err);
      res.status(500).json({ error: err.message || "Failed to analyze draft." });
    }
  });

  // Direct Gmail API Send Route (client passes in-memory Google OAuth token via Bearer header + X-Firebase-Id-Token)
  app.post(
    "/api/gmail/send",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
    let acquiredIdemKey = "";
    const userUid = req.authUser!.uid;
    const idToken = req.firebaseIdToken;
    try {
      const authHeader = req.headers.authorization || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ error: "Google sign-in required. Connect Gmail before sending." });
      }

      const {
        to = "",
        subject = "",
        body = "",
        replyToThreadId,
        idempotencyKey,
        includeUnsubscribe = false,
        qaContext,
        campaignId = "studio_direct",
      } = req.body || {};

      if (!String(to).trim() || !String(subject).trim() || !String(body).trim()) {
        return res.status(400).json({ error: "Recipient email, subject, and body are required." });
      }

      const cleanTo = String(to).trim().replace(/[\r\n]/g, "");
      if (await isSuppressedEmail(userUid, cleanTo, idToken)) {
        return res.status(403).json({
          error: `Blocked: ${cleanTo} is on your server suppression list (unsubscribed or previously hard-bounced).`,
        });
      }

      const cleanSubject = String(subject).trim().replace(/[\r\n]/g, " ");
      const rawBody = String(body);

      // Unconditional server-side 10-rule QA gate for Gmail outbound dispatch
      if (!qaContext || typeof qaContext !== "object") {
        return res.status(422).json({
          error: "Blocked: Prospect dossier context (qaContext) and 10-rule QA verification are required before Gmail dispatch.",
        });
      }
      if (qaContext.needsClarification) {
        return res.status(422).json({
          error: "Blocked: Unclarified prospect must be confirmed before Gmail dispatch.",
        });
      }
      const qaCheck = evaluate10Rules({
        ...qaContext,
        generatedSubject: cleanSubject,
        generatedBody: rawBody,
      });
      if (!qaCheck.allPassed) {
        const failingLabels = qaCheck.rules.filter((r) => !r.passed).map((r) => r.label);
        return res.status(422).json({
          error: `Blocked by server 10-rule QA gate (${qaCheck.passedCount}/10 passed). Failing: ${failingLabels.join(", ")}`,
          failingRules: failingLabels,
        });
      }

      const explicitKey =
        typeof idempotencyKey === "string" && idempotencyKey.trim()
          ? idempotencyKey.trim()
          : "";
      const idemKey = explicitKey
        ? `gmail:${userUid}:${explicitKey}`
        : `gmail_auto:${userUid}:${crypto
            .createHash("sha256")
            .update(`${cleanTo.toLowerCase()}\n${cleanSubject}\n${rawBody}`)
            .digest("hex")}`;

      const lock = await acquireIdempotencyLock(
        idemKey,
        explicitKey ? undefined : 120_000,
        userUid,
        idToken
      );
      if (lock.state === "already_sent") {
        return res.json({
          success: true,
          deduplicated: true,
          messageId: lock.messageId,
          threadId: lock.threadId,
          sentAt: Date.now(),
        });
      }
      if (lock.state === "ambiguous_in_doubt") {
        return res.status(409).json({
          error: lock.error,
          ambiguousDelivery: true,
        });
      }
      if (lock.state === "in_flight") {
        return res.status(409).json({
          error: "A Gmail dispatch for this recipient is already in progress. Please wait.",
        });
      }
      acquiredIdemKey = idemKey;

      const quota = await checkAndConsumeQuota(userUid, "send", 1, idToken);
      if (!quota.allowed) {
        await releaseIdempotencyLockOnFailure(acquiredIdemKey, userUid, idToken);
        acquiredIdemKey = "";
        return res.status(quota.status || 429).json({ error: quota.error });
      }

      let finalBody = rawBody;
      const baseOrigin = getCanonicalBaseOrigin(req);
      let effectiveUnsubscribeUrl = "";
      if (includeUnsubscribe) {
        const cleanLower = cleanTo.toLowerCase();
        const unsubToken = signUnsubscribeToken(cleanLower, unsubscribeSecret, userUid);
        effectiveUnsubscribeUrl = `${baseOrigin}/api/unsubscribe?email=${encodeURIComponent(
          cleanLower
        )}&token=${encodeURIComponent(unsubToken)}&uid=${encodeURIComponent(userUid)}`;
        finalBody += `\n\n--\nTo unsubscribe from future outreach emails: ${effectiveUnsubscribeUrl}`;
      }

      const encodedSubject = `=?UTF-8?B?${Buffer.from(cleanSubject, "utf8").toString("base64")}?=`;
      const bodyBase64 = Buffer.from(finalBody, "utf8").toString("base64");

      const unsubHeaders = buildUnsubscribeHeaders(effectiveUnsubscribeUrl);
      const mimeLines = [
        `To: ${cleanTo}`,
        `Subject: ${encodedSubject}`,
        `MIME-Version: 1.0`,
        ...Object.entries(unsubHeaders).map(([k, v]) => `${k}: ${v}`),
        `Content-Type: text/plain; charset="UTF-8"`,
        `Content-Transfer-Encoding: base64`,
        ``,
        bodyBase64,
      ];

      const rawMessage = Buffer.from(mimeLines.join("\r\n"), "utf8")
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");

      const payload: Record<string, string> = { raw: rawMessage };
      if (replyToThreadId) {
        payload.threadId = String(replyToThreadId);
      }

      let gmailRes: globalThis.Response;
      try {
        gmailRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });
      } catch (networkErr: any) {
        // Network/timeout errors after dispatching fetch have an ambiguous outcome; retain lock to prevent duplicates
        const errMsg = networkErr?.message || "Network timeout while contacting Gmail API.";
        await markIdempotencyLockAmbiguous(acquiredIdemKey, errMsg, userUid, idToken);
        acquiredIdemKey = "";
        return res.status(503).json({
          error: `${errMsg} Retry blocked automatically until verified in Gmail Sent folder to avoid duplicate email.`,
          ambiguousDelivery: true,
        });
      }

      const gmailData: any = await gmailRes.json().catch(() => ({}));
      if (!gmailRes.ok) {
        const errMsg = gmailData?.error?.message || `Gmail API rejected message (${gmailRes.status}).`;
        if (gmailRes.status >= 500) {
          await markIdempotencyLockAmbiguous(acquiredIdemKey, errMsg, userUid, idToken);
          acquiredIdemKey = "";
          return res.status(gmailRes.status).json({
            error: `${errMsg} Automatic retry held to prevent duplicates.`,
            ambiguousDelivery: true,
          });
        }
        await releaseIdempotencyLockOnFailure(acquiredIdemKey, userUid, idToken);
        acquiredIdemKey = "";
        return res.status(gmailRes.status).json({ error: errMsg });
      }

      await completeIdempotencyLock(acquiredIdemKey, gmailData.id, gmailData.threadId, userUid, idToken);
      acquiredIdemKey = "";
      await incrementUserSent(userUid, idToken);
      if (gmailData.threadId) {
        await recordSentThread(
          userUid,
          String(gmailData.threadId),
          cleanTo.toLowerCase(),
          gmailData.id ? String(gmailData.id) : undefined,
          typeof campaignId === "string" && campaignId.trim() ? campaignId.trim() : "studio_direct",
          idToken
        );
      }

      return res.json({
        success: true,
        messageId: gmailData.id,
        threadId: gmailData.threadId,
        sentAt: Date.now(),
      });
    } catch (err: any) {
      if (acquiredIdemKey) {
        await markIdempotencyLockAmbiguous(
          acquiredIdemKey,
          err?.message || "Unexpected Gmail dispatch failure.",
          userUid,
          idToken
        );
      }
      console.error("Gmail send error:", err);
      res.status(500).json({ error: err.message || "Failed to dispatch email via Gmail API." });
    }
  });

  app.get("/api/gmail/sent-threads", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const sentThreads = await listSentThreads(req.authUser!.uid, req.firebaseIdToken);
      const list = Array.from(sentThreads.values()).sort((a, b) => b.sentAt - a.sentAt);
      res.json({
        sentThreadsCount: list.length,
        sentThreadIds: list.map((t) => t.threadId),
        sentThreads: list,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load tracked outbound Gmail threads." });
    }
  });

  app.post("/api/gmail/sync-replies", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const userUid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      const quota = await checkAndConsumeQuota(userUid, "dns", 1, idToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }

      const authHeader = req.headers.authorization || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      const { knownContacts = [] } = req.body || {};

      if (!token) {
        return res.status(401).json({
          requiresAuth: true,
          error: "Sign in with Google to scan your Gmail inbox for replies.",
        });
      }

      const knownSet = new Set(
        Array.isArray(knownContacts)
          ? knownContacts.map((e: string) => String(e || "").trim().toLowerCase()).filter(Boolean)
          : []
      );
      const sentThreadsMap = await listSentThreads(userUid, idToken);
      const sentThreadIds = Array.from(sentThreadsMap.keys());

      // Strict outbound thread reconciliation: without actual tracked outbound Gmail threads, do not attribute personal inbox mail as campaign replies
      if (sentThreadsMap.size === 0) {
        return res.json({
          success: true,
          liveGmail: true,
          syncedAt: Date.now(),
          newReplies: [],
          matchedCount: 0,
          sentThreadsCount: 0,
          sentThreadIds: [],
          note: "Zero tracked outbound Gmail campaign threads recorded yet; personal inbox messages are ignored.",
        });
      }

      const query = encodeURIComponent("in:inbox -from:me");
      const listRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${query}&maxResults=20`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const listData: any = await listRes.json();

      if (!listRes.ok) {
        const errMsg = listData?.error?.message || `Gmail inbox scan failed (${listRes.status}).`;
        return res.status(listRes.status).json({ error: errMsg });
      }

      const messageStubs: { id: string; threadId?: string }[] = Array.isArray(listData?.messages)
        ? listData.messages.slice(0, 15)
        : [];

      const detailedMessages = await Promise.all(
        messageStubs.map(async (stub) => {
          try {
            const msgRes = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${stub.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
              { headers: { Authorization: `Bearer ${token}` } }
            );
            if (!msgRes.ok) return null;
            const msg: any = await msgRes.json();
            const headers: { name: string; value: string }[] = msg?.payload?.headers || [];
            const fromHeader = headers.find((h) => h.name.toLowerCase() === "from")?.value || "";
            const subjectHeader = headers.find((h) => h.name.toLowerCase() === "subject")?.value || "(No Subject)";
            const dateHeader = headers.find((h) => h.name.toLowerCase() === "date")?.value || "";

            const emailMatch =
              fromHeader.match(/<([^>]+)>/) ||
              fromHeader.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
            const senderEmail = (emailMatch ? emailMatch[1] : fromHeader).trim().toLowerCase();
            if (!senderEmail) return null;

            const parsedDate = dateHeader ? Date.parse(dateHeader) : NaN;
            const repliedAt = Number.isFinite(parsedDate) ? parsedDate : null;

            return {
              email: senderEmail,
              subject: subjectHeader,
              snippet: msg.snippet || "",
              repliedAt,
              threadId: msg.threadId,
            };
          } catch {
            return null;
          }
        })
      );

      const validReplies = detailedMessages.filter((r): r is NonNullable<typeof r> => Boolean(r));
      const matchedReplies = validReplies
        .filter((r) => Boolean(r.threadId && sentThreadsMap.has(String(r.threadId))))
        .map((r) => {
          const sentMeta = sentThreadsMap.get(String(r.threadId))!;
          return {
            ...r,
            campaignId: sentMeta.campaignId || "studio_direct",
            outboundMessageId: sentMeta.messageId,
            outboundSentAt: sentMeta.sentAt,
            reconciled: true,
            attribution: knownSet.has(r.email.toLowerCase()) ? "thread_and_sender" : "campaign_thread",
          };
        });

      const unattributedReplies = validReplies
        .filter(
          (r) =>
            (!r.threadId || !sentThreadsMap.has(String(r.threadId))) &&
            knownSet.has(r.email.toLowerCase())
        )
        .map((r) => ({
          ...r,
          reconciled: false,
          attribution: "unattributed_inbox_match",
        }));

      if (matchedReplies.length > 0) {
        await featureStore.saveReconciledReplies(
          userUid,
          matchedReplies.map((r) => ({
            email: r.email,
            subject: r.subject,
            snippet: r.snippet,
            repliedAt: r.repliedAt,
            threadId: String(r.threadId),
            campaignId: r.campaignId,
            outboundMessageId: r.outboundMessageId,
            outboundSentAt: r.outboundSentAt,
            reconciled: true as const,
          })),
          idToken
        );
      }

      res.json({
        success: true,
        liveGmail: true,
        syncedAt: Date.now(),
        newReplies: matchedReplies,
        unattributedReplies,
        matchedCount: matchedReplies.length,
        sentThreadsCount: sentThreadsMap.size,
        sentThreadIds,
      });
    } catch (err: any) {
      console.error("Gmail sync error:", err);
      res.status(500).json({ error: err.message || "Failed to sync Gmail inbox." });
    }
  });

  app.get("/api/gmail/reconciled-replies", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const replies = await featureStore.listReconciledReplies(
        req.authUser!.uid,
        req.firebaseIdToken
      );
      res.json({ replies });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load reconciled replies." });
    }
  });

  app.get("/api/track/open/:id", (req, res) => {
    const { id } = req.params;
    recordOpenEvent(id);
    const pixel = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
    res.writeHead(200, { "Content-Type": "image/gif", "Content-Length": pixel.length });
    res.end(pixel);
  });

  app.get("/api/track/click/:id", (req, res) => {
    const { id } = req.params;
    const encodedUrl = typeof req.query.u === "string" ? req.query.u.trim() : "";
    const sig = typeof req.query.sig === "string" ? req.query.sig.trim() : "";

    if (encodedUrl || sig) {
      const verifiedDest = verifyClickTrackToken(id, encodedUrl, sig, unsubscribeSecret);
      if (!verifiedDest) {
        return res.status(400).send("Invalid or tampered tracking link");
      }
      recordClickEventLocal(id);
      return res.redirect(verifiedDest);
    }

    const linkId = typeof req.query.linkId === "string" ? req.query.linkId.trim() : "";
    const destUrl = linkId ? resolveTrackedClickAndRecord(id, linkId) : null;

    if (!destUrl) {
      return res.status(400).send("Invalid or unknown tracking link");
    }

    return res.redirect(destUrl);
  });

  app.post(
    "/api/send-bulk",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
    try {
      const {
        contacts,
        subjects,
        bcc,
        body,
        delaySeconds = 0,
        warmupMode = false,
        includeUnsubscribe = false,
        trackClicks = false,
        attachments = [],
        globalVariables = [],
        requestReadReceipt = false,
        suppressedEmails = [],
        resetEngagement = false,
        campaignId = "",
      } = req.body;

      if (!Array.isArray(contacts)) {
        return res.status(400).json({ error: "Contacts array is required." });
      }

      if (
        !Array.isArray(subjects) ||
        subjects.length === 0 ||
        subjects.every((s: any) => !String(s || "").trim()) ||
        !String(body || "").trim()
      ) {
        return res.status(400).json({
          error: "Blocked: Non-empty campaign subject and email body are required before dispatch.",
        });
      }

      if (Array.isArray(attachments) && attachments.length > 5) {
        return res.status(400).json({ error: "Maximum 5 attachments allowed per campaign." });
      }

      const userUid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      if (contacts.length > QUOTA_LIMITS.send.maxBatch) {
        return res.status(400).json({
          error: `Batch limit exceeded: max ${QUOTA_LIMITS.send.maxBatch} outbound sends per request.`,
        });
      }

      if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
        return res.status(500).json({ error: "SMTP credentials are not configured in environment variables." });
      }

      if (resetEngagement) {
        await resetUserEngagement(userUid, idToken);
      }

      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || "587"),
        secure: process.env.SMTP_PORT === "465",
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      try {
        await transporter.verify();
      } catch (verifyErr: any) {
        const classified = classifySmtpError(verifyErr);
        return res.status(classified.errorType === "config_or_auth" ? 400 : 500).json({
          error: verifyErr?.message || "SMTP connection verification failed.",
          errorType: classified.errorType,
          smtpCode: classified.smtpCode,
        });
      }

      res.setHeader("Content-Type", "application/x-ndjson");
      res.setHeader("Transfer-Encoding", "chunked");

      const requestSuppressedSet = new Set(
        Array.isArray(suppressedEmails)
          ? suppressedEmails.map((e: string) => String(e || "").trim().toLowerCase()).filter(Boolean)
          : []
      );

      const getPersonalizedString = (str: string, contact: any) => {
        if (!str) return "";
        const varMap: Record<string, string> = {};
        if (contact && typeof contact === "object") {
          for (const [k, v] of Object.entries(contact)) {
            if (v !== undefined && v !== null && String(v).trim() !== "") {
              varMap[k.toLowerCase()] = String(v);
            }
          }
        }
        if (Array.isArray(globalVariables)) {
          for (const gVar of globalVariables) {
            if (gVar?.key && gVar?.value !== undefined && String(gVar.value).trim() !== "") {
              varMap[gVar.key.toLowerCase()] = String(gVar.value);
            }
          }
        }

        return str.replace(
          /{{\s*([a-zA-Z0-9_.-]+)(?:\s*\|\s*(?:"([^"]*)"|'([^']*)'|([a-zA-Z0-9_.-]+)))?\s*}}/g,
          (match, key, f1, f2, f3) => {
            const normKey = key.toLowerCase();
            const fallback = f1 ?? f2 ?? f3 ?? "";
            if (varMap[normKey] !== undefined) {
              return varMap[normKey];
            }
            return fallback !== "" ? fallback : "";
          }
        );
      };

      const baseOrigin = getCanonicalBaseOrigin(req);

      for (let i = 0; i < contacts.length; i++) {
        const contact = contacts[i];
        if (!contact?.email) continue;

        const cleanEmail = String(contact.email).trim().replace(/[\r\n]/g, "").toLowerCase();

        // Enforce user-scoped and campaign-side suppression BEFORE acquiring send lock or consuming quota
        if ((await isSuppressedEmail(userUid, cleanEmail, idToken)) || requestSuppressedSet.has(cleanEmail)) {
          res.write(
            JSON.stringify({
              email: contact.email,
              status: "skipped",
              errorType: "suppressed",
              error: "Suppressed (unsubscribed or previously hard-bounced).",
            }) + "\n"
          );
          continue;
        }

        const currentSubject = subjects && subjects.length > 0 ? subjects[i % subjects.length] : "";
        const personalizedSubject = getPersonalizedString(currentSubject, contact).replace(/[\r\n]+/g, " ");
        let personalizedBody = getPersonalizedString(body, contact);

        const explicitCampaignId =
          typeof campaignId === "string" && campaignId.trim() ? campaignId.trim() : "";
        const idemKey = explicitCampaignId
          ? `smtp:${userUid}:${explicitCampaignId}:${cleanEmail}`
          : `smtp_auto:${userUid}:${crypto
              .createHash("sha256")
              .update(`${cleanEmail}\n${personalizedSubject}\n${personalizedBody}`)
              .digest("hex")}`;

        // Atomic Firestore / SQLite idempotency guard: prevents concurrent or retried duplicate sends
        const lock = await acquireIdempotencyLock(
          idemKey,
          explicitCampaignId ? undefined : 120_000,
          userUid,
          idToken
        );
        if (lock.state !== "acquired") {
          res.write(
            JSON.stringify({
              email: contact.email,
              status: "skipped",
              errorType: "suppressed",
              error:
                lock.state === "ambiguous_in_doubt"
                  ? lock.error
                  : lock.state === "in_flight"
                  ? "Send already in progress for this recipient (idempotency lock)."
                  : "Already dispatched in this campaign (idempotency guard).",
            }) + "\n"
          );
          continue;
        }

        // Consume quota ONLY for eligible, non-suppressed, non-duplicate recipients
        const quota = await checkAndConsumeQuota(userUid, "send", 1, idToken);
        if (!quota.allowed) {
          await releaseIdempotencyLockOnFailure(idemKey, userUid, idToken);
          res.write(
            JSON.stringify({
              email: contact.email,
              status: "error",
              errorType: "soft_bounce",
              error: quota.error,
            }) + "\n"
          );
          continue;
        }

        let effectiveUnsubscribeUrl = "";
        if (includeUnsubscribe) {
          // Always route unsubscribe to our signed canonical suppression endpoint
          const unsubToken = signUnsubscribeToken(cleanEmail, unsubscribeSecret, userUid);
          effectiveUnsubscribeUrl = `${baseOrigin}/api/unsubscribe?email=${encodeURIComponent(
            cleanEmail
          )}&token=${encodeURIComponent(unsubToken)}&uid=${encodeURIComponent(userUid)}`;
          personalizedBody += `\n\n--\nTo unsubscribe from these emails, visit: ${effectiveUnsubscribeUrl}`;
        }

        const finalBody = personalizedBody;
        let finalHtml: string | undefined = undefined;
        let pendingTrackingId: string | null = null;

        if (trackClicks) {
          const trackingId = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
          pendingTrackingId = trackingId;
          const capturedLinks: { linkId: string; destUrl: string }[] = [];

          // Escape plain-text body before converting newlines and emitting HMAC-signed click redirects
          finalHtml = escapeHtml(personalizedBody).replace(/\n/g, "<br>");
          finalHtml = finalHtml.replace(/(https?:\/\/[^\s<]+)/g, (rawUrl) => {
            const unescapedUrl = rawUrl.replace(/&amp;/g, "&");
            const linkId = crypto.randomBytes(6).toString("hex");
            capturedLinks.push({ linkId, destUrl: unescapedUrl });
            const encodedDest = Buffer.from(unescapedUrl, "utf8").toString("base64url");
            const sig = signClickTrackToken(trackingId, unescapedUrl, unsubscribeSecret);
            return `<a href="${escapeHtml(baseOrigin)}/api/track/click/${trackingId}?u=${encodeURIComponent(
              encodedDest
            )}&sig=${encodeURIComponent(sig)}">${rawUrl}</a>`;
          });
          finalHtml += `<img src="${escapeHtml(baseOrigin)}/api/track/open/${trackingId}" width="1" height="1" style="display:none;" />`;

          registerTrackingMessage(userUid, trackingId, personalizedSubject, cleanEmail, capturedLinks);
        }

        let status: "success" | "error" = "success";
        let errorMsg: string | undefined = undefined;
        let errorType: "hard_bounce" | "soft_bounce" | "config_or_auth" | undefined = undefined;
        let smtpCode: string | undefined = undefined;

        try {
          const headers: Record<string, string> = {};
          if (requestReadReceipt && process.env.SMTP_USER) {
            headers["Disposition-Notification-To"] = process.env.SMTP_USER;
            headers["Return-Receipt-To"] = process.env.SMTP_USER;
          }
          if (includeUnsubscribe && effectiveUnsubscribeUrl) {
            Object.assign(headers, buildUnsubscribeHeaders(effectiveUnsubscribeUrl));
          }

          const mailOptions: any = {
            from: process.env.SMTP_USER,
            to: cleanEmail,
            subject: personalizedSubject,
            text: finalBody,
            attachments: Array.isArray(attachments)
              ? attachments.map((att: any) => ({
                  filename: att.name,
                  content: String(att.content || "").split(",")[1] || "",
                  encoding: "base64",
                  contentType: att.type,
                }))
              : [],
          };

          if (finalHtml) {
            mailOptions.html = finalHtml;
          }
          if (bcc) {
            mailOptions.bcc = String(bcc).replace(/[\r\n]/g, "");
          }
          if (Object.keys(headers).length > 0) {
            mailOptions.headers = headers;
          }

          await transporter.sendMail(mailOptions);

          await incrementUserSent(userUid, idToken);
          if (idemKey) {
            await completeIdempotencyLock(idemKey, undefined, undefined, userUid, idToken);
          }
        } catch (err: any) {
          status = "error";
          errorMsg = err.message;
          const classified = classifySmtpError(err);
          errorType = classified.errorType;
          smtpCode = classified.smtpCode;

          if (idemKey) {
            if (isAmbiguousSmtpDeliveryError(err)) {
              await markIdempotencyLockAmbiguous(
                idemKey,
                errorMsg || "Uncertain SMTP socket outcome",
                userUid,
                idToken
              );
            } else {
              await releaseIdempotencyLockOnFailure(idemKey, userUid, idToken);
            }
          }
          if (pendingTrackingId) {
            deleteTrackingMessage(userUid, pendingTrackingId);
          }

          if (errorType === "hard_bounce") {
            await addServerSuppression(userUid, cleanEmail, "bounced", "SMTP Hard Bounce", idToken);
          }
        }

        res.write(
          JSON.stringify({
            email: contact.email,
            status,
            error: errorMsg,
            errorType,
            smtpCode,
          }) + "\n"
        );

        // Add delay if specified and not the last email
        if (i < contacts.length - 1) {
          let currentDelay = delaySeconds;

          if (warmupMode) {
            const baseDelay = delaySeconds > 0 ? delaySeconds : 5;
            const progress = i / contacts.length;
            const calculatedDelay = baseDelay * (2 - 1.5 * progress);
            const randomVariance = Math.random() * baseDelay * 0.5;
            currentDelay = calculatedDelay + randomVariance;
          }

          if (currentDelay > 0) {
            await new Promise((resolve) => setTimeout(resolve, currentDelay * 1000));
          }
        }
      }

      res.end();
    } catch (error: any) {
      console.error(error);
      res.status(500).json({ error: error.message || "Failed to send emails" });
    }
  });

  const TYPO_MAPPINGS: Record<string, string> = {
    'gamil.com': 'gmail.com',
    'gmali.com': 'gmail.com',
    'gmaill.com': 'gmail.com',
    'gamil.co': 'gmail.com',
    'gmal.com': 'gmail.com',
    'gmeil.com': 'gmail.com',
    'gmaul.com': 'gmail.com',
    'gmail.co': 'gmail.com',
    'yaho.com': 'yahoo.com',
    'yahooo.com': 'yahoo.com',
    'yahuo.com': 'yahoo.com',
    'yaho.co': 'yahoo.com',
    'yahoo.co': 'yahoo.com',
    'hotamil.com': 'hotmail.com',
    'hotmial.com': 'hotmail.com',
    'hotmal.com': 'hotmail.com',
    'hotamil.co': 'hotmail.com',
    'hotmail.co': 'hotmail.com',
    'outlok.com': 'outlook.com',
    'outloo.com': 'outlook.com',
  };

  const DISPOSABLE_DOMAINS = new Set([
    'mailinator.com', 'yopmail.com', 'tempmail.com', '10minutemail.com',
    'sharklasers.com', 'guerrillamail.com', 'dispostable.com',
    'getairmail.com', 'throwawaymail.com', 'temp-mail.org',
    'maildrop.cc', 'burnermail.io', 'fakeinbox.com', 'trashmail.com',
    'tempmail.co', 'disposable.com', 'mintemail.com', 'temp-mail.ru',
    'tempmailaddress.com', 'generator.email'
  ]);

  const ROLE_PREFIXES = new Set([
    'info', 'support', 'hello', 'enquiries', 'press', 'help', 'shop', 'business',
    'global', 'hi', 'admin', 'administrator', 'sales', 'billing', 'contact',
    'jobs', 'careers', 'marketing', 'office', 'staff', 'team', 'no-reply',
    'noreply', 'postmaster', 'hostmaster', 'webmaster', 'feedback', 'service'
  ]);

  app.post("/api/validate-contacts", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const { contacts } = req.body;
      if (!contacts || !Array.isArray(contacts)) {
        return res.status(400).json({ error: "Contacts array is required." });
      }
      const quota = await checkAndConsumeQuota(
        req.authUser!.uid,
        "dns",
        Math.max(1, contacts.length),
        req.firebaseIdToken
      );
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }

      const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

      const validated = await Promise.all(
        contacts.map(async (contact: any) => {
          const email = (contact.email || "").trim();
          const _id = contact._id;

          if (!email) {
            return {
              _id,
              email,
              syntaxValid: false,
              domainValid: false,
              isDisposable: false,
              isRole: false,
              typoSuggestion: undefined,
              spamRisk: 'high',
              reason: "Email is empty"
            };
          }

          const syntaxValid = EMAIL_REGEX.test(email);
          if (!syntaxValid) {
            return {
              _id,
              email,
              syntaxValid: false,
              domainValid: false,
              isDisposable: false,
              isRole: false,
              typoSuggestion: undefined,
              spamRisk: 'high',
              reason: "Invalid email format/syntax"
            };
          }

          const parts = email.split("@");
          const localPart = parts[0].toLowerCase();
          const domain = parts[1].toLowerCase();

          if (!domain) {
            return {
              _id,
              email,
              syntaxValid: false,
              domainValid: false,
              isDisposable: false,
              isRole: false,
              typoSuggestion: undefined,
              spamRisk: 'high',
              reason: "Missing domain part"
            };
          }

          const isDisposable = DISPOSABLE_DOMAINS.has(domain);
          const isRole = ROLE_PREFIXES.has(localPart);
          const typoSuggestion = TYPO_MAPPINGS[domain];

          // If domain is disposable, we don't need to do MX checks
          let domainValid = false;
          if (!isDisposable) {
            const dnsRes = await checkDomainDns(domain);
            domainValid = dnsRes.mxFound;
          }

          let spamRisk: 'high' | 'medium' | 'low' = 'low';
          let reason = "Verified & Safe to Send";

          if (isDisposable) {
            spamRisk = 'high';
            reason = "Disposable / Temporary email";
          } else if (!domainValid) {
            spamRisk = 'high';
            reason = "No active mail server (MX records missing)";
          } else if (typoSuggestion) {
            spamRisk = 'medium';
            reason = `Potential domain typo. Did you mean ${typoSuggestion}?`;
          } else if (isRole) {
            spamRisk = 'medium';
            reason = "Flagged Role/Generic inbox (info@, support@, hello@, press@, etc.) - Avoid unless zero alternative";
          }

          return {
            _id,
            email,
            syntaxValid,
            domainValid,
            isDisposable,
            isRole,
            typoSuggestion,
            spamRisk,
            reason
          };
        })
      );

      res.json({ results: validated });
    } catch (error: any) {
      console.error("Validation Error:", error);
      res.status(500).json({ error: error.message || "Failed to validate contacts." });
    }
  });

  app.post("/api/suggest-subjects", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const quota = await checkAndConsumeQuota(req.authUser!.uid, "ai", 1, req.firebaseIdToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const { body } = req.body;
      if (!body || !body.trim()) {
        return res.status(400).json({ error: "Email body is required to generate suggested subject lines." });
      }

      const ai = getGenAI();
      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: `You are an expert copywriter and email marketer. Analyze the following email body and generate exactly 5 highly optimized, high-converting subject lines. They should be engaging, conversational, have clear value propositions, and avoid spam-trigger words.

Email Body:
${body}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subjects: {
                type: Type.ARRAY,
                items: {
                  type: Type.STRING
                },
                description: "An array of exactly 5 suggested subject lines."
              }
            },
            required: ["subjects"]
          }
        }
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error("Empty response from Gemini API.");
      }

      const parsed = JSON.parse(responseText.trim());
      res.json({ subjects: parsed.subjects || [] });
    } catch (error: any) {
      console.error("Gemini API Error:", error);
      res.status(500).json({ error: error.message || "Failed to generate suggested subject lines from Gemini API." });
    }
  });

  app.post("/api/generate-template", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const quota = await checkAndConsumeQuota(req.authUser!.uid, "ai", 1, req.firebaseIdToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }
      const { businessGoal, targetAudience, tone = 'Professional & Conversational', industry = '', keyBenefits = '', callToAction = '' } = req.body;

      if (!businessGoal || !businessGoal.trim()) {
        return res.status(400).json({ error: "Business goal is required." });
      }
      if (!targetAudience || !targetAudience.trim()) {
        return res.status(400).json({ error: "Target audience segment is required." });
      }

      const ai = getGenAI();
      const prompt = `You are a world-class cold email copywriter and outbound growth consultant.
Your objective is to craft an extremely high-converting, personalized cold outreach email template.

Input Details:
- Primary Business Goal: ${businessGoal}
- Target Audience Segment: ${targetAudience}
- Desired Tone: ${tone}
${industry ? `- Industry / Niche: ${industry}` : ''}
${keyBenefits ? `- Key Benefits / Value Proposition: ${keyBenefits}` : ''}
${callToAction ? `- Desired Call To Action (CTA): ${callToAction}` : ''}

Guidelines for the generated email:
1. Include dynamic personalization variables where relevant using double curly braces syntax (e.g. {{name}}, {{company}}, {{company_name}}).
2. Keep the email concise, engaging, and readable (100-200 words max).
3. Ensure a compelling opening hook tailored specifically to the target audience segment.
4. Clearly state the value proposition or problem solved without sounding salesy or spammy.
5. Provide a low-friction, natural CTA.
6. Provide a primary subject line plus 2-3 alternate subject line variations for A/B testing.
7. Include 2-3 brief tactical copywriting tips explaining why this draft appeals to the target segment.`;

      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subject: {
                type: Type.STRING,
                description: "Primary high-converting subject line"
              },
              subjectVariations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "2-3 alternative subject lines for A/B testing"
              },
              previewText: {
                type: Type.STRING,
                description: "Brief preheader / preview text"
              },
              body: {
                type: Type.STRING,
                description: "Full email body content with line breaks and personalization tags"
              },
              copywritingTips: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "2-3 strategic copywriting tips for targeting this audience"
              }
            },
            required: ["subject", "subjectVariations", "previewText", "body", "copywritingTips"]
          }
        }
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error("Empty response from Gemini API.");
      }

      const parsed = JSON.parse(responseText.trim());
      res.json(parsed);
    } catch (error: any) {
      console.error("Gemini Template Generation Error:", error);
      res.status(500).json({ error: error.message || "Failed to generate AI email template." });
    }
  });

  // -------------------- Server-Side Follow-Up Sequences & Scheduled Jobs --------------------

  app.get("/api/follow-ups/sequences", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const sequences = await featureStore.listFollowUpSequences(
        req.authUser!.uid,
        req.firebaseIdToken
      );
      res.json({ sequences });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load follow-up sequences." });
    }
  });

  app.put(
    "/api/follow-ups/sequences",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
      try {
        const { sequences } = req.body || {};
        if (!Array.isArray(sequences) || sequences.length === 0) {
          return res.status(400).json({ error: "Provide an array of follow-up sequences." });
        }
        const saved = await featureStore.saveFollowUpSequences(
          req.authUser!.uid,
          sequences as FollowUpSequenceRecord[],
          req.firebaseIdToken
        );
        return res.json({ sequences: saved });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to save follow-up sequences." });
      }
    }
  );

  app.get("/api/follow-ups/jobs", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const jobs = await featureStore.listScheduledJobs(
        req.authUser!.uid,
        req.firebaseIdToken
      );
      res.json({ jobs });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load scheduled jobs." });
    }
  });

  const handleScheduleDispatch = async (req: AuthedRequest, res: express.Response) => {
    try {
      const userUid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      const {
        jobType = "followup",
        sequenceId,
        stepNumber,
        subject = "",
        body = "",
        recipients,
        scheduledAtMs,
        delayDays,
      } = req.body || {};

      const cleanSubject = String(subject).trim();
      const cleanBody = String(body).trim();
      if (!cleanSubject || !cleanBody) {
        return res.status(400).json({ error: "Non-empty subject and body are required to schedule dispatch." });
      }
      if (!Array.isArray(recipients) || recipients.length === 0) {
        return res.status(400).json({ error: "At least one recipient is required." });
      }
      if (recipients.length > QUOTA_LIMITS.send.maxBatch) {
        return res.status(400).json({
          error: `Batch limit exceeded: max ${QUOTA_LIMITS.send.maxBatch} recipients per scheduled job.`,
        });
      }

      const normJobType: "followup" | "campaign" = jobType === "campaign" ? "campaign" : "followup";
      const [repliedList, suppressedList] = await Promise.all([
        featureStore.listReconciledReplies(userUid, idToken),
        listSuppressions(userUid, idToken),
      ]);
      const repliedSet = new Set(repliedList.map((r) => r.email.trim().toLowerCase()));
      const suppressedSet = new Set(suppressedList.map((s) => s.email.trim().toLowerCase()));

      let excludedRepliersCount = 0;
      let excludedSuppressedCount = 0;
      const eligibleRecipients: ScheduledJobRecord["recipients"] = [];
      const seenEmails = new Set<string>();

      for (const r of recipients) {
        const cleanEmail = String(r?.email || "").trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || seenEmails.has(cleanEmail)) {
          continue;
        }
        seenEmails.add(cleanEmail);
        if (suppressedSet.has(cleanEmail)) {
          excludedSuppressedCount++;
          continue;
        }
        if (normJobType === "followup" && repliedSet.has(cleanEmail)) {
          excludedRepliersCount++;
          continue;
        }
        eligibleRecipients.push({
          ...r,
          email: cleanEmail,
        });
      }

      if (eligibleRecipients.length === 0) {
        return res.status(400).json({
          error: "No eligible recipients remain after excluding suppressed and replied contacts.",
          excludedRepliersCount,
          excludedSuppressedCount,
        });
      }

      const quota = await checkAndConsumeQuota(userUid, "send", eligibleRecipients.length, idToken);
      if (!quota.allowed) {
        return res.status(quota.status || 429).json({ error: quota.error });
      }

      const now = Date.now();
      let targetMs = now;
      if (Number.isFinite(Number(scheduledAtMs)) && Number(scheduledAtMs) > 0) {
        targetMs = Number(scheduledAtMs);
      } else if (Number.isFinite(Number(delayDays)) && Number(delayDays) > 0) {
        targetMs = now + Number(delayDays) * 86_400_000;
      }

      const job: ScheduledJobRecord = {
        jobId: `job_${now}_${crypto.randomBytes(4).toString("hex")}`,
        userId: userUid,
        jobType: normJobType,
        ...(sequenceId ? { sequenceId: String(sequenceId).slice(0, 128) } : {}),
        ...(typeof stepNumber === "number" ? { stepNumber } : {}),
        subject: cleanSubject.slice(0, 300),
        body: cleanBody.slice(0, 30000),
        recipients: eligibleRecipients,
        scheduledAtMs: targetMs,
        status: "scheduled",
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        createdAtMs: now,
        suppressedSnapshot: Array.from(suppressedSet),
      };

      const savedJob = await featureStore.createScheduledJob(job, idToken);
      return res.status(201).json({
        job: savedJob,
        excludedRepliersCount,
        excludedSuppressedCount,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to schedule server-side dispatch." });
    }
  };

  app.post(
    "/api/follow-ups/schedule",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    handleScheduleDispatch
  );

  app.post(
    "/api/campaigns/schedule",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
      req.body = { ...(req.body || {}), jobType: "campaign" };
      return handleScheduleDispatch(req, res);
    }
  );

  app.post(
    "/api/follow-ups/jobs/:jobId/cancel",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
      try {
        const result = await featureStore.cancelScheduledJob(
          req.authUser!.uid,
          String(req.params.jobId || ""),
          req.firebaseIdToken
        );
        if (!result.ok) {
          return res.status(400).json({ error: result.error });
        }
        return res.json({ success: true });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to cancel scheduled job." });
      }
    }
  );

  app.post(
    "/api/follow-ups/process-due",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
      try {
        const processed = await processDueScheduledJobs(req.authUser!.uid, req.firebaseIdToken);
        return res.json({ processedCount: processed.length, jobs: processed });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to process due follow-up jobs." });
      }
    }
  );

  // -------------------- Server-Side ROI Attribution & CRM Sync --------------------

  app.get("/api/roi", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const uid = req.authUser!.uid;
      const idToken = req.firebaseIdToken;
      const [deals, settings] = await Promise.all([
        featureStore.listRoiDeals(uid, idToken),
        featureStore.getRoiSettings(uid, idToken),
      ]);
      const closedWonDeals = deals.filter((d) => d.stage !== "pipeline");
      const totalRevenue = closedWonDeals.reduce((sum, d) => sum + Number(d.dealValue || 0), 0);
      const pipelineRevenue = deals
        .filter((d) => d.stage === "pipeline")
        .reduce((sum, d) => sum + Number(d.dealValue || 0), 0);
      const avgDealValue =
        closedWonDeals.length > 0 ? Math.round(totalRevenue / closedWonDeals.length) : 0;
      const roiMultiple =
        totalRevenue > 0 && settings.campaignCost > 0
          ? Number((totalRevenue / settings.campaignCost).toFixed(2))
          : 0;
      res.json({
        deals,
        settings,
        summary: {
          totalRevenue,
          pipelineRevenue,
          closedWonCount: closedWonDeals.length,
          avgDealValue,
          roiMultiple,
          verifiedAttributedCount: deals.filter(
            (d) => d.attributionStatus === "verified_outbound_match"
          ).length,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load ROI data." });
    }
  });

  app.post(
    "/api/roi/deals",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
      try {
        const uid = req.authUser!.uid;
        const idToken = req.firebaseIdToken;
        const {
          email = "",
          clientName = "",
          companyName = "",
          dealValue,
          stage = "closed_won",
          campaignSource = "",
          notes = "",
        } = req.body || {};

        const cleanEmail = String(email).trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return res.status(400).json({ error: "A valid client email address is required." });
        }
        const numericValue = Number(dealValue);
        if (!Number.isFinite(numericValue) || numericValue <= 0) {
          return res.status(400).json({ error: "Deal value must be a positive number." });
        }
        const validStage: RoiDealRecord["stage"] =
          stage === "pipeline" || stage === "expanded" ? stage : "closed_won";

        const sentThreads = await listSentThreads(uid, idToken);
        const matchedThread = Array.from(sentThreads.values()).find(
          (t) => t.recipientEmail.toLowerCase() === cleanEmail
        );

        const now = Date.now();
        let deal: RoiDealRecord = {
          id: `deal_${now}_${crypto.randomBytes(3).toString("hex")}`,
          email: cleanEmail,
          clientName: String(clientName || cleanEmail.split("@")[0]).trim().slice(0, 200),
          companyName: String(companyName || "Direct Account").trim().slice(0, 200),
          dealValue: numericValue,
          stage: validStage,
          closedAt: now,
          campaignSource: matchedThread
            ? String(matchedThread.campaignId || "Verified Outbound Thread").slice(0, 200)
            : String(campaignSource || "Manual Attribution").trim().slice(0, 200),
          attributionStatus: matchedThread ? "verified_outbound_match" : "manual_unlinked",
          ...(matchedThread ? { attributedThreadId: matchedThread.threadId } : {}),
          crmSyncStatus: "not_synced",
          ...(notes ? { notes: String(notes).trim().slice(0, 500) } : {}),
        };

        deal = await featureStore.createRoiDeal(uid, deal, idToken);

        const settings = await featureStore.getRoiSettings(uid, idToken);
        if (settings.autoSyncOnCreate && settings.crmWebhookUrl) {
          const urlCheck = await validateSafeOutboundWebhookUrl(settings.crmWebhookUrl);
          if (urlCheck.valid && urlCheck.normalizedUrl) {
            try {
              const hookRes = await fetch(urlCheck.normalizedUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  event: "bulkmail.deal_created",
                  workspaceId: req.workspaceId,
                  provider: settings.crmProvider,
                  deal,
                }),
                redirect: "error",
                signal: AbortSignal.timeout(5000),
              });
              const syncedAt = Date.now();
              const nextStatus: RoiDealRecord["crmSyncStatus"] = hookRes.ok ? "synced" : "failed";
              await featureStore.updateRoiDealCrmStatus(uid, deal.id, nextStatus, syncedAt, idToken);
              deal = { ...deal, crmSyncStatus: nextStatus, crmSyncedAt: syncedAt };
            } catch {
              await featureStore.updateRoiDealCrmStatus(uid, deal.id, "failed", undefined, idToken);
              deal = { ...deal, crmSyncStatus: "failed" };
            }
          }
        }

        return res.status(201).json({ deal });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to log ROI deal." });
      }
    }
  );

  app.delete(
    "/api/roi/deals/:dealId",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
      try {
        await featureStore.deleteRoiDeal(
          req.authUser!.uid,
          String(req.params.dealId || ""),
          req.firebaseIdToken
        );
        return res.json({ success: true });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to delete ROI deal." });
      }
    }
  );

  app.put(
    "/api/roi/settings",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin"]),
    async (req: AuthedRequest, res) => {
      try {
        const uid = req.authUser!.uid;
        const idToken = req.firebaseIdToken;
        const {
          campaignCost = 150,
          crmProvider = "none",
          crmWebhookUrl = "",
          autoSyncOnCreate = false,
        } = req.body || {};

        const numericCost = Number(campaignCost);
        if (!Number.isFinite(numericCost) || numericCost < 0) {
          return res.status(400).json({ error: "Campaign cost must be zero or a positive number." });
        }

        const validProviders = ["none", "hubspot", "pipedrive", "salesforce", "custom_webhook"];
        const normProvider: RoiSettingsRecord["crmProvider"] = validProviders.includes(crmProvider)
          ? crmProvider
          : "none";

        const urlCheck = await validateSafeOutboundWebhookUrl(String(crmWebhookUrl || ""));
        if (!urlCheck.valid) {
          return res.status(400).json({ error: urlCheck.error });
        }

        const existing = await featureStore.getRoiSettings(uid, idToken);
        const saved = await featureStore.saveRoiSettings(
          uid,
          {
            ...existing,
            campaignCost: numericCost,
            crmProvider: normProvider,
            crmWebhookUrl: urlCheck.normalizedUrl || "",
            autoSyncOnCreate: Boolean(autoSyncOnCreate),
          },
          idToken
        );
        return res.json({ settings: saved });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to save ROI & CRM settings." });
      }
    }
  );

  app.post(
    "/api/roi/crm-sync",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin", "SDR / Campaign Specialist"]),
    async (req: AuthedRequest, res) => {
      try {
        const uid = req.authUser!.uid;
        const idToken = req.firebaseIdToken;
        const [settings, deals] = await Promise.all([
          featureStore.getRoiSettings(uid, idToken),
          featureStore.listRoiDeals(uid, idToken),
        ]);

        if (!settings.crmWebhookUrl) {
          return res.status(400).json({
            error: "Configure a valid HTTPS CRM webhook URL in settings before syncing.",
          });
        }

        const urlCheck = await validateSafeOutboundWebhookUrl(settings.crmWebhookUrl);
        if (!urlCheck.valid || !urlCheck.normalizedUrl) {
          return res.status(400).json({ error: urlCheck.error || "Invalid CRM webhook URL." });
        }

        const syncedAt = Date.now();
        let hookOk = false;
        let statusCode = 0;
        let statusMsg = "";

        try {
          const hookRes = await fetch(urlCheck.normalizedUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              event: "bulkmail.roi_sync",
              workspaceId: req.workspaceId,
              provider: settings.crmProvider,
              syncedAt,
              dealsCount: deals.length,
              deals,
            }),
            redirect: "error",
            signal: AbortSignal.timeout(8000),
          });
          statusCode = hookRes.status;
          hookOk = hookRes.ok;
          statusMsg = hookRes.ok
            ? `Synced ${deals.length} deal(s) (HTTP ${hookRes.status})`
            : `CRM webhook returned HTTP ${hookRes.status}`;
        } catch (err: any) {
          statusMsg = err?.message || "CRM webhook request failed.";
        }

        const targetStatus: RoiDealRecord["crmSyncStatus"] = hookOk ? "synced" : "failed";
        for (const d of deals) {
          await featureStore.updateRoiDealCrmStatus(
            uid,
            d.id,
            targetStatus,
            hookOk ? syncedAt : d.crmSyncedAt,
            idToken
          );
        }

        const updatedSettings = await featureStore.saveRoiSettings(
          uid,
          {
            ...settings,
            lastSyncedAt: syncedAt,
            lastSyncStatus: statusMsg.slice(0, 200),
          },
          idToken
        );
        const updatedDeals = await featureStore.listRoiDeals(uid, idToken);

        return res.status(hookOk ? 200 : 502).json({
          success: hookOk,
          statusCode,
          syncedCount: hookOk ? deals.length : 0,
          message: statusMsg,
          settings: updatedSettings,
          deals: updatedDeals,
        });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to sync deals with CRM." });
      }
    }
  );

  // -------------------- Persistent Non-Secret OAuth Integration Metadata --------------------

  app.get("/api/oauth/status", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const oauthStatus = await featureStore.getOAuthStatus(
        req.authUser!.uid,
        req.firebaseIdToken
      );
      res.json({ oauthStatus });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load OAuth integration status." });
    }
  });

  app.post("/api/oauth/status", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const { connectedEmail, scopes = [] } = req.body || {};
      const email = String(connectedEmail || req.authUser!.email || "").trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ error: "connectedEmail is required." });
      }
      const cleanScopes = Array.isArray(scopes)
        ? scopes.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
        : [];
      const saved = await featureStore.saveOAuthStatus(
        req.authUser!.uid,
        {
          provider: "google_gmail",
          connectedEmail: email,
          scopes: cleanScopes,
          lastConnectedAt: Date.now(),
        },
        req.firebaseIdToken
      );
      return res.json({ oauthStatus: saved });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to save OAuth metadata." });
    }
  });

  // -------------------- Team Workspaces, Invitations & Server-Side RBAC --------------------

  app.get("/api/workspaces", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const rawWsHeader = req.headers["x-workspace-id"];
      const requestedWsId = typeof rawWsHeader === "string" ? rawWsHeader.trim() : undefined;
      const snapshot = await featureStore.getWorkspaceSnapshot(
        req.authUser!.uid,
        req.authUser!.email,
        requestedWsId || undefined,
        req.firebaseIdToken
      );
      if (!snapshot) {
        return res.status(403).json({
          error: "Access denied: you are not a member of the requested workspace.",
        });
      }
      return res.json(snapshot);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to load workspace details." });
    }
  });

  app.post("/api/workspaces", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const name = String(req.body?.name || "").trim();
      if (name.length < 2 || name.length > 120) {
        return res.status(400).json({ error: "Workspace name must be between 2 and 120 characters." });
      }
      const workspace = await featureStore.createWorkspace(
        req.authUser!.uid,
        req.authUser!.email,
        name,
        req.firebaseIdToken
      );
      return res.status(201).json({ workspace });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to create workspace." });
    }
  });

  app.post(
    "/api/workspaces/invites",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin"]),
    async (req: AuthedRequest, res) => {
      try {
        const { email = "", role = "SDR / Campaign Specialist" } = req.body || {};
        const cleanEmail = String(email).trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return res.status(400).json({ error: "Provide a valid teammate email address." });
        }
        if (!VALID_WORKSPACE_ROLES.includes(role)) {
          return res.status(400).json({ error: "Invalid workspace role specified." });
        }

        const wsCtx = await featureStore.resolveWorkspaceContext(
          req.authUser!.uid,
          req.authUser!.email,
          req.workspaceId,
          req.firebaseIdToken
        );
        if (!wsCtx) {
          return res.status(403).json({ error: "Workspace not accessible." });
        }

        const invite = await featureStore.createWorkspaceInvite(
          req.authUser!.uid,
          req.authUser!.email,
          wsCtx.workspace,
          cleanEmail,
          role as WorkspaceRole,
          req.firebaseIdToken
        );

        const sig = signInviteToken(invite.inviteId, invite.workspaceId, invite.email, unsubscribeSecret);
        const baseOrigin = getCanonicalBaseOrigin(req);
        const inviteUrl = `${baseOrigin}/?invite=${encodeURIComponent(
          invite.inviteId
        )}&sig=${encodeURIComponent(sig)}#settings`;

        let emailSent = false;
        const transporter = createSmtpTransporter();
        if (transporter) {
          try {
            await transporter.sendMail({
              from: process.env.SMTP_USER || "noreply@localhost",
              to: invite.email,
              subject: `Invitation to join ${invite.workspaceName} as ${invite.role}`,
              text: `${invite.invitedByEmail} invited you to collaborate in "${invite.workspaceName}" as ${invite.role}.\n\nSign in with ${invite.email} and open this link to accept:\n${inviteUrl}\n`,
            });
            emailSent = true;
          } catch {
            emailSent = false;
          }
        }

        return res.status(201).json({ invite, inviteUrl, sig, emailSent });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to create workspace invitation." });
      }
    }
  );

  app.post("/api/workspaces/invites/accept", requireAppAuth, async (req: AuthedRequest, res) => {
    try {
      const inviteId = String(req.body?.inviteId || "").trim();
      const sig = typeof req.body?.sig === "string" ? req.body.sig.trim() : "";
      if (!inviteId) {
        return res.status(400).json({ error: "inviteId is required." });
      }
      const result = await featureStore.acceptWorkspaceInvite(
        req.authUser!.uid,
        req.authUser!.email,
        inviteId,
        req.firebaseIdToken,
        sig ? { sig, secret: unsubscribeSecret } : undefined
      );
      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      return res.json({ success: true, invite: result.invite });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to accept workspace invitation." });
    }
  });

  app.delete(
    "/api/workspaces/invites/:inviteId",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin"]),
    async (req: AuthedRequest, res) => {
      try {
        const result = await featureStore.revokeWorkspaceInvite(
          req.workspaceId!,
          String(req.params.inviteId || ""),
          req.firebaseIdToken
        );
        if (!result.ok) {
          return res.status(result.statusCode).json({ error: result.error });
        }
        return res.json({ success: true });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to revoke invitation." });
      }
    }
  );

  app.put(
    "/api/workspaces/members/:memberUid/role",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin"]),
    async (req: AuthedRequest, res) => {
      try {
        const role = req.body?.role;
        if (!VALID_WORKSPACE_ROLES.includes(role)) {
          return res.status(400).json({ error: "Invalid workspace role specified." });
        }
        const result = await featureStore.updateMemberRole(
          req.workspaceId!,
          String(req.params.memberUid || ""),
          role as WorkspaceRole,
          req.firebaseIdToken
        );
        if (!result.ok) {
          return res.status(result.statusCode).json({ error: result.error });
        }
        return res.json({ success: true });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to update member role." });
      }
    }
  );

  app.delete(
    "/api/workspaces/members/:memberUid",
    requireAppAuth,
    requireWorkspaceRole(["Workspace Admin"]),
    async (req: AuthedRequest, res) => {
      try {
        const result = await featureStore.removeMember(
          req.workspaceId!,
          String(req.params.memberUid || ""),
          req.firebaseIdToken
        );
        if (!result.ok) {
          return res.status(result.statusCode).json({ error: result.error });
        }
        return res.json({ success: true });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to remove workspace member." });
      }
    }
  );

  // Ensure unmatched /api/* routes always return JSON 404 rather than falling through to SPA HTML
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  return {
    app,
    db,
    unsubscribeSecret,
    acquireIdempotencyLock,
    completeIdempotencyLock,
    markIdempotencyLockAmbiguous,
    checkAndConsumeQuota,
    addServerSuppression,
    isSuppressedEmail,
    processDueScheduledJobs,
    featureStore,
  };
}

async function startServer() {
  const { app } = await createServerApp();
  const fallbackPort = process.env.NODE_ENV === "production" ? 8080 : 3000;
  const PORT = Number.parseInt(process.env.PORT || String(fallbackPort), 10);

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      if (req.path === "/api" || req.path.startsWith("/api/")) {
        return res.status(404).json({ error: "API route not found." });
      }
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

if (!isTestRunner) {
  startServer();
}
