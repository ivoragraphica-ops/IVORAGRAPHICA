import crypto from "crypto";
import { DatabaseSync } from "node:sqlite";
import { FirestoreRestClient, safeFirestoreDocId } from "../lib/firestoreRest";

export type WorkspaceRole =
  | "Workspace Admin"
  | "SDR / Campaign Specialist"
  | "Copywriter";

export const VALID_WORKSPACE_ROLES: WorkspaceRole[] = [
  "Workspace Admin",
  "SDR / Campaign Specialist",
  "Copywriter",
];

export interface FollowUpSequenceRecord {
  id: string;
  stepNumber: number;
  delayDays: number;
  subject: string;
  body: string;
  enabled: boolean;
}

export interface ScheduledRecipient {
  email: string;
  name?: string;
  company?: string;
  [key: string]: unknown;
}

export interface FollowUpJobResultItem {
  email: string;
  status: "success" | "error" | "skipped";
  error?: string;
  errorType?: string;
}

export interface ScheduledJobRecord {
  jobId: string;
  userId: string;
  jobType: "followup" | "campaign";
  sequenceId?: string;
  stepNumber?: number;
  subject: string;
  body: string;
  recipients: ScheduledRecipient[];
  scheduledAtMs: number;
  status: "scheduled" | "running" | "completed" | "failed" | "cancelled";
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  lastError?: string;
  completedAtMs?: number;
  createdAtMs: number;
  suppressedSnapshot?: string[];
  results?: FollowUpJobResultItem[];
}

export interface ReconciledReplyRecord {
  email: string;
  subject: string;
  snippet: string;
  repliedAt: number | null;
  threadId: string;
  campaignId?: string;
  outboundMessageId?: string;
  outboundSentAt?: number;
  reconciled: true;
}

export interface RoiDealRecord {
  id: string;
  email: string;
  clientName: string;
  companyName: string;
  dealValue: number;
  stage: "closed_won" | "pipeline" | "expanded";
  closedAt: number;
  campaignSource: string;
  attributionStatus: "verified_outbound_match" | "manual_unlinked";
  attributedThreadId?: string;
  crmSyncStatus: "not_synced" | "synced" | "failed";
  crmSyncedAt?: number;
  notes?: string;
}

export interface RoiSettingsRecord {
  campaignCost: number;
  crmProvider: "none" | "hubspot" | "pipedrive" | "salesforce" | "custom_webhook";
  crmWebhookUrl: string;
  autoSyncOnCreate: boolean;
  lastSyncedAt?: number;
  lastSyncStatus?: string;
}

export interface OAuthStatusRecord {
  provider: "google_gmail";
  connectedEmail: string;
  scopes: string[];
  lastConnectedAt: number;
}

export interface WorkspaceRecord {
  workspaceId: string;
  name: string;
  ownerUid: string;
  ownerEmail: string;
}

export interface WorkspaceMemberRecord {
  workspaceId: string;
  userId: string;
  email: string;
  name: string;
  role: WorkspaceRole;
  status: "Active";
  joinedAt: number;
  inviteId?: string;
}

export interface WorkspaceInviteRecord {
  inviteId: string;
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: WorkspaceRole;
  invitedByUid: string;
  invitedByEmail: string;
  status: "pending" | "accepted" | "revoked";
  acceptedByUid?: string;
  createdAtMs: number;
}

