import React, { useState, useEffect, useCallback } from 'react';
import {
  Mail,
  RefreshCw,
  CheckCircle2,
  Clock,
  MessageSquare,
  Send,
  ShieldCheck,
  UserCheck,
  LogOut,
  Info,
  AlertCircle,
  CalendarClock,
  Save,
  Play,
  XCircle,
} from 'lucide-react';
import { Contact } from '../types';
import {
  initGmailAuth,
  subscribeGmailAuth,
  googleGmailSignIn,
  logoutGmail,
  getGmailAccessToken,
  getFirebaseIdToken,
  getAuthBearerToken,
  getApiAuthHeaders,
  clearGmailAccessToken,
} from '../lib/gmailAuth';
import { GoogleSignInButton } from './GoogleSignInButton';
import { parseApiJson } from '../lib/apiResponse';

export interface FollowUpSequence {
  id: string;
  stepNumber: number;
  delayDays: number;
  subject: string;
  body: string;
  enabled: boolean;
}

export interface GmailReplyRecord {
  email: string;
  subject: string;
  snippet: string;
  repliedAt: number | null;
  threadId?: string;
  campaignId?: string;
  outboundMessageId?: string;
  outboundSentAt?: number;
  reconciled?: boolean;
}

export interface ServerScheduledJob {
  jobId: string;
  jobType: 'followup' | 'campaign';
  sequenceId?: string;
  stepNumber?: number;
  subject: string;
  recipients: Array<{ email: string; [key: string]: unknown }>;
  scheduledAtMs: number;
  status: 'scheduled' | 'running' | 'completed' | 'failed' | 'cancelled';
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  lastError?: string;
  completedAtMs?: number;
  createdAtMs: number;
}