export function initWorkspaceFeatureTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS follow_up_sequences (
      user_uid TEXT NOT NULL,
      sequence_id TEXT NOT NULL,
      step_number INTEGER NOT NULL,
      delay_days INTEGER NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_uid, sequence_id)
    );

    CREATE TABLE IF NOT EXISTS follow_up_jobs (
      job_id TEXT PRIMARY KEY,
      user_uid TEXT NOT NULL,
      job_type TEXT NOT NULL,
      sequence_id TEXT,
      step_number INTEGER,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      recipients_json TEXT NOT NULL,
      scheduled_at_ms INTEGER NOT NULL,
      status TEXT NOT NULL,
      sent_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      completed_at_ms INTEGER,
      created_at_ms INTEGER NOT NULL,
      suppressed_snapshot_json TEXT,
      results_json TEXT
    );

    CREATE TABLE IF NOT EXISTS reconciled_replies (
      user_uid TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      snippet TEXT NOT NULL,
      replied_at INTEGER,
      thread_id TEXT NOT NULL,
      campaign_id TEXT,
      outbound_message_id TEXT,
      outbound_sent_at INTEGER,
      PRIMARY KEY (user_uid, email)
    );

    CREATE TABLE IF NOT EXISTS roi_deals (
      deal_id TEXT PRIMARY KEY,
      user_uid TEXT NOT NULL,
      email TEXT NOT NULL,
      client_name TEXT NOT NULL,
      company_name TEXT NOT NULL,
      deal_value REAL NOT NULL,
      stage TEXT NOT NULL,
      closed_at INTEGER NOT NULL,
      campaign_source TEXT NOT NULL,
      attribution_status TEXT NOT NULL,
      attributed_thread_id TEXT,
      crm_sync_status TEXT NOT NULL,
      crm_synced_at INTEGER,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS roi_settings (
      user_uid TEXT PRIMARY KEY,
      campaign_cost REAL NOT NULL DEFAULT 150,
      crm_provider TEXT NOT NULL DEFAULT 'none',
      crm_webhook_url TEXT NOT NULL DEFAULT '',
      auto_sync_on_create INTEGER NOT NULL DEFAULT 0,
      last_synced_at INTEGER,
      last_sync_status TEXT
    );

    CREATE TABLE IF NOT EXISTS oauth_status (
      user_uid TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      connected_email TEXT NOT NULL,
      scopes_json TEXT NOT NULL,
      last_connected_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      workspace_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_uid TEXT NOT NULL,
      owner_email TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_members (
      workspace_id TEXT NOT NULL,
      user_uid TEXT NOT NULL,
      email TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      invite_id TEXT,
      PRIMARY KEY (workspace_id, user_uid)
    );

    CREATE TABLE IF NOT EXISTS workspace_invites (
      invite_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      workspace_name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      invited_by_uid TEXT NOT NULL,
      invited_by_email TEXT NOT NULL,
      status TEXT NOT NULL,
      accepted_by_uid TEXT,
      created_at_ms INTEGER NOT NULL
    );
  `);

  const jobCols = db.prepare("PRAGMA table_info(follow_up_jobs)").all() as { name: string }[];
  if (jobCols.length > 0 && !jobCols.some((c) => c.name === "suppressed_snapshot_json")) {
    db.exec("ALTER TABLE follow_up_jobs ADD COLUMN suppressed_snapshot_json TEXT;");
  }
}

export function signInviteToken(
  inviteId: string,
  workspaceId: string,
  email: string,
  secret: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`invite|${inviteId}|${workspaceId}|${email.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyInviteToken(
  inviteId: string,
  workspaceId: string,
  email: string,
  token: string,
  secret: string
): boolean {
  if (!token || typeof token !== "string") return false;
  const expected = signInviteToken(inviteId, workspaceId, email, secret);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(token.trim(), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class WorkspaceFeatureStore {
  // In-memory runtime queue allows active Cloud Run instances to execute scheduled jobs
  // when their timer fires even after the user closes their browser tab.
  private readonly liveScheduledJobs = new Map<string, ScheduledJobRecord>();

  constructor(
    private readonly db: DatabaseSync | null,
    private readonly fsClient: FirestoreRestClient | null
  ) {}

  private useFs(idToken?: string): boolean {
    return Boolean(this.fsClient && idToken);
  }

  getLiveScheduledJobs(): ScheduledJobRecord[] {
    return Array.from(this.liveScheduledJobs.values());
  }

  setLiveScheduledJob(job: ScheduledJobRecord) {
    this.liveScheduledJobs.set(job.jobId, job);
  }

  // -------------------- Follow-Up Sequences --------------------

  async listFollowUpSequences(
    uid: string,
    idToken?: string
  ): Promise<FollowUpSequenceRecord[]> {
    const defaults: FollowUpSequenceRecord[] = [
      {
        id: "seq_1",
        stepNumber: 1,
        delayDays: 3,
        subject: "Re: {{subject}} - Quick follow-up",
        body: "Hi {{name}},\n\nI know inbox space is tight! Just wanted to bring this back to the top of your inbox.\n\nDid you get a chance to review my previous message about {{company}}?\n\nBest regards,",
        enabled: true,
      },
      {
        id: "seq_2",
        stepNumber: 2,
        delayDays: 7,
        subject: "Re: {{subject}} - Final thought for {{company}}",
        body: "Hi {{name}},\n\nI promise this will be my last email! If timing is off right now, no worries at all.\n\nShould I check back with you next quarter?\n\nBest,",
        enabled: false,
      },
    ];

    if (this.useFs(idToken)) {
      const docs = await this.fsClient!.listDocs(`users/${uid}/followUpSequences`, idToken!, 50);
      if (docs.length === 0) return defaults;
      return docs
        .map((d) => ({
          id: String(d.data.sequenceId || d.id),
          stepNumber: Number(d.data.stepNumber || 1),
          delayDays: Number(d.data.delayDays || 3),
          subject: String(d.data.subject || ""),
          body: String(d.data.body || ""),
          enabled: Boolean(d.data.enabled),
        }))
        .sort((a, b) => a.stepNumber - b.stepNumber);
    }

    if (this.db) {
      const rows = this.db
        .prepare(
          "SELECT sequence_id AS id, step_number AS stepNumber, delay_days AS delayDays, subject, body, enabled FROM follow_up_sequences WHERE user_uid = ? ORDER BY step_number ASC"
        )
        .all(uid) as Array<{
        id: string;
        stepNumber: number;
        delayDays: number;
        subject: string;
        body: string;
        enabled: number;
      }>;
      if (rows.length === 0) return defaults;
      return rows.map((r) => ({
        id: r.id,
        stepNumber: Number(r.stepNumber),
        delayDays: Number(r.delayDays),
        subject: r.subject,
        body: r.body,
        enabled: Boolean(r.enabled),
      }));
    }

    return defaults;
  }

  async saveFollowUpSequences(
    uid: string,
    sequences: FollowUpSequenceRecord[],
    idToken?: string
  ): Promise<FollowUpSequenceRecord[]> {
    const cleaned = sequences.slice(0, 10).map((s, idx) => ({
      id: String(s.id || `seq_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128),
      stepNumber: Math.min(20, Math.max(1, Math.round(Number(s.stepNumber || idx + 1)))),
      delayDays: Math.min(90, Math.max(1, Math.round(Number(s.delayDays || 3)))),
      subject: String(s.subject || "").slice(0, 300),
      body: String(s.body || "").slice(0, 30000),
      enabled: Boolean(s.enabled),
    }));

    if (this.useFs(idToken)) {
      const existingDocs = await this.fsClient!.listDocs(`users/${uid}/followUpSequences`, idToken!, 50);
      const existingById = new Set(existingDocs.map((d) => d.id));
      const writes: Array<Record<string, any>> = [];
      for (const seq of cleaned) {
        const docId = safeFirestoreDocId(seq.id);
        const relPath = `users/${uid}/followUpSequences/${docId}`;
        if (existingById.has(docId)) {
          writes.push(
            this.fsClient!.buildPatchWrite(relPath, {
              stepNumber: seq.stepNumber,
              delayDays: seq.delayDays,
              subject: seq.subject,
              body: seq.body,
              enabled: seq.enabled,
            })
          );
        } else {
          writes.push(
            this.fsClient!.buildUpsertWrite(
              relPath,
              {
                userId: uid,
                sequenceId: seq.id,
                stepNumber: seq.stepNumber,
                delayDays: seq.delayDays,
                subject: seq.subject,
                body: seq.body,
                enabled: seq.enabled,
              },
              { isCreate: true, currentDocument: { exists: false } }
            )
          );
        }
      }
      if (writes.length > 0) {
        const res = await this.fsClient!.commitWrites(writes, idToken!);
        if (!res.ok) throw new Error(`Firestore sequence save failed (${res.status}): ${res.error || ""}`);
      }
      return cleaned;
    }

    if (this.db) {
      const now = Date.now();
      const stmt = this.db.prepare(`
        INSERT INTO follow_up_sequences (user_uid, sequence_id, step_number, delay_days, subject, body, enabled, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_uid, sequence_id) DO UPDATE SET
          step_number = excluded.step_number,
          delay_days = excluded.delay_days,
          subject = excluded.subject,
          body = excluded.body,
          enabled = excluded.enabled,
          updated_at = excluded.updated_at
      `);
      for (const seq of cleaned) {
        stmt.run(uid, seq.id, seq.stepNumber, seq.delayDays, seq.subject, seq.body, seq.enabled ? 1 : 0, now);
      }
    }

    return cleaned;
  }

  // -------------------- Reconciled Replies --------------------

  async saveReconciledReplies(
    uid: string,
    replies: ReconciledReplyRecord[],
    idToken?: string
  ): Promise<void> {
    if (replies.length === 0) return;

    if (this.useFs(idToken)) {
      const existingDocs = await this.fsClient!.listDocs(`users/${uid}/reconciledReplies`, idToken!, 300);
      const existingIds = new Set(existingDocs.map((d) => d.id));
      const writes: Array<Record<string, any>> = [];
      for (const r of replies) {
        const cleanEmail = r.email.trim().toLowerCase().slice(0, 320);
        if (!cleanEmail || !r.threadId) continue;
        const docId = safeFirestoreDocId(cleanEmail);
        const relPath = `users/${uid}/reconciledReplies/${docId}`;
        if (existingIds.has(docId)) {
          writes.push(
            this.fsClient!.buildPatchWrite(relPath, {
              subject: String(r.subject || "(No Subject)").slice(0, 300),
              snippet: String(r.snippet || "").slice(0, 1000),
              ...(r.repliedAt !== null ? { repliedAt: r.repliedAt } : {}),
              ...(r.campaignId ? { campaignId: String(r.campaignId).slice(0, 128) } : {}),
              ...(r.outboundMessageId ? { outboundMessageId: String(r.outboundMessageId).slice(0, 128) } : {}),
              ...(r.outboundSentAt ? { outboundSentAt: Number(r.outboundSentAt) } : {}),
            })
          );
        } else {
          writes.push(
            this.fsClient!.buildUpsertWrite(
              relPath,
              {
                userId: uid,
                email: cleanEmail,
                subject: String(r.subject || "(No Subject)").slice(0, 300),
                snippet: String(r.snippet || "").slice(0, 1000),
                ...(r.repliedAt !== null ? { repliedAt: r.repliedAt } : {}),
                threadId: String(r.threadId).slice(0, 128),
                ...(r.campaignId ? { campaignId: String(r.campaignId).slice(0, 128) } : {}),
                ...(r.outboundMessageId ? { outboundMessageId: String(r.outboundMessageId).slice(0, 128) } : {}),
                ...(r.outboundSentAt ? { outboundSentAt: Number(r.outboundSentAt) } : {}),
                reconciled: true,
              },
              { isCreate: true, currentDocument: { exists: false } }
            )
          );
        }
      }
      if (writes.length > 0) {
        await this.fsClient!.commitWrites(writes, idToken!);
      }
      return;
    }

    if (this.db) {
      const stmt = this.db.prepare(`
        INSERT OR REPLACE INTO reconciled_replies
        (user_uid, email, subject, snippet, replied_at, thread_id, campaign_id, outbound_message_id, outbound_sent_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of replies) {
        const cleanEmail = r.email.trim().toLowerCase().slice(0, 320);
        if (!cleanEmail || !r.threadId) continue;
        stmt.run(
          uid,
          cleanEmail,
          String(r.subject || "(No Subject)").slice(0, 300),
          String(r.snippet || "").slice(0, 1000),
          r.repliedAt ?? null,
          String(r.threadId).slice(0, 128),
          r.campaignId ? String(r.campaignId).slice(0, 128) : null,
          r.outboundMessageId ? String(r.outboundMessageId).slice(0, 128) : null,
          r.outboundSentAt ?? null
        );
      }
    }
  }

  async listReconciledReplies(
    uid: string,
    idToken?: string
  ): Promise<ReconciledReplyRecord[]> {
    if (this.useFs(idToken)) {
      const docs = await this.fsClient!.listDocs(`users/${uid}/reconciledReplies`, idToken!, 300);
      return docs
        .map((d) => ({
          email: String(d.data.email || "").toLowerCase(),
          subject: String(d.data.subject || "(No Subject)"),
          snippet: String(d.data.snippet || ""),
          repliedAt: typeof d.data.repliedAt === "number" ? d.data.repliedAt : null,
          threadId: String(d.data.threadId || ""),
          campaignId: d.data.campaignId ? String(d.data.campaignId) : undefined,
          outboundMessageId: d.data.outboundMessageId ? String(d.data.outboundMessageId) : undefined,
          outboundSentAt: typeof d.data.outboundSentAt === "number" ? d.data.outboundSentAt : undefined,
          reconciled: true as const,
        }))
        .filter((r) => Boolean(r.email && r.threadId));
    }

    if (this.db) {
      const rows = this.db
        .prepare(
          "SELECT email, subject, snippet, replied_at AS repliedAt, thread_id AS threadId, campaign_id AS campaignId, outbound_message_id AS outboundMessageId, outbound_sent_at AS outboundSentAt FROM reconciled_replies WHERE user_uid = ?"
        )
        .all(uid) as Array<any>;
      return rows.map((r) => ({
        email: String(r.email).toLowerCase(),
        subject: String(r.subject || "(No Subject)"),
        snippet: String(r.snippet || ""),
        repliedAt: typeof r.repliedAt === "number" ? r.repliedAt : null,
        threadId: String(r.threadId),
        campaignId: r.campaignId || undefined,
        outboundMessageId: r.outboundMessageId || undefined,
        outboundSentAt: typeof r.outboundSentAt === "number" ? r.outboundSentAt : undefined,
        reconciled: true as const,
      }));
    }

    return [];
  }

  // -------------------- Scheduled Follow-Up & Campaign Jobs --------------------

  async createScheduledJob(
    job: ScheduledJobRecord,
    idToken?: string
  ): Promise<ScheduledJobRecord> {
    this.setLiveScheduledJob(job);

    if (this.useFs(idToken)) {
      const relPath = `users/${job.userId}/followUpJobs/${job.jobId}`;
      const cleanRecipients = job.recipients.slice(0, 100).map((r) => ({
        email: String(r.email || "").trim().toLowerCase().slice(0, 320),
        ...(r.name ? { name: String(r.name).slice(0, 200) } : {}),
        ...(r.company ? { company: String(r.company).slice(0, 200) } : {}),
      }));
      const write = this.fsClient!.buildUpsertWrite(
        relPath,
        {
          userId: job.userId,
          jobId: job.jobId,
          jobType: job.jobType,
          ...(job.sequenceId ? { sequenceId: job.sequenceId } : {}),
          ...(job.stepNumber ? { stepNumber: job.stepNumber } : {}),
          subject: job.subject.slice(0, 300),
          body: job.body.slice(0, 30000),
          recipients: cleanRecipients,
          scheduledAtMs: job.scheduledAtMs,
          status: "scheduled",
          sentCount: 0,
          failedCount: 0,
          skippedCount: 0,
        },
        { isCreate: true, currentDocument: { exists: false } }
      );
      const res = await this.fsClient!.commitWrites([write], idToken!);
      if (!res.ok) {
        throw new Error(`Firestore scheduled job create failed (${res.status}): ${res.error || ""}`);
      }
      return job;
    }

    if (this.db) {
      this.db
        .prepare(
          `INSERT INTO follow_up_jobs
          (job_id, user_uid, job_type, sequence_id, step_number, subject, body, recipients_json, scheduled_at_ms, status, sent_count, failed_count, skipped_count, last_error, completed_at_ms, created_at_ms, suppressed_snapshot_json, results_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          job.jobId,
          job.userId,
          job.jobType,
          job.sequenceId || null,
          job.stepNumber ?? null,
          job.subject.slice(0, 300),
          job.body.slice(0, 30000),
          JSON.stringify(job.recipients.slice(0, 100)),
          job.scheduledAtMs,
          job.status,
          job.sentCount,
          job.failedCount,
          job.skippedCount,
          job.lastError || null,
          job.completedAtMs ?? null,
          job.createdAtMs,
          job.suppressedSnapshot ? JSON.stringify(job.suppressedSnapshot) : null,
          job.results ? JSON.stringify(job.results) : null
        );
    }

    return job;
  }

  async listScheduledJobs(uid: string, idToken?: string): Promise<ScheduledJobRecord[]> {
    let jobs: ScheduledJobRecord[] = [];
    if (this.useFs(idToken)) {
      const docs = await this.fsClient!.listDocs(`users/${uid}/followUpJobs`, idToken!, 100);
      jobs = docs.map((d) => {
        const jobId = String(d.data.jobId || d.id);
        const live = this.liveScheduledJobs.get(jobId);
        // If live worker finished while Firestore doc wasn't updated yet (background run without idToken), reconcile now
        if (
          live &&
          live.userId === uid &&
          (live.status === "completed" || live.status === "failed" || live.status === "running") &&
          d.data.status === "scheduled"
        ) {
          void this.syncJobOutcomeToFirestore(uid, live, idToken!);
          return live;
        }
        return {
          jobId,
          userId: uid,
          jobType: (d.data.jobType === "campaign" ? "campaign" : "followup") as "followup" | "campaign",
          sequenceId: d.data.sequenceId ? String(d.data.sequenceId) : undefined,
          stepNumber: typeof d.data.stepNumber === "number" ? d.data.stepNumber : undefined,
          subject: String(d.data.subject || ""),
          body: String(d.data.body || ""),
          recipients: Array.isArray(d.data.recipients) ? d.data.recipients : [],
          scheduledAtMs: Number(d.data.scheduledAtMs || 0),
          status: (d.data.status || "scheduled") as ScheduledJobRecord["status"],
          sentCount: Number(d.data.sentCount || 0),
          failedCount: Number(d.data.failedCount || 0),
          skippedCount: Number(d.data.skippedCount || 0),
          lastError: d.data.lastError ? String(d.data.lastError) : undefined,
          completedAtMs: typeof d.data.completedAtMs === "number" ? d.data.completedAtMs : undefined,
          createdAtMs: live?.createdAtMs || Number(d.data.scheduledAtMs || Date.now()),
          results: live?.results,
        };
      });
    } else if (this.db) {
      const rows = this.db
        .prepare("SELECT * FROM follow_up_jobs WHERE user_uid = ? ORDER BY created_at_ms DESC LIMIT 100")
        .all(uid) as Array<any>;
      jobs = rows.map((r) => ({
        jobId: r.job_id,
        userId: r.user_uid,
        jobType: r.job_type === "campaign" ? "campaign" : "followup",
        sequenceId: r.sequence_id || undefined,
        stepNumber: typeof r.step_number === "number" ? r.step_number : undefined,
        subject: r.subject,
        body: r.body,
        recipients: JSON.parse(r.recipients_json || "[]"),
        scheduledAtMs: Number(r.scheduled_at_ms),
        status: r.status,
        sentCount: Number(r.sent_count || 0),
        failedCount: Number(r.failed_count || 0),
        skippedCount: Number(r.skipped_count || 0),
        lastError: r.last_error || undefined,
        completedAtMs: typeof r.completed_at_ms === "number" ? r.completed_at_ms : undefined,
        createdAtMs: Number(r.created_at_ms),
        results: r.results_json ? JSON.parse(r.results_json) : undefined,
      }));
    }

    return jobs.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  async getScheduledJob(
    uid: string,
    jobId: string,
    idToken?: string
  ): Promise<ScheduledJobRecord | null> {
    const live = this.liveScheduledJobs.get(jobId);
    if (live && live.userId === uid) return live;

    if (this.useFs(idToken)) {
      const doc = await this.fsClient!.getDoc(`users/${uid}/followUpJobs/${jobId}`, idToken!);
      if (!doc.exists || !doc.data) return null;
      return {
        jobId: String(doc.data.jobId || jobId),
        userId: uid,
        jobType: doc.data.jobType === "campaign" ? "campaign" : "followup",
        sequenceId: doc.data.sequenceId ? String(doc.data.sequenceId) : undefined,
        stepNumber: typeof doc.data.stepNumber === "number" ? doc.data.stepNumber : undefined,
        subject: String(doc.data.subject || ""),
        body: String(doc.data.body || ""),
        recipients: Array.isArray(doc.data.recipients) ? doc.data.recipients : [],
        scheduledAtMs: Number(doc.data.scheduledAtMs || 0),
        status: (doc.data.status || "scheduled") as ScheduledJobRecord["status"],
        sentCount: Number(doc.data.sentCount || 0),
        failedCount: Number(doc.data.failedCount || 0),
        skippedCount: Number(doc.data.skippedCount || 0),
        lastError: doc.data.lastError ? String(doc.data.lastError) : undefined,
        completedAtMs: typeof doc.data.completedAtMs === "number" ? doc.data.completedAtMs : undefined,
        createdAtMs: Number(doc.data.scheduledAtMs || Date.now()),
      };
    }

    if (this.db) {
      const r = this.db
        .prepare("SELECT * FROM follow_up_jobs WHERE job_id = ? AND user_uid = ?")
        .get(jobId, uid) as any;
      if (!r) return null;
      return {
        jobId: r.job_id,
        userId: r.user_uid,
        jobType: r.job_type === "campaign" ? "campaign" : "followup",
        sequenceId: r.sequence_id || undefined,
        stepNumber: typeof r.step_number === "number" ? r.step_number : undefined,
        subject: r.subject,
        body: r.body,
        recipients: JSON.parse(r.recipients_json || "[]"),
        scheduledAtMs: Number(r.scheduled_at_ms),
        status: r.status,
        sentCount: Number(r.sent_count || 0),
        failedCount: Number(r.failed_count || 0),
        skippedCount: Number(r.skipped_count || 0),
        lastError: r.last_error || undefined,
        completedAtMs: typeof r.completed_at_ms === "number" ? r.completed_at_ms : undefined,
        createdAtMs: Number(r.created_at_ms),
        results: r.results_json ? JSON.parse(r.results_json) : undefined,
      };
    }

    return null;
  }

  private async syncJobOutcomeToFirestore(
    uid: string,
    job: ScheduledJobRecord,
    idToken: string
  ): Promise<void> {
    if (!this.fsClient || !idToken) return;
    const relPath = `users/${uid}/followUpJobs/${job.jobId}`;
    const existing = await this.fsClient.getDoc(relPath, idToken);
    if (!existing.exists || existing.data?.status === "completed" || existing.data?.status === "cancelled") {
      return;
    }
    const patch: Record<string, unknown> = {
      status: job.status,
      sentCount: job.sentCount,
      failedCount: job.failedCount,
      skippedCount: job.skippedCount,
      ...(job.lastError ? { lastError: job.lastError.slice(0, 500) } : {}),
      ...(job.completedAtMs ? { completedAtMs: job.completedAtMs } : {}),
    };
    await this.fsClient.commitWrites(
      [this.fsClient.buildPatchWrite(relPath, patch, { updateTime: existing.updateTime })],
      idToken
    );
  }

  async updateJobState(
    job: ScheduledJobRecord,
    idToken?: string
  ): Promise<void> {
    this.setLiveScheduledJob(job);

    if (this.useFs(idToken)) {
      await this.syncJobOutcomeToFirestore(job.userId, job, idToken!);
    }

    if (this.db) {
      this.db
        .prepare(
          `UPDATE follow_up_jobs
           SET status = ?, sent_count = ?, failed_count = ?, skipped_count = ?, last_error = ?, completed_at_ms = ?, results_json = ?
           WHERE job_id = ? AND user_uid = ?`
        )
        .run(
          job.status,
          job.sentCount,
          job.failedCount,
          job.skippedCount,
          job.lastError || null,
          job.completedAtMs ?? null,
          job.results ? JSON.stringify(job.results) : null,
          job.jobId,
          job.userId
        );
    }
  }

  listDueSqliteJobs(nowMs: number): ScheduledJobRecord[] {
    if (!this.db) return [];
    const rows = this.db
      .prepare("SELECT * FROM follow_up_jobs WHERE status = 'scheduled' AND scheduled_at_ms <= ? ORDER BY scheduled_at_ms ASC LIMIT 10")
      .all(nowMs) as Array<any>;
    return rows.map((r) => ({
      jobId: r.job_id,
      userId: r.user_uid,
      jobType: r.job_type === "campaign" ? "campaign" : "followup",
      sequenceId: r.sequence_id || undefined,
      stepNumber: typeof r.step_number === "number" ? r.step_number : undefined,
      subject: r.subject,
      body: r.body,
      recipients: JSON.parse(r.recipients_json || "[]"),
      scheduledAtMs: Number(r.scheduled_at_ms),
      status: r.status,
      sentCount: Number(r.sent_count || 0),
      failedCount: Number(r.failed_count || 0),
      skippedCount: Number(r.skipped_count || 0),
      lastError: r.last_error || undefined,
      completedAtMs: typeof r.completed_at_ms === "number" ? r.completed_at_ms : undefined,
      createdAtMs: Number(r.created_at_ms),
      suppressedSnapshot: r.suppressed_snapshot_json ? JSON.parse(r.suppressed_snapshot_json) : undefined,
    }));
  }

  claimJobForExecution(jobId: string, uid: string): boolean {
    const live = this.liveScheduledJobs.get(jobId);
    if (live) {
      if (live.status !== "scheduled") return false;
      live.status = "running";
    }
    if (this.db) {
      const info = this.db
        .prepare("UPDATE follow_up_jobs SET status = 'running' WHERE job_id = ? AND user_uid = ? AND status = 'scheduled'")
        .run(jobId, uid);
      if (info.changes === 0 && !live) return false;
    }
    return true;
  }

  async cancelScheduledJob(
    uid: string,
    jobId: string,
    idToken?: string
  ): Promise<{ ok: boolean; error?: string }> {
    const existing = await this.getScheduledJob(uid, jobId, idToken);
    if (!existing) return { ok: false, error: "Scheduled job not found." };
    if (existing.status === "completed" || existing.status === "cancelled") {
      return { ok: false, error: `Job is already ${existing.status}.` };
    }
    const updated: ScheduledJobRecord = {
      ...existing,
      status: "cancelled",
      completedAtMs: Date.now(),
    };
    await this.updateJobState(updated, idToken);
    return { ok: true };
  }

  // -------------------- ROI Attribution & CRM Sync --------------------

  async listRoiDeals(uid: string, idToken?: string): Promise<RoiDealRecord[]> {
    if (this.useFs(idToken)) {
      const docs = await this.fsClient!.listDocs(`users/${uid}/roiDeals`, idToken!, 300);
      return docs
        .map((d) => ({
          id: String(d.data.dealId || d.id),
          email: String(d.data.email || ""),
          clientName: String(d.data.clientName || ""),
          companyName: String(d.data.companyName || ""),
          dealValue: Number(d.data.dealValue || 0),
          stage: (d.data.stage || "closed_won") as RoiDealRecord["stage"],
          closedAt: Number(d.data.closedAt || 0),
          campaignSource: String(d.data.campaignSource || ""),
          attributionStatus: (d.data.attributionStatus || "manual_unlinked") as RoiDealRecord["attributionStatus"],
          attributedThreadId: d.data.attributedThreadId ? String(d.data.attributedThreadId) : undefined,
          crmSyncStatus: (d.data.crmSyncStatus || "not_synced") as RoiDealRecord["crmSyncStatus"],
          crmSyncedAt: typeof d.data.crmSyncedAt === "number" ? d.data.crmSyncedAt : undefined,
          notes: d.data.notes ? String(d.data.notes) : undefined,
        }))
        .sort((a, b) => b.closedAt - a.closedAt);
    }

    if (this.db) {
      const rows = this.db
        .prepare("SELECT * FROM roi_deals WHERE user_uid = ? ORDER BY closed_at DESC")
        .all(uid) as Array<any>;
      return rows.map((r) => ({
        id: r.deal_id,
        email: r.email,
        clientName: r.client_name,
        companyName: r.company_name,
        dealValue: Number(r.deal_value),
        stage: r.stage,
        closedAt: Number(r.closed_at),
        campaignSource: r.campaign_source,
        attributionStatus: r.attribution_status,
        attributedThreadId: r.attributed_thread_id || undefined,
        crmSyncStatus: r.crm_sync_status,
        crmSyncedAt: typeof r.crm_synced_at === "number" ? r.crm_synced_at : undefined,
        notes: r.notes || undefined,
      }));
    }

    return [];
  }

  async createRoiDeal(
    uid: string,
    deal: RoiDealRecord,
    idToken?: string
  ): Promise<RoiDealRecord> {
    if (this.useFs(idToken)) {
      const relPath = `users/${uid}/roiDeals/${deal.id}`;
      const write = this.fsClient!.buildUpsertWrite(
        relPath,
        {
          userId: uid,
          dealId: deal.id,
          email: deal.email.slice(0, 320),
          clientName: deal.clientName.slice(0, 200),
          companyName: deal.companyName.slice(0, 200),
          dealValue: deal.dealValue,
          stage: deal.stage,
          closedAt: deal.closedAt,
          campaignSource: deal.campaignSource.slice(0, 200),
          attributionStatus: deal.attributionStatus,
          ...(deal.attributedThreadId ? { attributedThreadId: deal.attributedThreadId.slice(0, 128) } : {}),
          crmSyncStatus: deal.crmSyncStatus,
          ...(deal.crmSyncedAt ? { crmSyncedAt: deal.crmSyncedAt } : {}),
          ...(deal.notes ? { notes: deal.notes.slice(0, 500) } : {}),
        },
        { isCreate: true, currentDocument: { exists: false } }
      );
      const res = await this.fsClient!.commitWrites([write], idToken!);
      if (!res.ok) throw new Error(`Firestore ROI deal create failed (${res.status}): ${res.error || ""}`);
      return deal;
    }

    if (this.db) {
      this.db
        .prepare(
          `INSERT INTO roi_deals
          (deal_id, user_uid, email, client_name, company_name, deal_value, stage, closed_at, campaign_source, attribution_status, attributed_thread_id, crm_sync_status, crm_synced_at, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          deal.id,
          uid,
          deal.email.slice(0, 320),
          deal.clientName.slice(0, 200),
          deal.companyName.slice(0, 200),
          deal.dealValue,
          deal.stage,
          deal.closedAt,
          deal.campaignSource.slice(0, 200),
          deal.attributionStatus,
          deal.attributedThreadId || null,
          deal.crmSyncStatus,
          deal.crmSyncedAt ?? null,
          deal.notes || null
        );
    }

    return deal;
  }

  async updateRoiDealCrmStatus(
    uid: string,
    dealId: string,
    crmSyncStatus: RoiDealRecord["crmSyncStatus"],
    crmSyncedAt: number | undefined,
    idToken?: string
  ): Promise<void> {
    if (this.useFs(idToken)) {
      const relPath = `users/${uid}/roiDeals/${dealId}`;
      const existing = await this.fsClient!.getDoc(relPath, idToken!);
      if (!existing.exists) return;
      const patch: Record<string, unknown> = {
        crmSyncStatus,
        ...(crmSyncedAt !== undefined ? { crmSyncedAt } : {}),
      };
      await this.fsClient!.commitWrites(
        [this.fsClient!.buildPatchWrite(relPath, patch, { updateTime: existing.updateTime })],
        idToken!
      );
      return;
    }

    if (this.db) {
      this.db
        .prepare("UPDATE roi_deals SET crm_sync_status = ?, crm_synced_at = ? WHERE deal_id = ? AND user_uid = ?")
        .run(crmSyncStatus, crmSyncedAt ?? null, dealId, uid);
    }
  }

  async deleteRoiDeal(uid: string, dealId: string, idToken?: string): Promise<void> {
    if (this.useFs(idToken)) {
      const relPath = `users/${uid}/roiDeals/${dealId}`;
      const existing = await this.fsClient!.getDoc(relPath, idToken!);
      if (existing.exists) {
        await this.fsClient!.commitWrites([this.fsClient!.buildDeleteWrite(relPath)], idToken!);
      }
      return;
    }

    if (this.db) {
      this.db.prepare("DELETE FROM roi_deals WHERE deal_id = ? AND user_uid = ?").run(dealId, uid);
    }
  }

  async getRoiSettings(uid: string, idToken?: string): Promise<RoiSettingsRecord> {
    const defaults: RoiSettingsRecord = {
      campaignCost: 150,
      crmProvider: "none",
      crmWebhookUrl: "",
      autoSyncOnCreate: false,
    };

    if (this.useFs(idToken)) {
      const doc = await this.fsClient!.getDoc(`users/${uid}/roiSettings/config`, idToken!);
      if (!doc.exists || !doc.data) return defaults;
      return {
        campaignCost: Number(doc.data.campaignCost ?? 150),
        crmProvider: (doc.data.crmProvider || "none") as RoiSettingsRecord["crmProvider"],
        crmWebhookUrl: String(doc.data.crmWebhookUrl || ""),
        autoSyncOnCreate: Boolean(doc.data.autoSyncOnCreate),
        lastSyncedAt: typeof doc.data.lastSyncedAt === "number" ? doc.data.lastSyncedAt : undefined,
        lastSyncStatus: doc.data.lastSyncStatus ? String(doc.data.lastSyncStatus) : undefined,
      };
    }

    if (this.db) {
      const r = this.db.prepare("SELECT * FROM roi_settings WHERE user_uid = ?").get(uid) as any;
      if (!r) return defaults;
      return {
        campaignCost: Number(r.campaign_cost ?? 150),
        crmProvider: (r.crm_provider || "none") as RoiSettingsRecord["crmProvider"],
        crmWebhookUrl: String(r.crm_webhook_url || ""),
        autoSyncOnCreate: Boolean(r.auto_sync_on_create),
        lastSyncedAt: typeof r.last_synced_at === "number" ? r.last_synced_at : undefined,
        lastSyncStatus: r.last_sync_status || undefined,
      };
    }

    return defaults;
  }

  async saveRoiSettings(
    uid: string,
    settings: RoiSettingsRecord,
    idToken?: string
  ): Promise<RoiSettingsRecord> {
    if (this.useFs(idToken)) {
      const relPath = `users/${uid}/roiSettings/config`;
      const existing = await this.fsClient!.getDoc(relPath, idToken!);
      const fields: Record<string, unknown> = {
        campaignCost: settings.campaignCost,
        crmProvider: settings.crmProvider,
        crmWebhookUrl: settings.crmWebhookUrl.slice(0, 500),
        autoSyncOnCreate: settings.autoSyncOnCreate,
        ...(settings.lastSyncedAt !== undefined ? { lastSyncedAt: settings.lastSyncedAt } : {}),
        ...(settings.lastSyncStatus ? { lastSyncStatus: settings.lastSyncStatus.slice(0, 200) } : {}),
      };
      const write = existing.exists
        ? this.fsClient!.buildPatchWrite(relPath, fields, { updateTime: existing.updateTime })
        : this.fsClient!.buildUpsertWrite(
            relPath,
            { userId: uid, ...fields },
            { isCreate: true, currentDocument: { exists: false } }
          );
      const res = await this.fsClient!.commitWrites([write], idToken!);
      if (!res.ok) throw new Error(`Firestore ROI settings save failed (${res.status}): ${res.error || ""}`);
      return settings;
    }

    if (this.db) {
      this.db
        .prepare(`
          INSERT INTO roi_settings (user_uid, campaign_cost, crm_provider, crm_webhook_url, auto_sync_on_create, last_synced_at, last_sync_status)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_uid) DO UPDATE SET
            campaign_cost = excluded.campaign_cost,
            crm_provider = excluded.crm_provider,
            crm_webhook_url = excluded.crm_webhook_url,
            auto_sync_on_create = excluded.auto_sync_on_create,
            last_synced_at = excluded.last_synced_at,
            last_sync_status = excluded.last_sync_status
        `)
        .run(
          uid,
          settings.campaignCost,
          settings.crmProvider,
          settings.crmWebhookUrl.slice(0, 500),
          settings.autoSyncOnCreate ? 1 : 0,
          settings.lastSyncedAt ?? null,
          settings.lastSyncStatus || null
        );
    }

    return settings;
  }

  // -------------------- Persistent Non-Secret OAuth Metadata --------------------

  async getOAuthStatus(uid: string, idToken?: string): Promise<OAuthStatusRecord | null> {
    if (this.useFs(idToken)) {
      const doc = await this.fsClient!.getDoc(`users/${uid}/oauthStatus/google_gmail`, idToken!);
      if (!doc.exists || !doc.data) return null;
      return {
        provider: "google_gmail",
        connectedEmail: String(doc.data.connectedEmail || ""),
        scopes: Array.isArray(doc.data.scopes) ? doc.data.scopes.map(String) : [],
        lastConnectedAt: Number(doc.data.lastConnectedAt || 0),
      };
    }

    if (this.db) {
      const r = this.db.prepare("SELECT * FROM oauth_status WHERE user_uid = ?").get(uid) as any;
      if (!r) return null;
      return {
        provider: "google_gmail",
        connectedEmail: String(r.connected_email),
        scopes: JSON.parse(r.scopes_json || "[]"),
        lastConnectedAt: Number(r.last_connected_at),
      };
    }

    return null;
  }

  async saveOAuthStatus(
    uid: string,
    status: OAuthStatusRecord,
    idToken?: string
  ): Promise<OAuthStatusRecord> {
    const cleanScopes = status.scopes.slice(0, 10).map((s) => String(s).slice(0, 200));
    if (this.useFs(idToken)) {
      const relPath = `users/${uid}/oauthStatus/google_gmail`;
      const existing = await this.fsClient!.getDoc(relPath, idToken!);
      const write = existing.exists
        ? this.fsClient!.buildPatchWrite(
            relPath,
            {
              connectedEmail: status.connectedEmail.slice(0, 320),
              scopes: cleanScopes,
              lastConnectedAt: status.lastConnectedAt,
            },
            { updateTime: existing.updateTime }
          )
        : this.fsClient!.buildUpsertWrite(
            relPath,
            {
              userId: uid,
              provider: "google_gmail",
              connectedEmail: status.connectedEmail.slice(0, 320),
              scopes: cleanScopes,
              lastConnectedAt: status.lastConnectedAt,
            },
            { isCreate: true, currentDocument: { exists: false } }
          );
      await this.fsClient!.commitWrites([write], idToken!);
      return { ...status, scopes: cleanScopes };
    }

    if (this.db) {
      this.db
        .prepare(`
          INSERT INTO oauth_status (user_uid, provider, connected_email, scopes_json, last_connected_at)
          VALUES (?, 'google_gmail', ?, ?, ?)
          ON CONFLICT(user_uid) DO UPDATE SET
            connected_email = excluded.connected_email,
            scopes_json = excluded.scopes_json,
            last_connected_at = excluded.last_connected_at
        `)
        .run(uid, status.connectedEmail.slice(0, 320), JSON.stringify(cleanScopes), status.lastConnectedAt);
    }
    return { ...status, scopes: cleanScopes };
  }

  // -------------------- Team Workspaces, Invites & RBAC --------------------

  private personalWorkspaceId(uid: string): string {
    const clean = uid.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100);
    return `ws_${clean}`;
  }

  async ensurePersonalWorkspace(
    uid: string,
    email: string,
    idToken?: string
  ): Promise<{ workspace: WorkspaceRecord; role: WorkspaceRole }> {
    const wsId = this.personalWorkspaceId(uid);
    const cleanEmail = email.trim().toLowerCase().slice(0, 320);
    const displayName = cleanEmail.split("@")[0] || "Owner";

    if (this.useFs(idToken)) {
      const existingWs = await this.fsClient!.getDoc(`workspaces/${wsId}`, idToken!);
      if (existingWs.exists && existingWs.data) {
        const memberDoc = await this.fsClient!.getDoc(`workspaces/${wsId}/members/${uid}`, idToken!);
        const role = (memberDoc.data?.role as WorkspaceRole) || "Workspace Admin";
        return {
          workspace: {
            workspaceId: wsId,
            name: String(existingWs.data.name || `${displayName}'s Workspace`),
            ownerUid: String(existingWs.data.ownerUid || uid),
            ownerEmail: String(existingWs.data.ownerEmail || cleanEmail),
          },
          role,
        };
      }

      const now = Date.now();
      const wsName = `${displayName}'s Workspace`.slice(0, 120);
      const writes = [
        this.fsClient!.buildUpsertWrite(
          `workspaces/${wsId}`,
          {
            workspaceId: wsId,
            name: wsName,
            ownerUid: uid,
            ownerEmail: cleanEmail,
          },
          { isCreate: true, currentDocument: { exists: false } }
        ),
        this.fsClient!.buildUpsertWrite(
          `workspaces/${wsId}/members/${uid}`,
          {
            workspaceId: wsId,
            userId: uid,
            email: cleanEmail,
            name: displayName.slice(0, 120),
            role: "Workspace Admin",
            status: "Active",
            joinedAt: now,
          },
          { isCreate: true, currentDocument: { exists: false } }
        ),
        this.fsClient!.buildUpsertWrite(
          `users/${uid}/workspaceMemberships/${wsId}`,
          {
            userId: uid,
            workspaceId: wsId,
            workspaceName: wsName,
            role: "Workspace Admin",
            joinedAt: now,
          },
          { isCreate: true, currentDocument: { exists: false } }
        ),
      ];
      const res = await this.fsClient!.commitWrites(writes, idToken!);
      if (!res.ok) {
        throw new Error(`Firestore personal workspace setup failed (${res.status}): ${res.error || ""}`);
      }
      return {
        workspace: { workspaceId: wsId, name: wsName, ownerUid: uid, ownerEmail: cleanEmail },
        role: "Workspace Admin",
      };
    }

    if (this.db) {
      const row = this.db.prepare("SELECT * FROM workspaces WHERE workspace_id = ?").get(wsId) as any;
      if (row) {
        const mem = this.db
          .prepare("SELECT role FROM workspace_members WHERE workspace_id = ? AND user_uid = ?")
          .get(wsId, uid) as { role?: WorkspaceRole } | undefined;
        return {
          workspace: {
            workspaceId: row.workspace_id,
            name: row.name,
            ownerUid: row.owner_uid,
            ownerEmail: row.owner_email,
          },
          role: mem?.role || "Workspace Admin",
        };
      }

      const now = Date.now();
      const wsName = `${displayName}'s Workspace`.slice(0, 120);
      this.db
        .prepare("INSERT OR IGNORE INTO workspaces (workspace_id, name, owner_uid, owner_email, created_at_ms) VALUES (?, ?, ?, ?, ?)")
        .run(wsId, wsName, uid, cleanEmail, now);
      this.db
        .prepare(
          "INSERT OR IGNORE INTO workspace_members (workspace_id, user_uid, email, name, role, status, joined_at) VALUES (?, ?, ?, ?, 'Workspace Admin', 'Active', ?)"
        )
        .run(wsId, uid, cleanEmail, displayName.slice(0, 120), now);
      return {
        workspace: { workspaceId: wsId, name: wsName, ownerUid: uid, ownerEmail: cleanEmail },
        role: "Workspace Admin",
      };
    }

    return {
      workspace: { workspaceId: wsId, name: "Workspace", ownerUid: uid, ownerEmail: cleanEmail },
      role: "Workspace Admin",
    };
  }

  async resolveWorkspaceContext(
    uid: string,
    email: string,
    requestedWorkspaceId?: string,
    idToken?: string
  ): Promise<{ workspace: WorkspaceRecord; role: WorkspaceRole } | null> {
    if (!requestedWorkspaceId) {
      return this.ensurePersonalWorkspace(uid, email, idToken);
    }

    const cleanWsId = requestedWorkspaceId.trim();
    if (!cleanWsId) return this.ensurePersonalWorkspace(uid, email, idToken);

    if (this.useFs(idToken)) {
      const memDoc = await this.fsClient!.getDoc(`workspaces/${cleanWsId}/members/${uid}`, idToken!);
      if (!memDoc.exists || !memDoc.data) return null;
      const wsDoc = await this.fsClient!.getDoc(`workspaces/${cleanWsId}`, idToken!);
      if (!wsDoc.exists || !wsDoc.data) return null;
      return {
        workspace: {
          workspaceId: String(wsDoc.data.workspaceId || cleanWsId),
          name: String(wsDoc.data.name || "Shared Workspace"),
          ownerUid: String(wsDoc.data.ownerUid || ""),
          ownerEmail: String(wsDoc.data.ownerEmail || ""),
        },
        role: (memDoc.data.role as WorkspaceRole) || "Copywriter",
      };
    }

    if (this.db) {
      const mem = this.db
        .prepare("SELECT role FROM workspace_members WHERE workspace_id = ? AND user_uid = ?")
        .get(cleanWsId, uid) as { role?: WorkspaceRole } | undefined;
      if (!mem?.role) return null;
      const ws = this.db.prepare("SELECT * FROM workspaces WHERE workspace_id = ?").get(cleanWsId) as any;
      if (!ws) return null;
      return {
        workspace: {
          workspaceId: ws.workspace_id,
          name: ws.name,
          ownerUid: ws.owner_uid,
          ownerEmail: ws.owner_email,
        },
        role: mem.role,
      };
    }

    return null;
  }

  async getWorkspaceSnapshot(
    uid: string,
    email: string,
    requestedWorkspaceId: string | undefined,
    idToken?: string
  ): Promise<{
    activeWorkspace: WorkspaceRecord;
    currentRole: WorkspaceRole;
    workspaces: Array<{ workspaceId: string; name: string; role: WorkspaceRole }>;
    members: WorkspaceMemberRecord[];
    outgoingInvites: WorkspaceInviteRecord[];
    incomingInvites: WorkspaceInviteRecord[];
  } | null> {
    const personal = await this.ensurePersonalWorkspace(uid, email, idToken);
    const activeCtx = requestedWorkspaceId
      ? await this.resolveWorkspaceContext(uid, email, requestedWorkspaceId, idToken)
      : personal;
    if (!activeCtx) return null;

    const cleanEmail = email.trim().toLowerCase();

    if (this.useFs(idToken)) {
      const indexDocs = await this.fsClient!.listDocs(`users/${uid}/workspaceMemberships`, idToken!, 50);
      const workspacesList: Array<{ workspaceId: string; name: string; role: WorkspaceRole }> = [];
      for (const idx of indexDocs) {
        const wsId = String(idx.data.workspaceId || idx.id);
        const authoritativeMember = await this.fsClient!.getDoc(`workspaces/${wsId}/members/${uid}`, idToken!);
        if (authoritativeMember.exists && authoritativeMember.data) {
          workspacesList.push({
            workspaceId: wsId,
            name: String(idx.data.workspaceName || wsId),
            role: authoritativeMember.data.role as WorkspaceRole,
          });
        }
      }
      if (!workspacesList.some((w) => w.workspaceId === activeCtx.workspace.workspaceId)) {
        workspacesList.push({
          workspaceId: activeCtx.workspace.workspaceId,
          name: activeCtx.workspace.name,
          role: activeCtx.role,
        });
      }

      const memberDocs = await this.fsClient!.listDocs(
        `workspaces/${activeCtx.workspace.workspaceId}/members`,
        idToken!,
        100
      );
      const members: WorkspaceMemberRecord[] = memberDocs.map((d) => ({
        workspaceId: activeCtx.workspace.workspaceId,
        userId: String(d.data.userId || d.id),
        email: String(d.data.email || ""),
        name: String(d.data.name || ""),
        role: (d.data.role as WorkspaceRole) || "Copywriter",
        status: "Active",
        joinedAt: Number(d.data.joinedAt || 0),
        inviteId: d.data.inviteId ? String(d.data.inviteId) : undefined,
      }));

      let outgoingInvites: WorkspaceInviteRecord[] = [];
      try {
        const outDocs = await this.fsClient!.runQuery(
          "workspaceInvites",
          [{ fieldPath: "invitedByUid", op: "EQUAL", value: uid }],
          idToken!,
          100
        );
        outgoingInvites = outDocs
          .map((d) => ({
            inviteId: String(d.data.inviteId || d.id),
            workspaceId: String(d.data.workspaceId || ""),
            workspaceName: String(d.data.workspaceName || ""),
            email: String(d.data.email || ""),
            role: (d.data.role as WorkspaceRole) || "Copywriter",
            invitedByUid: String(d.data.invitedByUid || ""),
            invitedByEmail: String(d.data.invitedByEmail || ""),
            status: (d.data.status || "pending") as WorkspaceInviteRecord["status"],
            acceptedByUid: d.data.acceptedByUid ? String(d.data.acceptedByUid) : undefined,
            createdAtMs: Number(d.data.createdAtMs || 0),
          }))
          .filter((inv) => inv.workspaceId === activeCtx.workspace.workspaceId)
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
      } catch {
        outgoingInvites = [];
      }

      let incomingInvites: WorkspaceInviteRecord[] = [];
      try {
        const inDocs = await this.fsClient!.runQuery(
          "workspaceInvites",
          [
            { fieldPath: "email", op: "EQUAL", value: cleanEmail },
            { fieldPath: "status", op: "EQUAL", value: "pending" },
          ],
          idToken!,
          50
        );
        incomingInvites = inDocs.map((d) => ({
          inviteId: String(d.data.inviteId || d.id),
          workspaceId: String(d.data.workspaceId || ""),
          workspaceName: String(d.data.workspaceName || ""),
          email: String(d.data.email || ""),
          role: (d.data.role as WorkspaceRole) || "Copywriter",
          invitedByUid: String(d.data.invitedByUid || ""),
          invitedByEmail: String(d.data.invitedByEmail || ""),
          status: "pending",
          createdAtMs: Number(d.data.createdAtMs || 0),
        }));
      } catch {
        incomingInvites = [];
      }

      return {
        activeWorkspace: activeCtx.workspace,
        currentRole: activeCtx.role,
        workspaces: workspacesList,
        members,
        outgoingInvites,
        incomingInvites,
      };
    }

    if (this.db) {
      const memRows = this.db
        .prepare(
          `SELECT w.workspace_id AS workspaceId, w.name, m.role
           FROM workspace_members m
           JOIN workspaces w ON w.workspace_id = m.workspace_id
           WHERE m.user_uid = ?`
        )
        .all(uid) as Array<{ workspaceId: string; name: string; role: WorkspaceRole }>;

      const membersRows = this.db
        .prepare("SELECT * FROM workspace_members WHERE workspace_id = ? ORDER BY joined_at ASC")
        .all(activeCtx.workspace.workspaceId) as Array<any>;
      const members: WorkspaceMemberRecord[] = membersRows.map((r) => ({
        workspaceId: r.workspace_id,
        userId: r.user_uid,
        email: r.email,
        name: r.name,
        role: r.role as WorkspaceRole,
        status: "Active",
        joinedAt: Number(r.joined_at),
        inviteId: r.invite_id || undefined,
      }));

      const outRows = this.db
        .prepare("SELECT * FROM workspace_invites WHERE workspace_id = ? ORDER BY created_at_ms DESC")
        .all(activeCtx.workspace.workspaceId) as Array<any>;
      const outgoingInvites: WorkspaceInviteRecord[] = outRows.map((r) => ({
        inviteId: r.invite_id,
        workspaceId: r.workspace_id,
        workspaceName: r.workspace_name,
        email: r.email,
        role: r.role as WorkspaceRole,
        invitedByUid: r.invited_by_uid,
        invitedByEmail: r.invited_by_email,
        status: r.status,
        acceptedByUid: r.accepted_by_uid || undefined,
        createdAtMs: Number(r.created_at_ms),
      }));

      const inRows = this.db
        .prepare("SELECT * FROM workspace_invites WHERE email = ? AND status = 'pending' ORDER BY created_at_ms DESC")
        .all(cleanEmail) as Array<any>;
      const incomingInvites: WorkspaceInviteRecord[] = inRows.map((r) => ({
        inviteId: r.invite_id,
        workspaceId: r.workspace_id,
        workspaceName: r.workspace_name,
        email: r.email,
        role: r.role as WorkspaceRole,
        invitedByUid: r.invited_by_uid,
        invitedByEmail: r.invited_by_email,
        status: "pending",
        createdAtMs: Number(r.created_at_ms),
      }));

      return {
        activeWorkspace: activeCtx.workspace,
        currentRole: activeCtx.role,
        workspaces: memRows,
        members,
        outgoingInvites,
        incomingInvites,
      };
    }

    return {
      activeWorkspace: activeCtx.workspace,
      currentRole: activeCtx.role,
      workspaces: [{ workspaceId: activeCtx.workspace.workspaceId, name: activeCtx.workspace.name, role: activeCtx.role }],
      members: [],
      outgoingInvites: [],
      incomingInvites: [],
    };
  }

  async createWorkspace(
    uid: string,
    email: string,
    name: string,
    idToken?: string
  ): Promise<WorkspaceRecord> {
    const cleanName = name.trim().slice(0, 120);
    const cleanEmail = email.trim().toLowerCase().slice(0, 320);
    const wsId = `ws_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const now = Date.now();
    const displayName = (cleanEmail.split("@")[0] || "Owner").slice(0, 120);

    if (this.useFs(idToken)) {
      const writes = [
        this.fsClient!.buildUpsertWrite(
          `workspaces/${wsId}`,
          { workspaceId: wsId, name: cleanName, ownerUid: uid, ownerEmail: cleanEmail },
          { isCreate: true, currentDocument: { exists: false } }
        ),
        this.fsClient!.buildUpsertWrite(
          `workspaces/${wsId}/members/${uid}`,
          {
            workspaceId: wsId,
            userId: uid,
            email: cleanEmail,
            name: displayName,
            role: "Workspace Admin",
            status: "Active",
            joinedAt: now,
          },
          { isCreate: true, currentDocument: { exists: false } }
        ),
        this.fsClient!.buildUpsertWrite(
          `users/${uid}/workspaceMemberships/${wsId}`,
          {
            userId: uid,
            workspaceId: wsId,
            workspaceName: cleanName,
            role: "Workspace Admin",
            joinedAt: now,
          },
          { isCreate: true, currentDocument: { exists: false } }
        ),
      ];
      const res = await this.fsClient!.commitWrites(writes, idToken!);
      if (!res.ok) throw new Error(`Firestore create workspace failed (${res.status}): ${res.error || ""}`);
      return { workspaceId: wsId, name: cleanName, ownerUid: uid, ownerEmail: cleanEmail };
    }

    if (this.db) {
      this.db
        .prepare("INSERT INTO workspaces (workspace_id, name, owner_uid, owner_email, created_at_ms) VALUES (?, ?, ?, ?, ?)")
        .run(wsId, cleanName, uid, cleanEmail, now);
      this.db
        .prepare(
          "INSERT INTO workspace_members (workspace_id, user_uid, email, name, role, status, joined_at) VALUES (?, ?, ?, ?, 'Workspace Admin', 'Active', ?)"
        )
        .run(wsId, uid, cleanEmail, displayName, now);
    }

    return { workspaceId: wsId, name: cleanName, ownerUid: uid, ownerEmail: cleanEmail };
  }

  async createWorkspaceInvite(
    adminUid: string,
    adminEmail: string,
    workspace: WorkspaceRecord,
    targetEmail: string,
    role: WorkspaceRole,
    idToken?: string
  ): Promise<WorkspaceInviteRecord> {
    const cleanTarget = targetEmail.trim().toLowerCase().slice(0, 320);
    const inviteId = `inv_${Date.now()}_${crypto.randomBytes(5).toString("hex")}`;
    const now = Date.now();
    const record: WorkspaceInviteRecord = {
      inviteId,
      workspaceId: workspace.workspaceId,
      workspaceName: workspace.name.slice(0, 120),
      email: cleanTarget,
      role,
      invitedByUid: adminUid,
      invitedByEmail: adminEmail.trim().toLowerCase().slice(0, 320),
      status: "pending",
      createdAtMs: now,
    };

    if (this.useFs(idToken)) {
      const write = this.fsClient!.buildUpsertWrite(
        `workspaceInvites/${inviteId}`,
        {
          inviteId: record.inviteId,
          workspaceId: record.workspaceId,
          workspaceName: record.workspaceName,
          email: record.email,
          role: record.role,
          invitedByUid: record.invitedByUid,
          invitedByEmail: record.invitedByEmail,
          status: "pending",
          createdAtMs: record.createdAtMs,
        },
        { isCreate: true, currentDocument: { exists: false } }
      );
      const res = await this.fsClient!.commitWrites([write], idToken!);
      if (!res.ok) throw new Error(`Firestore invite create failed (${res.status}): ${res.error || ""}`);
      return record;
    }

    if (this.db) {
      this.db
        .prepare(
          `INSERT INTO workspace_invites
          (invite_id, workspace_id, workspace_name, email, role, invited_by_uid, invited_by_email, status, created_at_ms)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
        )
        .run(
          record.inviteId,
          record.workspaceId,
          record.workspaceName,
          record.email,
          record.role,
          record.invitedByUid,
          record.invitedByEmail,
          record.createdAtMs
        );
    }

    return record;
  }

  async acceptWorkspaceInvite(
    uid: string,
    email: string,
    inviteId: string,
    idToken?: string,
    sigVerify?: { sig: string; secret: string }
  ): Promise<{ ok: boolean; statusCode: number; error?: string; invite?: WorkspaceInviteRecord }> {
    const cleanEmail = email.trim().toLowerCase();
    const displayName = (cleanEmail.split("@")[0] || "Member").slice(0, 120);
    const now = Date.now();

    if (this.useFs(idToken)) {
      const invDoc = await this.fsClient!.getDoc(`workspaceInvites/${inviteId}`, idToken!);
      if (!invDoc.exists || !invDoc.data) {
        return { ok: false, statusCode: 404, error: "Invitation not found." };
      }
      const inv = invDoc.data;
      if (String(inv.email || "").toLowerCase() !== cleanEmail) {
        return {
          ok: false,
          statusCode: 403,
          error: "This invitation is addressed to a different email account.",
        };
      }
      if (sigVerify && !verifyInviteToken(inviteId, String(inv.workspaceId || ""), cleanEmail, sigVerify.sig, sigVerify.secret)) {
        return { ok: false, statusCode: 403, error: "Invalid invitation signature." };
      }
      if (inv.status !== "pending") {
        return { ok: false, statusCode: 409, error: `Invitation is already ${inv.status}.` };
      }
      const wsId = String(inv.workspaceId);
      const wsName = String(inv.workspaceName || "Shared Workspace");
      const role = inv.role as WorkspaceRole;

      const writes = [
        this.fsClient!.buildPatchWrite(
          `workspaceInvites/${inviteId}`,
          { status: "accepted", acceptedByUid: uid },
          { updateTime: invDoc.updateTime }
        ),
        this.fsClient!.buildUpsertWrite(
          `workspaces/${wsId}/members/${uid}`,
          {
            workspaceId: wsId,
            userId: uid,
            email: cleanEmail,
            name: displayName,
            role,
            status: "Active",
            joinedAt: now,
            inviteId,
          },
          { isCreate: true, currentDocument: { exists: false } }
        ),
        this.fsClient!.buildUpsertWrite(
          `users/${uid}/workspaceMemberships/${wsId}`,
          {
            userId: uid,
            workspaceId: wsId,
            workspaceName: wsName,
            role,
            joinedAt: now,
          },
          { isCreate: true, currentDocument: { exists: false } }
        ),
      ];
      const res = await this.fsClient!.commitWrites(writes, idToken!);
      if (!res.ok) {
        return { ok: false, statusCode: res.status || 400, error: res.error || "Failed to accept invitation." };
      }
      return {
        ok: true,
        statusCode: 200,
        invite: {
          inviteId,
          workspaceId: wsId,
          workspaceName: wsName,
          email: cleanEmail,
          role,
          invitedByUid: String(inv.invitedByUid || ""),
          invitedByEmail: String(inv.invitedByEmail || ""),
          status: "accepted",
          acceptedByUid: uid,
          createdAtMs: Number(inv.createdAtMs || 0),
        },
      };
    }

    if (this.db) {
      const inv = this.db.prepare("SELECT * FROM workspace_invites WHERE invite_id = ?").get(inviteId) as any;
      if (!inv) return { ok: false, statusCode: 404, error: "Invitation not found." };
      if (String(inv.email).toLowerCase() !== cleanEmail) {
        return {
          ok: false,
          statusCode: 403,
          error: "This invitation is addressed to a different email account.",
        };
      }
      if (sigVerify && !verifyInviteToken(inviteId, String(inv.workspace_id || ""), cleanEmail, sigVerify.sig, sigVerify.secret)) {
        return { ok: false, statusCode: 403, error: "Invalid invitation signature." };
      }
      if (inv.status !== "pending") {
        return { ok: false, statusCode: 409, error: `Invitation is already ${inv.status}.` };
      }
      this.db
        .prepare("UPDATE workspace_invites SET status = 'accepted', accepted_by_uid = ? WHERE invite_id = ?")
        .run(uid, inviteId);
      this.db
        .prepare(
          `INSERT OR REPLACE INTO workspace_members (workspace_id, user_uid, email, name, role, status, joined_at, invite_id)
           VALUES (?, ?, ?, ?, ?, 'Active', ?, ?)`
        )
        .run(inv.workspace_id, uid, cleanEmail, displayName, inv.role, now, inviteId);
      return {
        ok: true,
        statusCode: 200,
        invite: {
          inviteId,
          workspaceId: inv.workspace_id,
          workspaceName: inv.workspace_name,
          email: cleanEmail,
          role: inv.role as WorkspaceRole,
          invitedByUid: inv.invited_by_uid,
          invitedByEmail: inv.invited_by_email,
          status: "accepted",
          acceptedByUid: uid,
          createdAtMs: Number(inv.created_at_ms),
        },
      };
    }

    return { ok: false, statusCode: 500, error: "Workspace store unavailable." };
  }

  async revokeWorkspaceInvite(
    workspaceId: string,
    inviteId: string,
    idToken?: string
  ): Promise<{ ok: boolean; statusCode: number; error?: string }> {
    if (this.useFs(idToken)) {
      const invDoc = await this.fsClient!.getDoc(`workspaceInvites/${inviteId}`, idToken!);
      if (!invDoc.exists || !invDoc.data) return { ok: false, statusCode: 404, error: "Invite not found." };
      if (invDoc.data.workspaceId !== workspaceId) return { ok: false, statusCode: 403, error: "Workspace mismatch." };
      if (invDoc.data.status !== "pending") {
        return { ok: false, statusCode: 409, error: `Invite is already ${invDoc.data.status}.` };
      }
      const res = await this.fsClient!.commitWrites(
        [
          this.fsClient!.buildPatchWrite(
            `workspaceInvites/${inviteId}`,
            { status: "revoked" },
            { updateTime: invDoc.updateTime }
          ),
        ],
        idToken!
      );
      if (!res.ok) return { ok: false, statusCode: res.status || 400, error: res.error };
      return { ok: true, statusCode: 200 };
    }

    if (this.db) {
      const info = this.db
        .prepare("UPDATE workspace_invites SET status = 'revoked' WHERE invite_id = ? AND workspace_id = ? AND status = 'pending'")
        .run(inviteId, workspaceId);
      if (info.changes === 0) return { ok: false, statusCode: 404, error: "Pending invite not found." };
      return { ok: true, statusCode: 200 };
    }

    return { ok: false, statusCode: 500, error: "Workspace store unavailable." };
  }

  async updateMemberRole(
    workspaceId: string,
    targetUid: string,
    role: WorkspaceRole,
    idToken?: string
  ): Promise<{ ok: boolean; statusCode: number; error?: string }> {
    if (this.useFs(idToken)) {
      const wsDoc = await this.fsClient!.getDoc(`workspaces/${workspaceId}`, idToken!);
      if (wsDoc.exists && wsDoc.data?.ownerUid === targetUid && role !== "Workspace Admin") {
        return { ok: false, statusCode: 400, error: "Cannot demote the workspace owner." };
      }
      const relPath = `workspaces/${workspaceId}/members/${targetUid}`;
      const doc = await this.fsClient!.getDoc(relPath, idToken!);
      if (!doc.exists) return { ok: false, statusCode: 404, error: "Workspace member not found." };
      const res = await this.fsClient!.commitWrites(
        [this.fsClient!.buildPatchWrite(relPath, { role }, { updateTime: doc.updateTime })],
        idToken!
      );
      if (!res.ok) return { ok: false, statusCode: res.status || 400, error: res.error };
      return { ok: true, statusCode: 200 };
    }

    if (this.db) {
      const ws = this.db.prepare("SELECT owner_uid FROM workspaces WHERE workspace_id = ?").get(workspaceId) as any;
      if (ws && ws.owner_uid === targetUid && role !== "Workspace Admin") {
        return { ok: false, statusCode: 400, error: "Cannot demote the workspace owner." };
      }
      const info = this.db
        .prepare("UPDATE workspace_members SET role = ? WHERE workspace_id = ? AND user_uid = ?")
        .run(role, workspaceId, targetUid);
      if (info.changes === 0) return { ok: false, statusCode: 404, error: "Workspace member not found." };
      return { ok: true, statusCode: 200 };
    }

    return { ok: false, statusCode: 500, error: "Workspace store unavailable." };
  }

  async removeMember(
    workspaceId: string,
    targetUid: string,
    idToken?: string
  ): Promise<{ ok: boolean; statusCode: number; error?: string }> {
    if (this.useFs(idToken)) {
      const wsDoc = await this.fsClient!.getDoc(`workspaces/${workspaceId}`, idToken!);
      if (wsDoc.exists && wsDoc.data?.ownerUid === targetUid) {
        return { ok: false, statusCode: 400, error: "Cannot remove the workspace owner." };
      }
      const relPath = `workspaces/${workspaceId}/members/${targetUid}`;
      const doc = await this.fsClient!.getDoc(relPath, idToken!);
      if (!doc.exists) return { ok: false, statusCode: 404, error: "Member not found." };
      const res = await this.fsClient!.commitWrites([this.fsClient!.buildDeleteWrite(relPath)], idToken!);
      if (!res.ok) return { ok: false, statusCode: res.status || 400, error: res.error };
      return { ok: true, statusCode: 200 };
    }

    if (this.db) {
      const ws = this.db.prepare("SELECT owner_uid FROM workspaces WHERE workspace_id = ?").get(workspaceId) as any;
      if (ws && ws.owner_uid === targetUid) {
        return { ok: false, statusCode: 400, error: "Cannot remove the workspace owner." };
      }
      const info = this.db
        .prepare("DELETE FROM workspace_members WHERE workspace_id = ? AND user_uid = ?")
        .run(workspaceId, targetUid);
      if (info.changes === 0) return { ok: false, statusCode: 404, error: "Member not found." };
      return { ok: true, statusCode: 200 };
    }

    return { ok: false, statusCode: 500, error: "Workspace store unavailable." };
  }
}