interface Props {
  contacts: Contact[];
  trackedSentCount?: number;
  completedCampaignCount?: number;
  onTriggerFollowUp: (followUpStep: FollowUpSequence, eligibleContacts: Contact[]) => void;
  addToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

const DEFAULT_SEQUENCES: FollowUpSequence[] = [
  {
    id: 'seq_1',
    stepNumber: 1,
    delayDays: 3,
    subject: 'Re: {{subject}} - Quick follow-up',
    body: 'Hi {{name}},\n\nI know inbox space is tight! Just wanted to bring this back to the top of your inbox.\n\nDid you get a chance to review my previous message about {{company}}?\n\nBest regards,',
    enabled: true,
  },
  {
    id: 'seq_2',
    stepNumber: 2,
    delayDays: 7,
    subject: 'Re: {{subject}} - Final thought for {{company}}',
    body: 'Hi {{name}},\n\nI promise this will be my last email! If timing is off right now, no worries at all.\n\nShould I check back with you next quarter?\n\nBest,',
    enabled: false,
  },
];

export const GmailFollowUpManager: React.FC<Props> = ({
  contacts,
  trackedSentCount,
  completedCampaignCount,
  onTriggerFollowUp,
  addToast,
}) => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [sentThreadsCount, setSentThreadsCount] = useState<number | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() => {
    const saved = localStorage.getItem('gmail_last_synced_at');
    return saved ? Number(saved) : null;
  });

  const [repliedEmails, setRepliedEmails] = useState<Record<string, GmailReplyRecord>>({});
  const [unattributedReplies, setUnattributedReplies] = useState<GmailReplyRecord[]>([]);
  const [sequences, setSequences] = useState<FollowUpSequence[]>(DEFAULT_SEQUENCES);
  const [sequencesDirty, setSequencesDirty] = useState(false);
  const [isSavingSequences, setIsSavingSequences] = useState(false);
  const [activeStepTab, setActiveStepTab] = useState<number>(1);

  const [scheduledJobs, setScheduledJobs] = useState<ServerScheduledJob[]>([]);
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [isSchedulingJob, setIsSchedulingJob] = useState(false);
  const [isProcessingDue, setIsProcessingDue] = useState(false);
  const [customScheduledAt, setCustomScheduledAt] = useState('');

  useEffect(() => {
    const unsubAuth = initGmailAuth();
    const unsubSub = subscribeGmailAuth(({ user, accessToken }) => {
      setAuthUserEmail(user?.email || null);
      setIsSignedIn(Boolean(user));
      setHasToken(Boolean(accessToken));
    });
    return () => {
      unsubAuth();
      unsubSub();
    };
  }, []);

  const loadServerState = useCallback(async () => {
    const token = await getAuthBearerToken();
    if (!token) {
      if (trackedSentCount === 0 && (completedCampaignCount ?? 0) === 0) {
        setRepliedEmails({});
      }
      setScheduledJobs([]);
      return;
    }

    setIsLoadingJobs(true);
    try {
      const headers = await getApiAuthHeaders();
      const [threadsRes, repliesRes, seqRes, jobsRes] = await Promise.all([
        fetch('/api/gmail/sent-threads', { headers }),
        fetch('/api/gmail/reconciled-replies', { headers }),
        fetch('/api/follow-ups/sequences', { headers }),
        fetch('/api/follow-ups/jobs', { headers }),
      ]);

      const [parsedThreads, parsedReplies, parsedSeq, parsedJobs] = await Promise.all([
        parseApiJson<{ sentThreadsCount?: number }>(threadsRes),
        parseApiJson<{ replies?: GmailReplyRecord[] }>(repliesRes),
        parseApiJson<{ sequences?: FollowUpSequence[] }>(seqRes),
        parseApiJson<{ jobs?: ServerScheduledJob[] }>(jobsRes),
      ]);

      if (parsedThreads.ok && parsedThreads.data) {
        setSentThreadsCount(Number(parsedThreads.data.sentThreadsCount || 0));
      }

      if (parsedReplies.ok && parsedReplies.data && Array.isArray(parsedReplies.data.replies)) {
        const nextMap: Record<string, GmailReplyRecord> = {};
        for (const r of parsedReplies.data.replies) {
          if (r?.email && r?.threadId) {
            nextMap[r.email.trim().toLowerCase()] = { ...r, reconciled: true };
          }
        }
        setRepliedEmails(nextMap);
      }

      if (
        parsedSeq.ok &&
        parsedSeq.data &&
        Array.isArray(parsedSeq.data.sequences) &&
        parsedSeq.data.sequences.length > 0 &&
        !sequencesDirty
      ) {
        setSequences(parsedSeq.data.sequences);
      }

      if (parsedJobs.ok && parsedJobs.data && Array.isArray(parsedJobs.data.jobs)) {
        setScheduledJobs(parsedJobs.data.jobs);
      }
    } catch {
      // Ignore silent background load errors
    } finally {
      setIsLoadingJobs(false);
    }
  }, [trackedSentCount, completedCampaignCount, sequencesDirty]);

  useEffect(() => {
    void loadServerState();
  }, [loadServerState, isSignedIn, hasToken]);

  // Poll scheduled jobs while any job is active or waiting
  useEffect(() => {
    const hasPending = scheduledJobs.some((j) => j.status === 'scheduled' || j.status === 'running');
    if (!hasPending || !isSignedIn) return;
    const timer = setInterval(() => {
      void loadServerState();
    }, 15000);
    return () => clearInterval(timer);
  }, [scheduledJobs, isSignedIn, loadServerState]);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const res = await googleGmailSignIn();
      if (res) {
        addToast(`Connected Gmail as ${res.user.email}`, 'success');
      }
    } catch (err: any) {
      addToast(err?.message || 'Google sign-in failed or was cancelled.', 'error');
    } finally {
      setIsSigningIn(false);
    }
  };

  // Sync Gmail Inbox to detect verified replies matching tracked outbound threads only
  const handleSyncGmailInbox = async () => {
    const token = await getGmailAccessToken();
    if (!token) {
      addToast('Please connect Gmail in-session to scan your inbox for replies.', 'warning');
      return;
    }

    setIsSyncing(true);
    try {
      const firebaseIdToken = await getFirebaseIdToken();
      const baseHeaders = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const response = await fetch('/api/gmail/sync-replies', {
        method: 'POST',
        headers: {
          ...baseHeaders,
          Authorization: `Bearer ${token}`,
          ...(firebaseIdToken ? { 'X-Firebase-Id-Token': firebaseIdToken } : {}),
        },
        body: JSON.stringify({
          knownContacts: contacts.map((c) => c.email),
        }),
      });

      const parsed = await parseApiJson(response, 'Failed to sync Gmail inbox.');
      const data = parsed.data || {};

      if (response.status === 401) {
        clearGmailAccessToken();
        addToast(
          parsed.errorMessage || data.error || 'Gmail session expired. Please reconnect Gmail.',
          'warning'
        );
        return;
      }

      if (!parsed.ok) {
        throw new Error(parsed.errorMessage || data.error || 'Failed to sync Gmail inbox.');
      }

      const threadsOnServer = Number(data?.sentThreadsCount ?? 0);
      setSentThreadsCount(threadsOnServer);
      const validThreadIdSet = new Set<string>(
        Array.isArray(data?.sentThreadIds) ? data.sentThreadIds.map(String) : []
      );

      const now = Date.now();
      setLastSyncedAt(now);
      localStorage.setItem('gmail_last_synced_at', String(now));

      if (threadsOnServer === 0) {
        setRepliedEmails({});
        setUnattributedReplies([]);
        addToast(
          'No tracked outbound threads found yet. Replies are recorded only when matched to sent campaign threads.',
          'info'
        );
        return;
      }

      if (Array.isArray(data.unattributedReplies)) {
        setUnattributedReplies(
          data.unattributedReplies.map((r: GmailReplyRecord) => ({ ...r, reconciled: false }))
        );
      } else {
        setUnattributedReplies([]);
      }

      if (data.newReplies && Array.isArray(data.newReplies)) {
        const reconciled: Record<string, GmailReplyRecord> = {};
        for (const [key, prevRec] of Object.entries(repliedEmails) as [string, GmailReplyRecord][]) {
          if (prevRec?.threadId && validThreadIdSet.has(String(prevRec.threadId))) {
            reconciled[key] = prevRec;
          }
        }
        let newCount = 0;
        data.newReplies.forEach((r: GmailReplyRecord) => {
          if (!r?.threadId || !validThreadIdSet.has(String(r.threadId))) return;
          const norm = r.email.trim().toLowerCase();
          if (!reconciled[norm]) {
            newCount++;
          }
          reconciled[norm] = { ...r, reconciled: true };
        });

        setRepliedEmails(reconciled);
        addToast(
          `Synced live Gmail inbox across ${threadsOnServer} outbound thread(s): ${Object.keys(reconciled).length} reconciled repl${Object.keys(reconciled).length === 1 ? 'y' : 'ies'} (${newCount} new).`,
          'success'
        );
      } else {
        addToast('Gmail Inbox synced! All reconciled thread replies are up to date.', 'info');
      }
    } catch (err: any) {
      console.error('Gmail sync error:', err);
      addToast(err?.message || 'Failed to sync Gmail inbox.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleToggleSequence = (id: string) => {
    setSequencesDirty(true);
    setSequences((prev) =>
      prev.map((seq) => (seq.id === id ? { ...seq, enabled: !seq.enabled } : seq))
    );
  };

  const handleUpdateSequence = (id: string, field: keyof FollowUpSequence, value: any) => {
    setSequencesDirty(true);
    setSequences((prev) =>
      prev.map((seq) => (seq.id === id ? { ...seq, [field]: value } : seq))
    );
  };

  const handleSaveSequences = async () => {
    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to save follow-up sequences to the server.', 'warning');
      return;
    }
    setIsSavingSequences(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/follow-ups/sequences', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ sequences }),
      });
      const parsed = await parseApiJson<{ sequences?: FollowUpSequence[]; error?: string }>(
        res,
        'Failed to save follow-up sequences.'
      );
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to save sequences.', 'error');
        return;
      }
      if (Array.isArray(parsed.data?.sequences)) {
        setSequences(parsed.data.sequences);
      }
      setSequencesDirty(false);
      addToast('Follow-up sequences saved to backend database.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to save follow-up sequences.', 'error');
    } finally {
      setIsSavingSequences(false);
    }
  };

  const activeSequence = sequences.find((s) => s.stepNumber === activeStepTab) || sequences[0];
  const repliedSet = new Set(Object.keys(repliedEmails).map((e) => e.toLowerCase()));

  const eligibleForFollowUp = contacts.filter((c) => {
    const norm = c.email?.trim().toLowerCase();
    return norm && !repliedSet.has(norm);
  });

  const repliedContactsCount = contacts.filter((c) => {
    const norm = c.email?.trim().toLowerCase();
    return norm && repliedSet.has(norm);
  }).length;

  const handleScheduleServerFollowUp = async () => {
    if (!activeSequence || !activeSequence.enabled) {
      addToast('Please enable this follow-up step sequence before scheduling.', 'warning');
      return;
    }
    if (eligibleForFollowUp.length === 0) {
      addToast('No eligible recipients found. All contacts have either replied or list is empty.', 'info');
      return;
    }
    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to schedule server-side follow-ups.', 'warning');
      return;
    }

    let scheduledAtMs: number | undefined;
    if (customScheduledAt) {
      const parsedMs = new Date(customScheduledAt).getTime();
      if (!Number.isFinite(parsedMs)) {
        addToast('Enter a valid schedule date and time.', 'warning');
        return;
      }
      scheduledAtMs = parsedMs;
    }

    setIsSchedulingJob(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/follow-ups/schedule', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jobType: 'followup',
          sequenceId: activeSequence.id,
          stepNumber: activeSequence.stepNumber,
          subject: activeSequence.subject,
          body: activeSequence.body,
          recipients: eligibleForFollowUp,
          ...(scheduledAtMs ? { scheduledAtMs } : { delayDays: activeSequence.delayDays }),
        }),
      });
      const parsed = await parseApiJson<{
        job?: ServerScheduledJob;
        excludedRepliersCount?: number;
        excludedSuppressedCount?: number;
        error?: string;
      }>(res, 'Failed to schedule server-side follow-up.');

      if (!parsed.ok || !parsed.data?.job) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to schedule follow-up.', 'error');
        return;
      }

      const job = parsed.data.job;
      setScheduledJobs((prev) => [job, ...prev]);
      setCustomScheduledAt('');
      addToast(
        `Scheduled server-side Follow-up Step #${activeSequence.stepNumber} for ${job.recipients.length} recipient(s) at ${new Date(
          job.scheduledAtMs
        ).toLocaleString()} (runs unattended via SMTP).`,
        'success'
      );
    } catch (err: any) {
      addToast(err?.message || 'Network error scheduling follow-up.', 'error');
    } finally {
      setIsSchedulingJob(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/follow-ups/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
        headers,
      });
      const parsed = await parseApiJson<{ error?: string }>(res, 'Failed to cancel scheduled job.');
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to cancel scheduled job.', 'error');
        return;
      }
      setScheduledJobs((prev) =>
        prev.map((j) => (j.jobId === jobId ? { ...j, status: 'cancelled' } : j))
      );
      addToast('Cancelled scheduled dispatch job.', 'info');
    } catch (err: any) {
      addToast(err?.message || 'Failed to cancel scheduled job.', 'error');
    }
  };

  const handleProcessDueNow = async () => {
    setIsProcessingDue(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/follow-ups/process-due', {
        method: 'POST',
        headers,
      });
      const parsed = await parseApiJson<{ processedCount?: number; error?: string }>(
        res,
        'Failed to run due dispatch jobs.'
      );
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to run due jobs.', 'error');
        return;
      }
      await loadServerState();
      const count = Number(parsed.data?.processedCount || 0);
      addToast(
        count > 0
          ? `Server worker processed ${count} due dispatch job(s).`
          : 'No scheduled jobs are currently due.',
        count > 0 ? 'success' : 'info'
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to process due jobs.', 'error');
    } finally {
      setIsProcessingDue(false);
    }
  };

  const handleStageManualFollowUp = () => {
    if (!activeSequence || !activeSequence.enabled) {
      addToast('Please enable this follow-up step sequence before staging.', 'warning');
      return;
    }
    if (eligibleForFollowUp.length === 0) {
      addToast('No eligible recipients found. All contacts have either replied or list is empty.', 'info');
      return;
    }
    onTriggerFollowUp(activeSequence, eligibleForFollowUp);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900 rounded-xl text-red-600 dark:text-red-400 shrink-0">
            <Mail className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
              Gmail Reply Sync &amp; Server-Side Scheduled Follow-Ups
              <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> Reply-Guard &amp; Backend Queue Active
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
              Persists follow-up sequences and reconciled replies on the server, executing scheduled dispatches via SMTP without requiring an open browser tab.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {!hasToken ? (
            <GoogleSignInButton onClick={handleGoogleSignIn} loading={isSigningIn} label="Connect Gmail" />
          ) : (
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
              <span className="font-medium truncate max-w-[160px]">{authUserEmail || 'Gmail Connected'}</span>
              <button
                type="button"
                onClick={() => logoutGmail()}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                title="Sign out of Google"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleSyncGmailInbox}
            disabled={isSyncing}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl shadow-2xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing Gmail Inbox...' : 'Check Gmail Inbox for Replies'}
          </button>
        </div>
      </div>

      {/* Sync Status Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/50 p-3.5 rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <UserCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <div className="text-xs font-bold text-emerald-950 dark:text-emerald-200">Reconciled Thread Replies</div>
              <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">Persisted &amp; matched to outbound sends</div>
            </div>
          </div>
          <span className="text-2xl font-black text-emerald-900 dark:text-emerald-200 font-mono tabular-nums">
            {Object.keys(repliedEmails).length}
          </span>
        </div>

        <div className="bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/50 p-3.5 rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Clock className="w-5 h-5 text-indigo-600 shrink-0" />
            <div>
              <div className="text-xs font-bold text-indigo-950 dark:text-indigo-200">Non-Repliers Pending</div>
              <div className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80">Eligible for follow-up stage</div>
            </div>
          </div>
          <span className="text-2xl font-black text-indigo-900 dark:text-indigo-200 font-mono tabular-nums">
            {eligibleForFollowUp.length}
          </span>
        </div>

        <div className="bg-gray-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-800 p-3.5 rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="w-5 h-5 text-gray-500 shrink-0" />
            <div>
              <div className="text-xs font-bold text-gray-800 dark:text-slate-200">Tracked Outbound Threads</div>
              <div className="text-[11px] text-gray-500 dark:text-slate-400">
                {lastSyncedAt ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}` : 'Requires Gmail send history'}
              </div>
            </div>
          </div>
          <span className="text-lg font-black text-slate-800 dark:text-white font-mono tabular-nums">
            {sentThreadsCount ?? (trackedSentCount || 0)}
          </span>
        </div>
      </div>

      {/* Main Grid: Replied Inboxes vs Server-Side Scheduled Follow-Up Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Col: Detected Replies Stream */}
        <div className="lg:col-span-5 border border-gray-200 dark:border-slate-800 rounded-xl bg-gray-50/50 dark:bg-slate-800/30 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-gray-200 dark:border-slate-700 pb-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-200 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-red-600" /> Reconciled Reply Log ({Object.keys(repliedEmails).length})
            </h3>
            <span className="text-[10px] text-gray-500 dark:text-slate-400">Server-Persisted</span>
          </div>

          <div className="flex flex-col gap-2.5 max-h-[380px] overflow-y-auto pr-1">
            {Object.keys(repliedEmails).length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-500 dark:text-slate-400 italic">
                No replies matched to tracked outbound threads yet. Send a campaign or Studio pitch first, then click &quot;Check Gmail Inbox for Replies&quot;.
              </div>
            ) : (
              (Object.values(repliedEmails) as GmailReplyRecord[]).map((reply) => (
                <div
                  key={reply.email}
                  className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 rounded-lg p-3 shadow-2xs flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-gray-900 dark:text-white font-mono truncate">{reply.email}</span>
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Verified Reply
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-gray-800 dark:text-slate-200 line-clamp-1">{reply.subject}</div>
                  <p className="text-[11px] text-gray-600 dark:text-slate-300 italic bg-gray-50 dark:bg-slate-800 p-2 rounded border border-gray-100 dark:border-slate-700 line-clamp-2">
                    &quot;{reply.snippet}&quot;
                  </p>
                  <div className="text-[10px] text-gray-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap mt-0.5 font-mono">
                    <span>Campaign: {reply.campaignId || 'studio_direct'}</span>
                    <span>Thread: {reply.threadId ? reply.threadId.slice(0, 12) : 'verified'}</span>
                  </div>
                  <div className="text-[10px] text-gray-400 flex items-center justify-between mt-0.5">
                    <span>
                      {reply.repliedAt
                        ? `Received ${new Date(reply.repliedAt).toLocaleDateString()} ${new Date(reply.repliedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : 'Timestamp unavailable'}
                    </span>
                    <span className="text-red-600 dark:text-red-400 font-bold uppercase tracking-wider">Follow-Up Disarmed</span>
                  </div>
                </div>
              ))
            )}
          </div>

          {unattributedReplies.length > 0 && (
            <div className="mt-2 pt-3 border-t border-gray-200 dark:border-slate-700 flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" /> Unattributed Inbox Matches ({unattributedReplies.length})
                </span>
                <span className="text-[10px] text-gray-500 dark:text-slate-400">Excluded from Metrics</span>
              </div>
              <p className="text-[11px] text-gray-500 dark:text-slate-400 leading-snug">
                Known-contact inbox emails lacking a tracked outbound thread ID. Follow-ups are not auto-disarmed.
              </p>
              <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto pr-1">
                {unattributedReplies.map((item, idx) => (
                  <div
                    key={`${item.email}-${idx}`}
                    className="bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/60 rounded-lg p-2.5 text-[11px] flex flex-col gap-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-gray-800 dark:text-slate-200 truncate">{item.email}</span>
                      <span className="text-[10px] text-amber-800 dark:text-amber-300 font-semibold shrink-0">Unlinked Thread</span>
                    </div>
                    <div className="text-gray-600 dark:text-slate-300 truncate">{item.subject}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Col: Server-Side Scheduled Follow-Up Sequence Builder */}
        <div className="lg:col-span-7 border border-gray-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-3 gap-2 flex-wrap">
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" /> Server-Side Scheduled Follow-Ups
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Persist sequences and queue unattended SMTP follow-up dispatches on the backend.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 bg-gray-100 dark:bg-slate-800 p-1 rounded-lg border border-gray-200 dark:border-slate-700">
                {sequences.map((seq) => (
                  <button
                    key={seq.id}
                    type="button"
                    onClick={() => setActiveStepTab(seq.stepNumber)}
                    className={`px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                      activeStepTab === seq.stepNumber
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                        : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    Step #{seq.stepNumber}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleSaveSequences}
                disabled={isSavingSequences || !sequencesDirty}
                className="px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingSequences ? 'Saving...' : sequencesDirty ? 'Save Sequences' : 'Saved'}
              </button>
            </div>
          </div>

          <div className="bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3.5 py-2.5 text-[11px] text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
            <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Server-side execution:</strong> Scheduled follow-ups run unattended on the server via your configured SMTP mailer, automatically excluding reconciled repliers and suppressed contacts even after you close this tab.
            </span>
          </div>

          {activeSequence && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-indigo-50/50 dark:bg-indigo-950/30 p-3 rounded-lg border border-indigo-100 dark:border-indigo-900">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeSequence.enabled}
                    onChange={() => handleToggleSequence(activeSequence.id)}
                    className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500"
                  />
                  <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                    Enable Follow-Up Step #{activeSequence.stepNumber}
                  </span>
                </label>

                <div className="flex items-center gap-2 text-xs">
                  <span className="text-gray-600 dark:text-slate-300 font-medium">Default wait:</span>
                  <input
                    type="number"
                    min="1"
                    max="30"
                    value={activeSequence.delayDays}
                    onChange={(e) =>
                      handleUpdateSequence(activeSequence.id, 'delayDays', Math.max(1, Number(e.target.value)))
                    }
                    className="w-14 px-2 py-1 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded text-center text-xs font-bold font-mono tabular-nums"
                  />
                  <span className="text-gray-600 dark:text-slate-300 font-medium">days after schedule</span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-gray-700 dark:text-slate-200">Follow-Up Subject Line</label>
                <input
                  type="text"
                  value={activeSequence.subject}
                  onChange={(e) => handleUpdateSequence(activeSequence.id, 'subject', e.target.value)}
                  placeholder="Re: {{subject}} - Quick follow-up"
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-gray-700 dark:text-slate-200">Follow-Up Message Body</label>
                <textarea
                  rows={5}
                  value={activeSequence.body}
                  onChange={(e) => handleUpdateSequence(activeSequence.id, 'body', e.target.value)}
                  placeholder="Hi {{name}},\n\nJust checking in..."
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20 font-sans leading-relaxed"
                />
                <span className="text-[11px] text-gray-500 dark:text-slate-400">
                  Supports variables: <code>{'{{name}}'}</code>, <code>{'{{company}}'}</code>, <code>{'{{subject}}'}</code>
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gray-50 dark:bg-slate-800/40 p-3 rounded-lg border border-gray-200 dark:border-slate-700">
                <div className="flex flex-col gap-0.5">
                  <label className="text-xs font-bold text-gray-700 dark:text-slate-200">
                    Custom Dispatch Window (Optional)
                  </label>
                  <span className="text-[11px] text-gray-500 dark:text-slate-400">
                    Leave blank to schedule {activeSequence.delayDays} day(s) from now.
                  </span>
                </div>
                <input
                  type="datetime-local"
                  value={customScheduledAt}
                  onChange={(e) => setCustomScheduledAt(e.target.value)}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs text-gray-900 dark:text-white"
                />
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-gray-100 dark:border-slate-800 pt-3">
                <div className="text-xs text-gray-600 dark:text-slate-300">
                  Targeting <strong className="text-indigo-700 dark:text-indigo-400">{eligibleForFollowUp.length}</strong> non-repliers ({repliedContactsCount} repliers auto-excluded).
                </div>

                <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={handleStageManualFollowUp}
                    disabled={!activeSequence.enabled || eligibleForFollowUp.length === 0}
                    className="px-3 py-2 border border-gray-300 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-50 text-gray-700 dark:text-slate-200 font-semibold text-xs rounded-lg transition-colors cursor-pointer"
                  >
                    Stage in Composer
                  </button>
                  <button
                    type="button"
                    onClick={handleScheduleServerFollowUp}
                    disabled={isSchedulingJob || !activeSequence.enabled || eligibleForFollowUp.length === 0}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg shadow-2xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {isSchedulingJob
                      ? 'Scheduling...'
                      : `Schedule Server-Side Step #${activeSequence.stepNumber} (${eligibleForFollowUp.length})`}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Server-Side Scheduled Dispatch Queue */}
      <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="bg-gray-50 dark:bg-slate-800/60 px-4 py-3 border-b border-gray-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-200">
              Server-Side Scheduled Dispatch Queue ({scheduledJobs.length})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadServerState()}
              disabled={isLoadingJobs}
              className="px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-gray-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingJobs ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleProcessDueNow}
              disabled={isProcessingDue || !isSignedIn}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {isProcessingDue ? 'Running Due...' : 'Run Due Jobs Now'}
            </button>
          </div>
        </div>

        <div className="divide-y divide-gray-100 dark:divide-slate-800 max-h-[280px] overflow-y-auto">
          {scheduledJobs.length === 0 ? (
            <div className="p-6 text-center text-xs text-gray-500 dark:text-slate-400 italic">
              No server-side scheduled campaigns or follow-up jobs queued yet.
            </div>
          ) : (
            scheduledJobs.map((job) => (
              <div
                key={job.jobId}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded border bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800">
                      {job.jobType === 'campaign'
                        ? 'Campaign'
                        : `Follow-up #${job.stepNumber ?? 1}`}
                    </span>
                    <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                      {job.subject}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-slate-400 font-mono mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>Scheduled: {new Date(job.scheduledAtMs).toLocaleString()}</span>
                    <span>Recipients: {job.recipients.length}</span>
                    {(job.sentCount > 0 || job.failedCount > 0 || job.skippedCount > 0) && (
                      <span>
                        Sent: {job.sentCount} · Failed: {job.failedCount} · Skipped: {job.skippedCount}
                      </span>
                    )}
                  </div>
                  {job.lastError && (
                    <div className="text-[11px] text-red-600 dark:text-red-400 mt-1">{job.lastError}</div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                      job.status === 'completed'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : job.status === 'failed'
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                        : job.status === 'cancelled'
                        ? 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700'
                        : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    }`}
                  >
                    {job.status}
                  </span>

                  {job.status === 'scheduled' && (
                    <button
                      type="button"
                      onClick={() => handleCancelJob(job.jobId)}
                      className="p-1.5 rounded text-gray-400 hover:text-red-600 transition-colors cursor-pointer"
                      title="Cancel scheduled job"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
