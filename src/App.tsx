import React, { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import {
  CampaignHistoryItem,
  Contact,
  EmailTemplate,
  SendResult,
  SuppressedContact,
  SuppressionAuditEntry,
} from './types';
import { AppShell, ToastItem } from './app/AppShell';
import { parseWorkspaceFromHash, WorkspaceId } from './app/workspaces';
import { OverviewPage } from './pages/OverviewPage';
import { ContactsPage, ContactsSubTab } from './pages/ContactsPage';
import { StudioPage } from './pages/StudioPage';
import { InboxFollowUpsPage } from './pages/InboxFollowUpsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { OAuthIntegrationMetadata, WorkspaceSettingsPage } from './pages/WorkspaceSettingsPage';
import { WorkspaceRole } from './components/TeamWorkspaceManager';
import { TemplateGalleryModal } from './components/TemplateGalleryModal';
import { analyzeBodyPlaceholders } from './components/PlaceholderValidator';
import { AITemplateGeneratorModal } from './components/AITemplateGeneratorModal';
import { AIWebsiteBodyWriterModal } from './components/AIWebsiteBodyWriterModal';
import { IvoragraphicaStudioGeneratorModal } from './components/IvoragraphicaStudioGeneratorModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { Button } from './components/ui/Button';
import { EngagementStatsSnapshot } from './lib/analyticsMetrics';
import {
  getActiveWorkspaceId,
  getApiAuthHeaders,
  getAuthBearerToken,
  googleGmailSignIn,
  initGmailAuth,
  logoutGmail,
  setActiveWorkspaceId,
  subscribeGmailAuth,
  syncOAuthConnectionMetadata,
} from './lib/gmailAuth';
import { parseApiJson, parseApiJsonOrThrow } from './lib/apiResponse';

function isEmailSuppressedOrBlacklisted(
  email: string,
  suppressionList: SuppressedContact[],
  blacklist: string
): boolean {
  if (!email) return false;
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return false;

  if (suppressionList.some((s) => s.email.trim().toLowerCase() === cleanEmail)) {
    return true;
  }

  const entries = blacklist
    .split(/[\n,]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  for (const entry of entries) {
    if (entry.startsWith('@')) {
      if (cleanEmail.endsWith(entry)) return true;
    } else if (entry.includes('@')) {
      if (cleanEmail === entry) return true;
    } else {
      const domain = cleanEmail.split('@')[1];
      if (domain === entry || domain?.endsWith('.' + entry)) return true;
    }
  }
  return false;
}

function computeMatchedReplyCount(
  trackedSentCount: number,
  completedCampaignCount: number
): number {
  try {
    const saved = localStorage.getItem('gmail_replied_records');
    if (!saved) return 0;
    const parsed = JSON.parse(saved) as Record<
      string,
      { threadId?: string; reconciled?: boolean; outboundMessageId?: string }
    >;
    if (!parsed || typeof parsed !== 'object') return 0;

    const hasNoRecordedHistory = trackedSentCount === 0 && completedCampaignCount === 0;
    let count = 0;
    for (const rec of Object.values(parsed)) {
      if (!rec || !rec.threadId || rec.reconciled !== true) continue;
      if (hasNoRecordedHistory && !rec.outboundMessageId) continue;
      count++;
    }
    return count;
  } catch {
    return 0;
  }
}

export default function App() {
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceId>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('invite')) {
      return 'settings';
    }
    return parseWorkspaceFromHash();
  });
  const [contactsSubTab, setContactsSubTab] = useState<ContactsSubTab>('list');

  const navigateWorkspace = (id: WorkspaceId) => {
    setActiveWorkspace(id);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${id}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    const onHashChange = () => setActiveWorkspace(parseWorkspaceFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [subjects, setSubjects] = useState<string[]>(() => {
    const saved = localStorage.getItem('draft_subjects');
    if (saved) return JSON.parse(saved);
    const oldSubject = localStorage.getItem('draft_subject');
    return [oldSubject || ''];
  });
  const [isAbTesting, setIsAbTesting] = useState(
    () => localStorage.getItem('draft_isAbTesting') === 'true'
  );
  const [bcc, setBcc] = useState(() => localStorage.getItem('draft_bcc') || '');
  const [body, setBody] = useState(() => localStorage.getItem('draft_body') || '');
  const [includeUnsubscribe, setIncludeUnsubscribe] = useState(
    () => localStorage.getItem('draft_includeUnsubscribe') === 'true'
  );
  const [unsubscribeUrl, setUnsubscribeUrl] = useState(
    () => localStorage.getItem('draft_unsubscribeUrl') || ''
  );
  const [trackClicks, setTrackClicks] = useState(
    () => localStorage.getItem('draft_trackClicks') === 'true'
  );
  const [requestReadReceipt, setRequestReadReceipt] = useState(
    () => localStorage.getItem('draft_requestReadReceipt') === 'true'
  );
  const [scheduledDate, setScheduledDate] = useState(
    () => localStorage.getItem('draft_scheduledDate') || ''
  );
  const [delaySeconds, setDelaySeconds] = useState<number>(0);
  const [warmupMode, setWarmupMode] = useState(
    () => localStorage.getItem('draft_warmupMode') === 'true'
  );
  const [campaignActive, setCampaignActive] = useState<boolean>(
    () => localStorage.getItem('campaign_active') === 'true'
  );
  const [campaignContacts, setCampaignContacts] = useState<Contact[]>(() => {
    const saved = localStorage.getItem('campaign_contacts');
    return saved ? JSON.parse(saved) : [];
  });
  const [campaignIndex, setCampaignIndex] = useState<number>(() => {
    const saved = localStorage.getItem('campaign_index');
    return saved ? parseInt(saved, 10) : 0;
  });
  const [campaignPaused, setCampaignPaused] = useState<boolean>(
    () => localStorage.getItem('campaign_paused') === 'true'
  );
  const [campaignId, setCampaignId] = useState<string>(
    () => localStorage.getItem('campaign_id') || ''
  );

  // Mid-Send Bounce Circuit Breaker States
  const [enableCircuitBreaker, setEnableCircuitBreaker] = useState<boolean>(() => {
    const saved = localStorage.getItem('circuit_breaker_enabled');
    return saved ? saved === 'true' : true;
  });
  const [bounceThresholdPercent, setBounceThresholdPercent] = useState<number>(() => {
    const saved = localStorage.getItem('circuit_breaker_threshold');
    return saved ? Number(saved) : 15;
  });
  const [circuitBreakerTriggered, setCircuitBreakerTriggered] = useState<boolean>(false);
  const [circuitBreakerDetails, setCircuitBreakerDetails] = useState<{
    triggeredAt: number;
    failedCount: number;
    processedCount: number;
    bounceRate: number;
  } | null>(null);
  const [sending, setSending] = useState(
    () => localStorage.getItem('campaign_active') === 'true'
  );
  const [waitingToStart, setWaitingToStart] = useState(() => {
    const savedAt = Number(localStorage.getItem('campaign_scheduled_at') || '0');
    return savedAt > Date.now();
  });
  const [scheduledAtMs, setScheduledAtMs] = useState<number | null>(() => {
    const savedAt = Number(localStorage.getItem('campaign_scheduled_at') || '0');
    return savedAt > Date.now() ? savedAt : null;
  });

  // Auth, OAuth Metadata & Workspace RBAC States
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(null);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [hasGmailToken, setHasGmailToken] = useState<boolean>(false);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [oauthMetadata, setOauthMetadata] = useState<OAuthIntegrationMetadata | null>(null);
  const [activeWorkspaceInfo, setActiveWorkspaceInfo] = useState<{
    workspaceId: string;
    name: string;
    role: WorkspaceRole;
  } | null>(null);
  const [serverScheduledJobsCount, setServerScheduledJobsCount] = useState<number>(0);

  const [results, setResults] = useState<SendResult[] | null>(() => {
    const saved = localStorage.getItem('campaign_results');
    return saved ? JSON.parse(saved) : null;
  });
  const [error, setError] = useState<string | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());
  const [templates, setTemplates] = useState<EmailTemplate[]>(() => {
    const saved = localStorage.getItem('email_templates');
    return saved ? JSON.parse(saved) : [];
  });
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [showTemplateGalleryModal, setShowTemplateGalleryModal] = useState(false);
  const [showAIWebsiteBodyWriterModal, setShowAIWebsiteBodyWriterModal] = useState(false);
  const [showIvoragraphicaModal, setShowIvoragraphicaModal] = useState(false);
  const [showAITemplateModal, setShowAITemplateModal] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [campaignHistory, setCampaignHistory] = useState<CampaignHistoryItem[]>(() => {
    const saved = localStorage.getItem('campaign_history');
    return saved ? JSON.parse(saved) : [];
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const [attachments, setAttachments] = useState<
    { name: string; content: string; type: string }[]
  >([]);
  const [globalVariables, setGlobalVariables] = useState<{ key: string; value: string }[]>([
    { key: 'company_name', value: '' },
  ]);
  const [campaignStartTime, setCampaignStartTime] = useState<number | null>(null);
  const [campaignEndTime, setCampaignEndTime] = useState<number | null>(null);

  // Contacts, Blacklist & Suppression Memory
  const [rawContacts, setRawContacts] = useState<Contact[]>([]);
  const [blacklist, setBlacklist] = useState(
    () => localStorage.getItem('global_blacklist') || ''
  );

  const [suppressionList, setSuppressionList] = useState<SuppressedContact[]>(() => {
    const saved = localStorage.getItem('cross_campaign_suppression_list');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
    }
    return [];
  });

  const [suppressionAuditLog, setSuppressionAuditLog] = useState<SuppressionAuditEntry[]>(() => {
    const saved = localStorage.getItem('suppression_reinstatement_audit');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem('cross_campaign_suppression_list', JSON.stringify(suppressionList));
  }, [suppressionList]);

  useEffect(() => {
    localStorage.setItem(
      'suppression_reinstatement_audit',
      JSON.stringify(suppressionAuditLog)
    );
  }, [suppressionAuditLog]);

  // CSV Mapping Modal States
  const [showMappingModal, setShowMappingModal] = useState(false);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({
    email: '',
    name: '',
    company: '',
    tags: '',
  });
  const [rawParsedData, setRawParsedData] = useState<any[]>([]);

  // Tags & Table States
  const [editingTags, setEditingTags] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState<string>('');
  const [selectedFilterTags, setSelectedFilterTags] = useState<string[]>([]);
  const [tablePage, setTablePage] = useState<number>(1);
  const [filterInvalidOnly, setFilterInvalidOnly] = useState<boolean>(false);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [editingEmail, setEditingEmail] = useState<string>('');
  const [editingName, setEditingName] = useState<string>('');
  const [editingCompany, setEditingCompany] = useState<string>('');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [bulkEditField, setBulkEditField] = useState<string>('name');
  const [bulkEditValue, setBulkEditValue] = useState<string>('');

  // Engagement Analytics & Refresh States
  const [activeTab, setActiveTab] = useState<'results' | 'engagement'>('results');
  const [engagementStats, setEngagementStats] = useState<EngagementStatsSnapshot | null>(null);
  const [engagementLoading, setEngagementLoading] = useState<boolean>(false);
  const [engagementError, setEngagementError] = useState<string | null>(null);
  const [engagementUpdatedAt, setEngagementUpdatedAt] = useState<number | null>(null);
  const [matchedReplyCount, setMatchedReplyCount] = useState<number>(() =>
    computeMatchedReplyCount(0, campaignHistory.length)
  );

  // Toast Notifications
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = React.useCallback(
    (message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info') => {
      const id = `${Date.now()}_${Math.random()}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    },
    []
  );

  // Theme Toggle
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') return saved;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
    return 'light';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  // Gemini Subject Suggestions
  const [suggestedSubjects, setSuggestedSubjects] = useState<string[]>([]);
  const [isGeneratingSuggestions, setIsGeneratingSuggestions] = useState<boolean>(false);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);
  const [autoSuggestEnabled, setAutoSuggestEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('draft_autoSuggestEnabled');
    return saved ? saved === 'true' : true;
  });
  const lastSuggestedBodyRef = useRef<string>('');

  useEffect(() => {
    localStorage.setItem('draft_autoSuggestEnabled', autoSuggestEnabled.toString());
  }, [autoSuggestEnabled]);

  useEffect(() => {
    if (!autoSuggestEnabled || !isAuthReady) return;
    const trimmedBody = body.trim();
    if (trimmedBody.length < 20) return;
    if (trimmedBody === lastSuggestedBodyRef.current) return;

    const timer = setTimeout(async () => {
      if (body.trim() === lastSuggestedBodyRef.current) return;
      await generateSuggestions(body);
    }, 2000);

    return () => clearTimeout(timer);
  }, [body, autoSuggestEnabled, isAuthReady]);

  // Integrity Check States
  const [isCheckingIntegrity, setIsCheckingIntegrity] = useState<boolean>(false);
  const [verifyingContactId, setVerifyingContactId] = useState<string | null>(null);
  const [integrityReport, setIntegrityReport] = useState<{
    validCount: number;
    invalidCount: number;
    checkedAt: number;
    results: {
      _id?: string;
      email: string;
      syntaxValid: boolean;
      domainValid: boolean;
      isDisposable?: boolean;
      isRole?: boolean;
      typoSuggestion?: string;
      spamRisk?: 'high' | 'medium' | 'low';
      reason?: string;
    }[];
  } | null>(() => {
    const saved = localStorage.getItem('integrity_report');
    return saved ? JSON.parse(saved) : null;
  });

  const saveIntegrityReport = (report: typeof integrityReport) => {
    setIntegrityReport(report);
    if (report) {
      localStorage.setItem('integrity_report', JSON.stringify(report));
    } else {
      localStorage.removeItem('integrity_report');
    }
  };

  // Initialize Firebase/Google Auth state
  useEffect(() => {
    const unsubAuth = initGmailAuth();
    const unsubSub = subscribeGmailAuth(({ user, accessToken }) => {
      setAuthUserEmail(user?.email || null);
      setIsAuthReady(Boolean(user));
      setHasGmailToken(Boolean(accessToken));
    });
    return () => {
      unsubAuth();
      unsubSub();
    };
  }, []);

  // Reconcile reply count when workspace, engagement, or history changes
  useEffect(() => {
    const refreshReplies = () => {
      setMatchedReplyCount(
        computeMatchedReplyCount(engagementStats?.sent ?? 0, campaignHistory.length)
      );
    };
    refreshReplies();
    window.addEventListener('storage', refreshReplies);
    window.addEventListener('focus', refreshReplies);
    return () => {
      window.removeEventListener('storage', refreshReplies);
      window.removeEventListener('focus', refreshReplies);
    };
  }, [activeWorkspace, engagementStats?.sent, campaignHistory.length]);

  // Sync server suppression, OAuth metadata, workspaces, scheduled jobs, and active checkpoints upon authentication
  useEffect(() => {
    if (!isAuthReady) {
      setEngagementError(null);
      setOauthMetadata(null);
      setActiveWorkspaceInfo(null);
      setServerScheduledJobsCount(0);
      return;
    }
    let active = true;
    (async () => {
      const token = await getAuthBearerToken();
      if (!token || !active) return;

      try {
        const wsHeaders = await getApiAuthHeaders();
        let wsRes = await fetch('/api/workspaces', { headers: wsHeaders });
        if (wsRes.status === 403 && getActiveWorkspaceId()) {
          setActiveWorkspaceId(null);
          wsRes = await fetch('/api/workspaces', { headers: await getApiAuthHeaders() });
        }
        const parsedWs = await parseApiJson<{
          activeWorkspace?: { workspaceId: string; name: string };
          currentRole?: WorkspaceRole;
        }>(wsRes);
        if (parsedWs.ok && parsedWs.data?.activeWorkspace && active) {
          setActiveWorkspaceId(parsedWs.data.activeWorkspace.workspaceId);
          setActiveWorkspaceInfo({
            workspaceId: parsedWs.data.activeWorkspace.workspaceId,
            name: parsedWs.data.activeWorkspace.name,
            role: parsedWs.data.currentRole || 'Workspace Admin',
          });
        }
      } catch {}

      try {
        const authHdrs = await getApiAuthHeaders();
        const [oauthRes, jobsRes, repliesRes] = await Promise.all([
          fetch('/api/oauth/status', { headers: authHdrs }),
          fetch('/api/follow-ups/jobs', { headers: authHdrs }),
          fetch('/api/gmail/reconciled-replies', { headers: authHdrs }),
        ]);
        const [parsedOAuth, parsedJobs, parsedReplies] = await Promise.all([
          parseApiJson<{ oauthStatus?: OAuthIntegrationMetadata | null }>(oauthRes),
          parseApiJson<{ jobs?: Array<{ status: string }> }>(jobsRes),
          parseApiJson<{ replies?: Array<{ threadId?: string }> }>(repliesRes),
        ]);
        if (parsedOAuth.ok && parsedOAuth.data && active) {
          setOauthMetadata(parsedOAuth.data.oauthStatus || null);
        }
        if (parsedJobs.ok && parsedJobs.data && Array.isArray(parsedJobs.data.jobs) && active) {
          setServerScheduledJobsCount(
            parsedJobs.data.jobs.filter((j) => j.status === 'scheduled' || j.status === 'running').length
          );
        }
        if (parsedReplies.ok && parsedReplies.data && Array.isArray(parsedReplies.data.replies) && active) {
          setMatchedReplyCount(parsedReplies.data.replies.length);
        }
      } catch {}

      try {
        const baseHeaders = await getApiAuthHeaders();
        if (suppressionList.length > 0) {
          await fetch('/api/suppression', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...baseHeaders,
            },
            body: JSON.stringify({ entries: suppressionList }),
          });
        }
        const [res, auditRes] = await Promise.all([
          fetch('/api/suppression', {
            headers: baseHeaders,
          }),
          fetch('/api/suppression/audit', {
            headers: baseHeaders,
          }),
        ]);
        const [parsedSupp, parsedAudit] = await Promise.all([
          parseApiJson<{ entries?: SuppressedContact[] }>(res),
          parseApiJson<{ entries?: SuppressionAuditEntry[] }>(auditRes),
        ]);
        if (parsedSupp.ok && parsedSupp.data && active && Array.isArray(parsedSupp.data.entries)) {
          const entries = parsedSupp.data.entries;
          setSuppressionList((prev) => {
            const merged = new Map<string, SuppressedContact>();
            prev.forEach((s) => merged.set(s.email.trim().toLowerCase(), s));
            entries.forEach((s) => merged.set(s.email.trim().toLowerCase(), s));
            return Array.from(merged.values()).sort((a, b) => b.addedAt - a.addedAt);
          });
        }
        if (parsedAudit.ok && parsedAudit.data && active && Array.isArray(parsedAudit.data.entries)) {
          const entries = parsedAudit.data.entries;
          setSuppressionAuditLog((prev) => {
            const byId = new Map<string, SuppressionAuditEntry>();
            prev.forEach((e) => byId.set(e.id, e));
            entries.forEach((e) => byId.set(e.id, e));
            return Array.from(byId.values()).sort((a, b) => b.reinstatedAt - a.reinstatedAt);
          });
        }
      } catch {}

      try {
        const cpRes = await fetch('/api/campaigns/active', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const parsedCp = await parseApiJson<{ hasActiveCampaign?: boolean; state?: any }>(cpRes);
        if (parsedCp.ok && parsedCp.data && active) {
          const cpData = parsedCp.data;
          const st = cpData?.state;
          if (cpData?.hasActiveCampaign && st) {
            if (
              st.scheduledAtMs &&
              Number(st.scheduledAtMs) > Date.now() &&
              !campaignActiveRef.current
            ) {
              const targetMs = Number(st.scheduledAtMs);
              if (Array.isArray(st.subjects) && st.subjects.length > 0) setSubjects(st.subjects);
              if (typeof st.body === 'string') setBody(st.body);
              if (Array.isArray(st.campaignContacts) && st.campaignContacts.length > 0) {
                setRawContacts(st.campaignContacts);
              }
              if (st.campaignId) {
                setCampaignId(String(st.campaignId));
                localStorage.setItem('campaign_id', String(st.campaignId));
              }
              setScheduledAtMs(targetMs);
              setWaitingToStart(true);
              localStorage.setItem('campaign_scheduled_at', String(targetMs));
              addToast(
                `Restored scheduled campaign for ${new Date(targetMs).toLocaleString()}.`,
                'info'
              );
            } else if (
              !campaignActiveRef.current &&
              Array.isArray(st.campaignContacts) &&
              st.campaignContacts.length > 0 &&
              Number(st.campaignIndex || 0) < st.campaignContacts.length
            ) {
              const idx = Number(st.campaignIndex || 0);
              const restoredId = String(st.campaignId || `cmp_${Date.now()}`);
              const restoredResults = Array.isArray(st.results) ? st.results : [];
              campaignIdRef.current = restoredId;
              campaignContactsRef.current = st.campaignContacts;
              campaignIndexRef.current = idx;
              resultsRef.current = restoredResults;
              campaignActiveRef.current = true;
              campaignPausedRef.current = true;

              setCampaignId(restoredId);
              setCampaignContacts(st.campaignContacts);
              setCampaignIndex(idx);
              if (Array.isArray(st.subjects) && st.subjects.length > 0) setSubjects(st.subjects);
              if (typeof st.body === 'string') setBody(st.body);
              setResults(restoredResults);
              setSending(true);
              setCampaignActive(true);
              setCampaignPaused(true);

              localStorage.setItem('campaign_id', restoredId);
              localStorage.setItem('campaign_active', 'true');
              localStorage.setItem('campaign_paused', 'true');
              localStorage.setItem('campaign_contacts', JSON.stringify(st.campaignContacts));
              localStorage.setItem('campaign_index', String(idx));
              localStorage.setItem('campaign_results', JSON.stringify(restoredResults));
              addToast(
                'Restored unfinished campaign checkpoint (paused safely — click Resume to continue).',
                'info'
              );
            }
          }
        }
      } catch {}

      if (active) {
        fetchEngagement();
      }
    })();

    return () => {
      active = false;
    };
  }, [isAuthReady]);

  // ESC handlers for inline modals in App.tsx
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showSaveTemplateModal) setShowSaveTemplateModal(false);
      if (showMappingModal) setShowMappingModal(false);
    };
    if (showSaveTemplateModal || showMappingModal) {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
  }, [showSaveTemplateModal, showMappingModal]);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const res = await googleGmailSignIn();
      if (res) {
        if (res.user.email) {
          await syncOAuthConnectionMetadata(res.user.email);
          const oauthRes = await fetch('/api/oauth/status', {
            headers: await getApiAuthHeaders(),
          });
          const parsed = await parseApiJson<{ oauthStatus?: OAuthIntegrationMetadata | null }>(
            oauthRes
          );
          if (parsed.ok && parsed.data?.oauthStatus) {
            setOauthMetadata(parsed.data.oauthStatus);
          }
        }
        addToast(`Signed in as ${res.user.email}`, 'success');
      }
    } catch (err: any) {
      addToast(err?.message || 'Google sign-in failed or was cancelled.', 'error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logoutGmail();
    setActiveWorkspaceId(null);
    setOauthMetadata(null);
    setActiveWorkspaceInfo(null);
    setServerScheduledJobsCount(0);
    setMatchedReplyCount(0);
    setEngagementStats(null);
    setEngagementUpdatedAt(null);
    setEngagementError(null);
    addToast('Signed out of Google session.', 'info');
  };

  const handleAddSuppressed = (
    email: string,
    reason: 'bounced' | 'unsubscribed' | 'manual_blacklist',
    source: string = 'Manual Entry'
  ) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return;
    setSuppressionList((prev) => {
      if (prev.some((s) => s.email.toLowerCase() === cleanEmail)) return prev;
      return [{ email: cleanEmail, reason, source, addedAt: Date.now() }, ...prev];
    });
    getApiAuthHeaders({ 'Content-Type': 'application/json' }).then((headers) => {
      if (!headers.Authorization) return;
      fetch('/api/suppression', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: cleanEmail, reason, source }),
      })
        .then(async (res) => {
          if (res.status === 403) {
            const parsed = await parseApiJson<{ error?: string }>(res);
            addToast(
              parsed.data?.error || 'Permission denied updating workspace suppression list.',
              'error'
            );
          }
        })
        .catch(() => {});
    });
  };

  const handleRemoveSuppressed = async (
    email: string,
    reConsent?: { confirmedReConsent: boolean; reConsentNote: string }
  ): Promise<boolean> => {
    const cleanEmail = email.trim().toLowerCase();
    const existingEntry = suppressionList.find((s) => s.email.toLowerCase() === cleanEmail);

    if (existingEntry?.reason === 'unsubscribed') {
      const note = (reConsent?.reConsentNote || '').trim();
      if (!reConsent?.confirmedReConsent || note.length < 8) {
        addToast(
          'Unsubscribed recipients cannot be removed without documented opt-in re-consent (minimum 8-character reference).',
          'warning'
        );
        return false;
      }
    }

    const token = await getAuthBearerToken();
    if (token) {
      try {
        const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/suppression', {
          method: 'DELETE',
          headers,
          body: JSON.stringify({
            email: cleanEmail,
            ...(reConsent ? reConsent : {}),
          }),
        });
        const parsed = await parseApiJson<{ error?: string; auditEntry?: SuppressionAuditEntry }>(
          res,
          'Failed to update suppression entry.'
        );
        const data = parsed.data || {};
        if (!parsed.ok) {
          addToast(
            parsed.errorMessage || data.error || 'Failed to update suppression entry.',
            'error'
          );
          return false;
        }
        if (data.auditEntry) {
          setSuppressionAuditLog((prev) => [
            data.auditEntry!,
            ...prev.filter((e) => e.id !== data.auditEntry!.id),
          ]);
        }
      } catch {
        addToast('Network error updating server suppression memory.', 'error');
        return false;
      }
    } else if (existingEntry?.reason === 'unsubscribed' && reConsent) {
      const localEntry: SuppressionAuditEntry = {
        id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        email: cleanEmail,
        previousReason: 'unsubscribed',
        reConsentNote: reConsent.reConsentNote.trim(),
        confirmedBy: authUserEmail || 'Local Browser Session',
        reinstatedAt: Date.now(),
      };
      setSuppressionAuditLog((prev) => [localEntry, ...prev]);
    }

    setSuppressionList((prev) => prev.filter((s) => s.email.toLowerCase() !== cleanEmail));
    return true;
  };

  const handleClearSuppressedByReason = async (reason: 'bounced' | 'manual_blacklist') => {
    if ((reason as string) === 'unsubscribed') {
      addToast(
        'Bulk clearing opt-outs is disabled. Reinstate individually with documented re-consent.',
        'warning'
      );
      return;
    }

    const token = await getAuthBearerToken();
    if (token) {
      try {
        const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/suppression', {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ reason }),
        });
        const parsed = await parseApiJson<{ error?: string }>(
          res,
          'Unable to clear suppression category on server.'
        );
        if (!parsed.ok) {
          addToast(
            parsed.errorMessage || 'Unable to clear suppression category on server.',
            'error'
          );
          return;
        }
      } catch {
        addToast('Network error clearing suppression entries.', 'error');
        return;
      }
    }

    setSuppressionList((prev) => prev.filter((s) => s.reason !== reason));
    addToast(
      `Cleared all ${
        reason === 'bounced' ? 'hard bounce' : 'manual blacklist'
      } entries from suppression memory.`,
      'info'
    );
  };

  const handlePurgeContacts = (emailsToPurge: string[]) => {
    const lowerEmails = emailsToPurge.map((e) => e.toLowerCase());
    setRawContacts((prev) =>
      prev.filter((c) => !c.email || !lowerEmails.includes(c.email.trim().toLowerCase()))
    );
    if (integrityReport) {
      const newResults = integrityReport.results.filter(
        (r) => !lowerEmails.includes(r.email.trim().toLowerCase())
      );
      const validCount = newResults.filter(
        (r) => r.syntaxValid && r.domainValid && !r.isDisposable
      ).length;
      const invalidCount = newResults.length - validCount;
      saveIntegrityReport({
        ...integrityReport,
        validCount,
        invalidCount,
        results: newResults,
      });
    }
  };

  const handleUpdateContactEmails = (
    corrections: { original: string; corrected: string }[]
  ) => {
    setRawContacts((prev) =>
      prev.map((c) => {
        const correction = corrections.find(
          (corr) => corr.original.toLowerCase() === (c.email || '').trim().toLowerCase()
        );
        if (correction) return { ...c, email: correction.corrected };
        return c;
      })
    );

    if (integrityReport) {
      const newResults = integrityReport.results.map((r) => {
        const correction = corrections.find(
          (corr) => corr.original.toLowerCase() === r.email.trim().toLowerCase()
        );
        if (correction) {
          return {
            ...r,
            email: correction.corrected,
            typoSuggestion: undefined,
            spamRisk: 'low' as const,
            reason: 'Syntax valid and domain MX active (individual mailbox not probed)',
          };
        }
        return r;
      });
      const validCount = newResults.filter(
        (r) => r.syntaxValid && r.domainValid && !r.isDisposable
      ).length;
      const invalidCount = newResults.length - validCount;
      saveIntegrityReport({
        ...integrityReport,
        validCount,
        invalidCount,
        results: newResults,
      });
    }
  };

  useEffect(() => {
    localStorage.setItem('draft_subjects', JSON.stringify(subjects));
    localStorage.setItem('draft_isAbTesting', isAbTesting.toString());
    localStorage.setItem('draft_bcc', bcc);
    localStorage.setItem('draft_body', body);
    localStorage.setItem('draft_includeUnsubscribe', includeUnsubscribe.toString());
    localStorage.setItem('draft_unsubscribeUrl', unsubscribeUrl);
    localStorage.setItem('draft_trackClicks', trackClicks.toString());
    localStorage.setItem('draft_requestReadReceipt', requestReadReceipt.toString());
    localStorage.setItem('draft_scheduledDate', scheduledDate);
    localStorage.setItem('draft_warmupMode', warmupMode.toString());
  }, [
    subjects,
    isAbTesting,
    bcc,
    body,
    includeUnsubscribe,
    unsubscribeUrl,
    trackClicks,
    requestReadReceipt,
    scheduledDate,
    warmupMode,
  ]);

  useEffect(() => {
    localStorage.setItem('email_templates', JSON.stringify(templates));
  }, [templates]);

  useEffect(() => {
    localStorage.setItem('global_blacklist', blacklist);
  }, [blacklist]);

  useEffect(() => {
    const filtered = rawContacts.filter(
      (c) =>
        c.email &&
        c.email.trim() !== '' &&
        !isEmailSuppressedOrBlacklisted(c.email, suppressionList, blacklist)
    );
    setContacts(filtered);
  }, [rawContacts, blacklist, suppressionList]);

  const crossCampaignSuppressedCount = useMemo(() => {
    let count = 0;
    rawContacts.forEach((c) => {
      const e = c.email?.trim().toLowerCase();
      if (e && suppressionList.some((s) => s.email.trim().toLowerCase() === e)) {
        count++;
      }
    });
    return count;
  }, [rawContacts, suppressionList]);

  useEffect(() => {
    if (!sending) return;
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [sending]);

  const handleSaveTemplate = () => {
    if (!newTemplateName.trim() || subjects.some((s) => !s.trim()) || !body.trim()) return;
    const newTemplate: EmailTemplate = {
      id: Date.now().toString(),
      name: newTemplateName,
      subjects: [...subjects],
      isAbTesting,
      body,
    };
    setTemplates([...templates, newTemplate]);
    setNewTemplateName('');
    setShowSaveTemplateModal(false);
    addToast(`Saved template "${newTemplate.name}".`, 'success');
  };

  const handleLoadTemplate = (template: EmailTemplate) => {
    if (template.subjects) {
      setSubjects(template.subjects);
      setIsAbTesting(template.isAbTesting || false);
    } else if (template.subject) {
      setSubjects([template.subject]);
      setIsAbTesting(false);
    }
    setBody(template.body);
  };

  const handleDeleteTemplate = (id: string) => {
    setTemplates(templates.filter((t) => t.id !== id));
  };

  const handleClearForm = () => {
    setRawContacts([]);
    setContacts([]);
    setSearchQuery('');
    setSubjects(['']);
    setIsAbTesting(false);
    setBcc('');
    setBody('');
    setIncludeUnsubscribe(false);
    setUnsubscribeUrl('');
    setTrackClicks(false);
    setScheduledDate('');
    setWarmupMode(false);
    setDelaySeconds(0);
    setResults(null);
    setError(null);
    setPreviewIndex(0);
    setSelectedContactIds([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    addToast('Cleared current campaign draft and audience list.', 'info');
  };

  const handleRequestClearForm = () => {
    const hasContent =
      rawContacts.length > 0 ||
      body.trim().length > 0 ||
      subjects.some((s) => s.trim().length > 0) ||
      Boolean(results && results.length > 0);
    if (!hasContent) {
      addToast('Workspace draft and contact list are already empty.', 'info');
      return;
    }
    setShowClearConfirm(true);
  };

  const handleDownloadTemplate = () => {
    const csvContent =
      'email,name,company\njohn@example.com,John Doe,Acme Corp\njane@example.com,Jane Smith,Tech Inc';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'contacts_template.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportContacts = () => {
    if (contacts.length === 0) return;
    const cleanedContacts = contacts.map(({ _id, ...rest }) => rest);
    const csvContent = Papa.unparse(cleanedContacts);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'exported_contacts.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportResults = () => {
    if (!results) return;
    const csvContent = Papa.unparse(results);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'campaign_results.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCampaignHistory = () => {
    if (campaignHistory.length === 0) return;
    const formattedHistory = campaignHistory.map((item) => ({
      'Campaign ID': item.id,
      'Completed At': new Date(item.completedAt).toISOString(),
      'Subject Line': item.subject,
      'Total Sent': item.totalSent,
      'Success Count': item.successCount,
      'Success Percentage': `${item.successPercentage}%`,
    }));
    const csvContent = Papa.unparse(formattedHistory);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'campaign_history_logs.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const generateSuggestions = async (content: string) => {
    if (!content || !content.trim()) return;
    const token = await getAuthBearerToken();
    if (!token) {
      setSuggestionsError('Sign in with Google to generate AI subject suggestions.');
      return;
    }

    setIsGeneratingSuggestions(true);
    setSuggestionsError(null);
    lastSuggestedBodyRef.current = content.trim();

    try {
      const response = await fetch('/api/suggest-subjects', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ body: content.trim() }),
      });

      const data = await parseApiJsonOrThrow<{ subjects?: string[] }>(
        response,
        'Failed to generate suggestions.'
      );

      setSuggestedSubjects(data.subjects || []);
    } catch (err: any) {
      setSuggestionsError(
        err.message || 'An unexpected error occurred while communicating with Gemini API.'
      );
    } finally {
      setIsGeneratingSuggestions(false);
    }
  };

  const handleGenerateSubjectSuggestions = async () => {
    if (!body || !body.trim()) {
      setSuggestionsError('Please write an email body first so Gemini can analyze it.');
      return;
    }
    setSuggestedSubjects([]);
    await generateSuggestions(body);
  };

  const handleAddSuggestedSubject = (suggested: string) => {
    if (subjects.length === 1 && !subjects[0].trim()) {
      setSubjects([suggested]);
    } else if (!subjects.includes(suggested)) {
      setSubjects([...subjects, suggested]);
      if (subjects.length >= 1) {
        setIsAbTesting(true);
      }
    }
  };

  const parseCsvFile = (file: File) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (parseRes) => {
        const parsedContacts = parseRes.data as any[];
        if (parsedContacts.length === 0) {
          addToast('No contact rows found in the uploaded CSV file.', 'warning');
          return;
        }

        const headers = parseRes.meta.fields || Object.keys(parsedContacts[0] || {});
        setCsvHeaders(headers);
        setRawParsedData(parsedContacts);

        const mapping: Record<string, string> = {
          email: '',
          name: '',
          company: '',
          tags: '',
        };
        headers.forEach((h) => {
          const lower = h.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (['email', 'emailaddress', 'mail', 'address', 'recipientemail'].includes(lower)) {
            mapping.email = h;
          } else if (
            ['name', 'fullname', 'firstname', 'recipient', 'contactname', 'first', 'customername'].includes(
              lower
            )
          ) {
            mapping.name = h;
          } else if (
            ['company', 'companyname', 'organization', 'org', 'firm', 'business'].includes(lower)
          ) {
            mapping.company = h;
          } else if (['tags', 'tag', 'labels', 'segment', 'segments'].includes(lower)) {
            mapping.tags = h;
          }
        });

        if (!mapping.email) {
          const found = headers.find((h) => h.toLowerCase().includes('email'));
          if (found) mapping.email = found;
        }
        if (!mapping.name) {
          const found = headers.find(
            (h) => h.toLowerCase().includes('name') || h.toLowerCase().includes('first')
          );
          if (found) mapping.name = found;
        }
        if (!mapping.company) {
          const found = headers.find(
            (h) =>
              h.toLowerCase().includes('company') ||
              h.toLowerCase().includes('org') ||
              h.toLowerCase().includes('business')
          );
          if (found) mapping.company = found;
        }

        setColumnMapping(mapping);
        setShowMappingModal(true);
        setPreviewIndex(0);
        setError(null);
      },
      error: (err) => {
        addToast(`Error parsing CSV: ${err.message}`, 'error');
      },
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    parseCsvFile(file);
    e.target.value = '';
  };

  const csvImportSummary = useMemo(() => {
    const totalRows = rawParsedData.length;
    if (!columnMapping.email || totalRows === 0) {
      return {
        totalRows,
        validEmailRows: 0,
        duplicateEmailsInCsv: 0,
        alreadySuppressedOrBlacklisted: 0,
        netEligibleToImport: 0,
      };
    }

    let validEmailRows = 0;
    const uniqueEmails = new Set<string>();
    let duplicateEmailsInCsv = 0;

    rawParsedData.forEach((row) => {
      const rawVal = String(row[columnMapping.email] || '').trim().toLowerCase();
      if (!rawVal) return;
      validEmailRows++;
      if (uniqueEmails.has(rawVal)) {
        duplicateEmailsInCsv++;
      } else {
        uniqueEmails.add(rawVal);
      }
    });

    let alreadySuppressedOrBlacklisted = 0;
    uniqueEmails.forEach((em) => {
      if (isEmailSuppressedOrBlacklisted(em, suppressionList, blacklist)) {
        alreadySuppressedOrBlacklisted++;
      }
    });

    const netEligibleToImport = Math.max(0, uniqueEmails.size - alreadySuppressedOrBlacklisted);

    return {
      totalRows,
      validEmailRows,
      duplicateEmailsInCsv,
      alreadySuppressedOrBlacklisted,
      netEligibleToImport,
    };
  }, [rawParsedData, columnMapping.email, suppressionList, blacklist]);

  const handleConfirmMapping = () => {
    if (!columnMapping.email) {
      addToast("Please map the 'Email Address' field to a CSV column.", 'warning');
      return;
    }

    const mappedContacts: Contact[] = rawParsedData.map((row, index) => {
      const contact: Contact = { email: '' };
      contact.email = String(row[columnMapping.email] || '').trim();
      if (columnMapping.name) {
        contact.name = String(row[columnMapping.name] || '').trim();
      }
      if (columnMapping.company) {
        contact.company = String(row[columnMapping.company] || '').trim();
      }

      let parsedTags: string[] = [];
      if (columnMapping.tags) {
        const rawTags = row[columnMapping.tags] || '';
        parsedTags = String(rawTags)
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
      } else {
        const rawTags = row['tags'] || row['Tags'] || '';
        if (rawTags) {
          parsedTags = String(rawTags)
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
        }
      }
      contact.tags = parsedTags;

      Object.keys(row).forEach((key) => {
        if (
          key !== columnMapping.email &&
          key !== columnMapping.name &&
          key !== columnMapping.company &&
          key !== columnMapping.tags
        ) {
          contact[key] = row[key];
        }
      });

      contact._id = `contact_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 9)}`;
      return contact;
    });

    const validMapped = mappedContacts.filter((c) => c.email && c.email.trim() !== '');
    const uniqueMap = new Map<string, Contact>();
    let csvDupCount = 0;
    validMapped.forEach((c) => {
      const norm = c.email.trim().toLowerCase();
      if (!uniqueMap.has(norm)) {
        uniqueMap.set(norm, c);
      } else {
        csvDupCount++;
      }
    });

    const validContacts = Array.from(uniqueMap.values());
    setRawContacts(validContacts);
    setShowMappingModal(false);
    setTablePage(1);

    if (validContacts.length === 0) {
      addToast(
        'No valid contacts with emails found after mapping. Check your email column selection.',
        'warning'
      );
    } else {
      setError(null);
      setContactsSubTab('list');
      navigateWorkspace('contacts');
      const netCount = csvImportSummary.netEligibleToImport;
      addToast(
        `Imported ${netCount} eligible contact${netCount === 1 ? '' : 's'}${
          csvDupCount > 0 ? ` (${csvDupCount} CSV duplicates removed)` : ''
        }${
          csvImportSummary.alreadySuppressedOrBlacklisted > 0
            ? ` (${csvImportSummary.alreadySuppressedOrBlacklisted} suppressed/blacklisted excluded)`
            : ''
        }.`,
        'success'
      );
    }
  };

  const handleAttachmentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          setAttachments((prev) => [
            ...prev,
            {
              name: file.name,
              content: reader.result as string,
              type: file.type || 'application/octet-stream',
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    });
    if (attachmentInputRef.current) {
      attachmentInputRef.current.value = '';
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const isValidEmailSyntax = (email: string): boolean => {
    if (!email) return false;
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    return emailRegex.test(email.trim());
  };

  const handleDeleteContact = (id: string) => {
    if (!id) return;
    setRawContacts((prev) => prev.filter((c) => c._id !== id));
  };

  const handleStartEditContact = (contact: Contact) => {
    setEditingContactId(contact._id || null);
    setEditingEmail(contact.email || '');
    setEditingName(contact.name || '');
    setEditingCompany(contact.company || '');
    setEditingTags(contact.tags || []);
    setNewTagInput('');
  };

  const handleSaveEditContact = () => {
    if (!editingContactId) return;
    setRawContacts((prev) =>
      prev.map((c) => {
        if (c._id === editingContactId) {
          return {
            ...c,
            email: editingEmail.trim(),
            name: editingName.trim(),
            company: editingCompany.trim(),
            tags: editingTags,
          };
        }
        return c;
      })
    );
    setEditingContactId(null);
  };

  const handleDeleteAllInvalid = () => {
    setRawContacts((prev) => prev.filter((c) => isValidEmailSyntax(c.email)));
    setFilterInvalidOnly(false);
    setTablePage(1);
  };

  const duplicateEmailCount = useMemo(() => {
    const seen = new Set<string>();
    let dups = 0;
    rawContacts.forEach((c) => {
      const e = c.email?.trim().toLowerCase();
      if (e) {
        if (seen.has(e)) {
          dups++;
        } else {
          seen.add(e);
        }
      }
    });
    return dups;
  }, [rawContacts]);

  const handlePurgeDuplicates = () => {
    const seen = new Set<string>();
    const uniqueContacts: Contact[] = [];
    let removedCount = 0;

    rawContacts.forEach((c) => {
      const e = c.email?.trim().toLowerCase();
      if (e) {
        if (seen.has(e)) {
          removedCount++;
        } else {
          seen.add(e);
          uniqueContacts.push(c);
        }
      } else {
        uniqueContacts.push(c);
      }
    });

    if (removedCount > 0) {
      setRawContacts(uniqueContacts);
      addToast(
        `Purged ${removedCount} duplicate contact address${removedCount > 1 ? 'es' : ''}.`,
        'success'
      );
    }
  };

  const handleRunIntegrityCheck = async () => {
    if (contacts.length === 0) return;
    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google to run DNS & MX contact validation.', 'warning');
      return;
    }

    setIsCheckingIntegrity(true);
    setError(null);
    try {
      const res = await fetch('/api/validate-contacts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ contacts }),
      });

      const data = await parseApiJsonOrThrow<{ results?: any[] }>(
        res,
        'Failed to validate contacts.'
      );
      const valResults = data.results || [];
      const validCount = valResults.filter((r: any) => r.syntaxValid && r.domainValid).length;
      const invalidCount = valResults.length - validCount;

      saveIntegrityReport({
        validCount,
        invalidCount,
        checkedAt: Date.now(),
        results: valResults,
      });
    } catch (err: any) {
      addToast(err.message || 'An error occurred during integrity check.', 'error');
    } finally {
      setIsCheckingIntegrity(false);
    }
  };

  const handleVerifySingleContact = async (contact: Contact) => {
    if (!contact.email) return;
    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google to verify domain MX records.', 'warning');
      return;
    }

    const targetKey = contact._id || contact.email;
    setVerifyingContactId(targetKey);
    try {
      const res = await fetch('/api/validate-contacts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ contacts: [contact] }),
      });

      const data = await parseApiJsonOrThrow<{ results?: any[] }>(
        res,
        'Failed to validate contact.'
      );
      const singleResult = data.results?.[0];
      if (singleResult) {
        const existingResults = integrityReport?.results || [];
        const updatedResults = existingResults.filter(
          (r) => r.email.toLowerCase() !== singleResult.email.toLowerCase()
        );
        updatedResults.push(singleResult);

        const validCount = updatedResults.filter(
          (r) => r.syntaxValid && r.domainValid && !r.isDisposable
        ).length;
        const invalidCount = updatedResults.length - validCount;

        saveIntegrityReport({
          validCount,
          invalidCount,
          checkedAt: Date.now(),
          results: updatedResults,
        });

        const isOk =
          singleResult.domainValid && singleResult.syntaxValid && !singleResult.isDisposable;
        addToast(
          `Verified ${singleResult.email}: ${
            singleResult.reason || (isOk ? 'Domain & MX Valid' : 'Issue Detected')
          }`,
          isOk ? 'success' : 'warning'
        );
      }
    } catch (err: any) {
      addToast(err.message || 'An error occurred while verifying contact.', 'error');
    } finally {
      setVerifyingContactId(null);
    }
  };

  const handleExcludeDeadDomains = () => {
    if (!integrityReport) return;
    const invalidEmails = integrityReport.results
      .filter((r) => !r.syntaxValid || !r.domainValid)
      .map((r) => r.email.toLowerCase());

    if (invalidEmails.length === 0) return;

    setRawContacts((prev) =>
      prev.filter((c) => !c.email || !invalidEmails.includes(c.email.trim().toLowerCase()))
    );
    saveIntegrityReport({
      ...integrityReport,
      invalidCount: 0,
      results: integrityReport.results.filter(
        (r) => !invalidEmails.includes(r.email.toLowerCase())
      ),
    });
  };

  const handleToggleSelectAllOnPage = (pageContacts: Contact[]) => {
    const pageContactIds = pageContacts.map((c) => c._id).filter((id): id is string => !!id);
    const allSelectedOnPage = pageContactIds.every((id) => selectedContactIds.includes(id));

    if (allSelectedOnPage) {
      setSelectedContactIds((prev) => prev.filter((id) => !pageContactIds.includes(id)));
    } else {
      setSelectedContactIds((prev) => {
        const newIds = [...prev];
        pageContactIds.forEach((id) => {
          if (!newIds.includes(id)) newIds.push(id);
        });
        return newIds;
      });
    }
  };

  const handleToggleSelectContact = (id: string) => {
    setSelectedContactIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkUpdate = () => {
    if (selectedContactIds.length === 0 || !bulkEditField) return;
    setRawContacts((prev) =>
      prev.map((c) => {
        if (c._id && selectedContactIds.includes(c._id)) {
          if (bulkEditField === 'tags') {
            const parsedTags = bulkEditValue
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean);
            return { ...c, tags: parsedTags };
          }
          return { ...c, [bulkEditField]: bulkEditValue.trim() };
        }
        return c;
      })
    );
    setBulkEditValue('');
    setSelectedContactIds([]);
  };

  const handleBulkDelete = () => {
    if (selectedContactIds.length === 0) return;
    setRawContacts((prev) => prev.filter((c) => !c._id || !selectedContactIds.includes(c._id)));
    setSelectedContactIds([]);
  };

  const filteredContacts = contacts.filter((contact) => {
    if (filterInvalidOnly && isValidEmailSyntax(contact.email)) {
      return false;
    }

    if (selectedFilterTags.length > 0) {
      const contactTags = contact.tags || [];
      const hasMatchingTag = selectedFilterTags.some((tag) => contactTags.includes(tag));
      if (!hasMatchingTag) return false;
    }

    if (!searchQuery) return true;
    const lowerQuery = searchQuery.toLowerCase();
    const emailMatch = contact.email?.toLowerCase().includes(lowerQuery);
    const companyMatch =
      contact.company?.toLowerCase().includes(lowerQuery) ||
      contact.company_name?.toLowerCase().includes(lowerQuery);
    const anyMatch = Object.values(contact).some(
      (v) => v && String(v).toLowerCase().includes(lowerQuery)
    );
    return emailMatch || companyMatch || anyMatch;
  });

  const startActiveCampaign = () => {
    const uniqueMap = new Map<string, Contact>();
    filteredContacts.forEach((c) => {
      const normEmail = c.email?.trim().toLowerCase();
      if (normEmail && !uniqueMap.has(normEmail)) {
        uniqueMap.set(normEmail, c);
      }
    });
    const campaignTargetContacts = Array.from(uniqueMap.values());
    const dupsRemovedCount = filteredContacts.length - campaignTargetContacts.length;

    if (dupsRemovedCount > 0) {
      addToast(
        `Auto-deduplicated target list: Excluded ${dupsRemovedCount} duplicate email address${
          dupsRemovedCount > 1 ? 'es' : ''
        } to prevent duplicate sending.`,
        'info'
      );
    }

    const startTime = Date.now();
    const newCampaignId = `cmp_${startTime}_${Math.random().toString(36).slice(2, 8)}`;
    campaignIdRef.current = newCampaignId;
    campaignIndexRef.current = 0;
    campaignContactsRef.current = campaignTargetContacts;
    resultsRef.current = [];
    campaignActiveRef.current = true;
    campaignPausedRef.current = false;

    setCampaignId(newCampaignId);
    setSending(true);
    setCampaignStartTime(startTime);
    setCampaignEndTime(null);
    setCampaignIndex(0);
    setCampaignPaused(false);
    setCampaignContacts(campaignTargetContacts);
    setCampaignActive(true);
    setWaitingToStart(false);
    setScheduledAtMs(null);
    localStorage.removeItem('campaign_scheduled_at');

    localStorage.setItem('campaign_id', newCampaignId);
    localStorage.setItem('campaign_active', 'true');
    localStorage.setItem('campaign_contacts', JSON.stringify(campaignTargetContacts));
    localStorage.setItem('campaign_index', '0');
    localStorage.setItem('campaign_paused', 'false');
    localStorage.setItem('campaign_results', JSON.stringify([]));
    localStorage.setItem('campaign_startTime', startTime.toString());
  };

  const handleSend = async () => {
    if (filteredContacts.length === 0 || subjects.some((s) => !s.trim()) || !body) return;

    const placeholderCheck = analyzeBodyPlaceholders(body, filteredContacts, globalVariables);
    const missingKeys = Object.keys(placeholderCheck.missingMap);
    if (missingKeys.length > 0) {
      addToast(
        `Blocked: Some recipients are missing values for ${missingKeys
          .map((k) => `{{${k}}}`)
          .join(', ')}. Add a Global Variable or inline fallback first.`,
        'error'
      );
      return;
    }

    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to authorize campaign dispatch.', 'warning');
      await handleGoogleSignIn();
      return;
    }

    setError(null);
    setResults([]);
    localStorage.removeItem('campaign_results');

    if (scheduledDate) {
      const targetTime = new Date(scheduledDate).getTime();
      if (Number.isFinite(targetTime) && targetTime > Date.now()) {
        try {
          const activeSubjects = isAbTesting ? subjects.filter((s) => s.trim()) : [subjects[0]];
          const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
          const schedRes = await fetch('/api/campaigns/schedule', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              jobType: 'campaign',
              subject: activeSubjects[0] || subjects[0],
              body,
              recipients: filteredContacts,
              scheduledAtMs: targetTime,
            }),
          });
          const parsedSched = await parseApiJson<{ job?: { jobId: string; scheduledAtMs: number }; error?: string }>(
            schedRes,
            'Failed to schedule server-side campaign dispatch.'
          );
          if (!parsedSched.ok) {
            addToast(
              parsedSched.errorMessage || parsedSched.data?.error || 'Failed to schedule campaign.',
              'error'
            );
            return;
          }
          setScheduledDate('');
          setWaitingToStart(false);
          setScheduledAtMs(null);
          localStorage.removeItem('campaign_scheduled_at');
          setServerScheduledJobsCount((c) => c + 1);
          addToast(
            `Campaign scheduled on backend SMTP worker for ${new Date(
              targetTime
            ).toLocaleString()} (executes unattended even if you close this tab). View in Inbox & Follow-ups.`,
            'success'
          );
        } catch (err: any) {
          addToast(err?.message || 'Network error scheduling server campaign.', 'error');
        }
        return;
      }
    }

    setScheduledAtMs(null);
    localStorage.removeItem('campaign_scheduled_at');
    startActiveCampaign();
  };

  useEffect(() => {
    if (!waitingToStart || !scheduledAtMs) return;
    const checkSchedule = () => {
      if (Date.now() >= scheduledAtMs) {
        setWaitingToStart(false);
        setScheduledAtMs(null);
        localStorage.removeItem('campaign_scheduled_at');
        startActiveCampaign();
      }
    };
    checkSchedule();
    const interval = setInterval(checkSchedule, 1000);
    return () => clearInterval(interval);
  }, [waitingToStart, scheduledAtMs]);

  const saveCampaignToHistory = (finalResults: SendResult[], customEndTime?: number) => {
    if (!finalResults || finalResults.length === 0) return;
    const deliveredResults = finalResults.filter((r) => r.status !== 'skipped');
    const totalSent = deliveredResults.length;
    if (totalSent === 0) return;
    const successCount = deliveredResults.filter((r) => r.status === 'success').length;
    const successPercentage = totalSent > 0 ? Math.round((successCount / totalSent) * 100) : 0;
    const activeSubjects = isAbTesting ? subjects.filter((s) => s.trim()) : [subjects[0]];
    const mainSubject = activeSubjects[0] || 'No Subject';

    const newHistoryItem: CampaignHistoryItem = {
      id: Math.random().toString(36).substring(2, 9),
      subject: mainSubject,
      completedAt: customEndTime || Date.now(),
      totalSent,
      successCount,
      successPercentage,
    };

    setCampaignHistory((prev) => {
      const updated = [newHistoryItem, ...prev];
      localStorage.setItem('campaign_history', JSON.stringify(updated));
      return updated;
    });
  };

  const handleClearHistory = () => {
    setCampaignHistory([]);
    localStorage.removeItem('campaign_history');
  };

  const handlePauseCampaign = () => {
    campaignPausedRef.current = true;
    setCampaignPaused(true);
    localStorage.setItem('campaign_paused', 'true');
  };

  const handleResumeCampaign = () => {
    campaignPausedRef.current = false;
    setCampaignPaused(false);
    localStorage.setItem('campaign_paused', 'false');
  };

  const handleCancelCampaign = async () => {
    campaignActiveRef.current = false;
    setWaitingToStart(false);
    setScheduledAtMs(null);
    localStorage.removeItem('campaign_scheduled_at');
    if (resultsRef.current && resultsRef.current.length > 0) {
      saveCampaignToHistory(resultsRef.current);
    }
    setSending(false);
    setCampaignActive(false);
    setCampaignEndTime(Date.now());
    localStorage.removeItem('campaign_active');
    localStorage.removeItem('campaign_contacts');
    localStorage.removeItem('campaign_index');
    localStorage.removeItem('campaign_paused');
    localStorage.removeItem('campaign_id');
    setCampaignId('');
    const token = await getAuthBearerToken();
    if (token) {
      fetch('/api/campaigns/active', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  // Refs for sequential campaign runner
  const campaignActiveRef = useRef(campaignActive);
  const campaignPausedRef = useRef(campaignPaused);
  const campaignIndexRef = useRef(campaignIndex);
  const campaignContactsRef = useRef(campaignContacts);
  const campaignIdRef = useRef(campaignId);
  const resultsRef = useRef<SendResult[]>(results || []);
  const subjectsRef = useRef(subjects);
  const isAbTestingRef = useRef(isAbTesting);
  const bccRef = useRef(bcc);
  const bodyRef = useRef(body);
  const delaySecondsRef = useRef(delaySeconds);
  const warmupModeRef = useRef(warmupMode);
  const includeUnsubscribeRef = useRef(includeUnsubscribe);
  const unsubscribeUrlRef = useRef(unsubscribeUrl);
  const trackClicksRef = useRef(trackClicks);
  const attachmentsRef = useRef(attachments);
  const globalVariablesRef = useRef(globalVariables);
  const requestReadReceiptRef = useRef(requestReadReceipt);
  const enableCircuitBreakerRef = useRef(enableCircuitBreaker);
  const bounceThresholdPercentRef = useRef(bounceThresholdPercent);
  const suppressionListRef = useRef(suppressionList);
  const isLoopRunningRef = useRef(false);

  campaignActiveRef.current = campaignActive;
  campaignPausedRef.current = campaignPaused;
  campaignIndexRef.current = campaignIndex;
  campaignContactsRef.current = campaignContacts;
  campaignIdRef.current = campaignId;
  resultsRef.current = results || [];
  subjectsRef.current = subjects;
  isAbTestingRef.current = isAbTesting;
  bccRef.current = bcc;
  bodyRef.current = body;
  delaySecondsRef.current = delaySeconds;
  warmupModeRef.current = warmupMode;
  includeUnsubscribeRef.current = includeUnsubscribe;
  unsubscribeUrlRef.current = unsubscribeUrl;
  trackClicksRef.current = trackClicks;
  attachmentsRef.current = attachments;
  globalVariablesRef.current = globalVariables;
  requestReadReceiptRef.current = requestReadReceipt;
  enableCircuitBreakerRef.current = enableCircuitBreaker;
  bounceThresholdPercentRef.current = bounceThresholdPercent;
  suppressionListRef.current = suppressionList;

  useEffect(() => {
    if (!campaignActive || campaignPaused) return;
    if (isLoopRunningRef.current) return;

    let cancelled = false;
    let activeTimerId: ReturnType<typeof setTimeout> | null = null;
    let resolvePendingSleep: (() => void) | null = null;

    const sleepCancellable = (ms: number) =>
      new Promise<void>((resolve) => {
        if (cancelled || ms <= 0) {
          resolve();
          return;
        }
        resolvePendingSleep = resolve;
        activeTimerId = setTimeout(() => {
          activeTimerId = null;
          resolvePendingSleep = null;
          resolve();
        }, ms);
      });

    const runCampaignQueue = async () => {
      isLoopRunningRef.current = true;
      try {
        while (!cancelled && campaignActiveRef.current && !campaignPausedRef.current) {
          const idx = campaignIndexRef.current;
          const list = campaignContactsRef.current;

          if (idx >= list.length) {
            setSending(false);
            setCampaignActive(false);
            campaignActiveRef.current = false;
            setCampaignEndTime(Date.now());
            if (resultsRef.current.length > 0) {
              saveCampaignToHistory(resultsRef.current);
            }
            localStorage.removeItem('campaign_active');
            localStorage.removeItem('campaign_contacts');
            localStorage.removeItem('campaign_index');
            localStorage.removeItem('campaign_paused');
            localStorage.removeItem('campaign_id');
            setCampaignId('');
            const token = await getAuthBearerToken();
            if (token) {
              fetch('/api/campaigns/active', {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` },
              }).catch(() => {});
            }
            break;
          }

          const token = await getAuthBearerToken();
          if (!token) {
            campaignPausedRef.current = true;
            setCampaignPaused(true);
            localStorage.setItem('campaign_paused', 'true');
            addToast('Sign in with Google to authorize and resume campaign sending.', 'warning');
            break;
          }

          const authHeaders = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
          fetch('/api/campaigns/active', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              campaignId: campaignIdRef.current,
              campaignIndex: idx,
              campaignContacts: list,
              subjects: subjectsRef.current,
              body: bodyRef.current,
              results: resultsRef.current,
            }),
          }).catch(() => {});

          const contact = list[idx];
          const activeSubjects = isAbTestingRef.current
            ? subjectsRef.current.filter((s) => s.trim())
            : [subjectsRef.current[0]];
          const chosenSubject = activeSubjects[idx % activeSubjects.length] || '';

          let stepResult: SendResult | null = null;
          try {
            const res = await fetch('/api/send-bulk', {
              method: 'POST',
              headers: authHeaders,
              body: JSON.stringify({
                campaignId: campaignIdRef.current,
                contacts: [contact],
                subjects: [chosenSubject],
                bcc: bccRef.current,
                body: bodyRef.current,
                delaySeconds: 0,
                warmupMode: false,
                includeUnsubscribe: includeUnsubscribeRef.current,
                unsubscribeUrl: unsubscribeUrlRef.current,
                trackClicks: trackClicksRef.current,
                attachments: attachmentsRef.current,
                globalVariables: globalVariablesRef.current,
                requestReadReceipt: requestReadReceiptRef.current,
                suppressedEmails: suppressionListRef.current.map((s) => s.email),
                resetEngagement: idx === 0,
              }),
            });

            if (res.status === 401) {
              campaignPausedRef.current = true;
              setCampaignPaused(true);
              localStorage.setItem('campaign_paused', 'true');
              addToast('Session expired — sign in with Google again to resume sending.', 'warning');
              break;
            }

            if (res.status === 403) {
              const parsedPerm = await parseApiJson<{ error?: string }>(
                res,
                'Permission denied for workspace role.'
              );
              campaignPausedRef.current = true;
              setCampaignPaused(true);
              localStorage.setItem('campaign_paused', 'true');
              addToast(
                parsedPerm.errorMessage ||
                  parsedPerm.data?.error ||
                  'Your workspace role does not have permission to send campaigns.',
                'error'
              );
              break;
            }

            const sendContentType = (res.headers.get('content-type') || '').toLowerCase();
            if (!res.ok || sendContentType.includes('text/html')) {
              const parsedErr = await parseApiJson(res, 'Failed to send email.');
              throw new Error(parsedErr.errorMessage || 'Failed to send email.');
            }

            const reader = res.body?.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            if (reader) {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';
                for (const line of lines) {
                  if (line.trim()) {
                    try {
                      stepResult = JSON.parse(line);
                    } catch {}
                  }
                }
              }
            }

            if (!stepResult) {
              stepResult = {
                email: contact.email || '',
                status: 'error',
                error: 'No response from server',
                errorType: 'soft_bounce',
              };
            }
          } catch (err: any) {
            const errMsg = err?.message || 'Network or configuration error';
            const isConfigErr = /smtp|credentials|configured|auth/i.test(errMsg);
            stepResult = {
              email: contact.email || '',
              status: 'error',
              error: errMsg,
              errorType: isConfigErr ? 'config_or_auth' : 'soft_bounce',
            };
          }

          if (cancelled || !stepResult) break;

          if (stepResult.status === 'error' && stepResult.errorType === 'hard_bounce') {
            const bouncedEmail = (stepResult.email || contact.email || '').trim().toLowerCase();
            if (bouncedEmail) {
              setSuppressionList((prev) => {
                if (prev.some((s) => s.email.toLowerCase() === bouncedEmail)) return prev;
                return [
                  {
                    email: bouncedEmail,
                    reason: 'bounced',
                    source: 'SMTP Hard Bounce',
                    addedAt: Date.now(),
                  },
                  ...prev,
                ];
              });
            }
          }

          const updatedResults = [...resultsRef.current, stepResult];
          resultsRef.current = updatedResults;
          setResults(updatedResults);
          localStorage.setItem('campaign_results', JSON.stringify(updatedResults));

          if (stepResult.status === 'error' && stepResult.errorType === 'config_or_auth') {
            setError(stepResult.error || 'SMTP configuration or authentication failed.');
            campaignPausedRef.current = true;
            setCampaignPaused(true);
            localStorage.setItem('campaign_paused', 'true');
            const nextIndex = idx + 1;
            campaignIndexRef.current = nextIndex;
            setCampaignIndex(nextIndex);
            localStorage.setItem('campaign_index', nextIndex.toString());
            addToast('Campaign paused due to SMTP configuration/authentication error.', 'error');
            break;
          }

          const deliveryAttempts = updatedResults.filter(
            (r) => r.status !== 'skipped' && r.errorType !== 'config_or_auth'
          );
          const processedCount = deliveryAttempts.length;
          const bouncedCount = deliveryAttempts.filter((r) => r.status === 'error').length;
          const currentBounceRate = processedCount > 0 ? (bouncedCount / processedCount) * 100 : 0;

          const nextIndex = idx + 1;
          campaignIndexRef.current = nextIndex;
          setCampaignIndex(nextIndex);
          localStorage.setItem('campaign_index', nextIndex.toString());

          if (
            enableCircuitBreakerRef.current &&
            processedCount >= 5 &&
            currentBounceRate >= bounceThresholdPercentRef.current
          ) {
            campaignPausedRef.current = true;
            setCampaignPaused(true);
            localStorage.setItem('campaign_paused', 'true');
            setCircuitBreakerTriggered(true);
            setCircuitBreakerDetails({
              triggeredAt: Date.now(),
              failedCount: bouncedCount,
              processedCount,
              bounceRate: Math.round(currentBounceRate),
            });
            addToast(
              `Campaign auto-paused: bounce rate reached ${Math.round(
                currentBounceRate
              )}% (${bouncedCount}/${processedCount}).`,
              'error'
            );
            break;
          }

          if (nextIndex < list.length && stepResult.status !== 'skipped') {
            let currentDelay = delaySecondsRef.current;
            if (warmupModeRef.current) {
              const baseDelay = delaySecondsRef.current > 0 ? delaySecondsRef.current : 5;
              const progress = idx / list.length;
              const calculatedDelay = baseDelay * (2 - 1.5 * progress);
              const randomVariance = Math.random() * baseDelay * 0.5;
              currentDelay = calculatedDelay + randomVariance;
            } else if (stepResult.status === 'error' && currentDelay < 1) {
              currentDelay = 1;
            }

            if (currentDelay > 0) {
              await sleepCancellable(currentDelay * 1000);
            }
          }
        }
      } finally {
        isLoopRunningRef.current = false;
      }
    };

    runCampaignQueue();

    return () => {
      cancelled = true;
      if (activeTimerId) {
        clearTimeout(activeTimerId);
        activeTimerId = null;
      }
      if (resolvePendingSleep) {
        resolvePendingSleep();
        resolvePendingSleep = null;
      }
    };
  }, [campaignActive, campaignPaused]);

  const fetchEngagement = React.useCallback(async () => {
    const token = await getAuthBearerToken();
    if (!token) return;

    setEngagementLoading(true);
    try {
      const res = await fetch('/api/engagement', {
        headers: await getApiAuthHeaders(),
      });
      const parsed = await parseApiJson<EngagementStatsSnapshot>(
        res,
        'Failed to fetch engagement stats.'
      );
      if (parsed.isHtmlFallback || !parsed.ok || !parsed.data) {
        setEngagementError(
          parsed.errorMessage || 'Tracking backend returned an invalid response.'
        );
        return;
      }
      setEngagementStats(parsed.data);
      setEngagementError(null);
      setEngagementUpdatedAt(Date.now());
    } catch (err: any) {
      setEngagementError(err?.message || 'Unable to reach tracking backend.');
    } finally {
      setEngagementLoading(false);
    }
  }, []);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (
      activeTab === 'engagement' ||
      activeWorkspace === 'analytics' ||
      activeWorkspace === 'overview'
    ) {
      fetchEngagement();
      interval = setInterval(fetchEngagement, 10000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [activeTab, activeWorkspace, isAuthReady, fetchEngagement]);

  const allAvailableTags = Array.from(new Set(contacts.flatMap((c) => c.tags || []))).filter(
    Boolean
  );

  const availableVariables =
    filteredContacts.length > 0
      ? Object.keys(filteredContacts[0]).filter((k) => k !== 'email')
      : [];

  const previewContact =
    filteredContacts.length > 0 ? filteredContacts[previewIndex] : null;

  const renderPreview = (text: string) => {
    if (!text) return '';
    let previewText = text;
    if (previewContact) {
      for (const key of Object.keys(previewContact)) {
        const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'gi');
        previewText = previewText.replace(regex, previewContact[key] || '');
      }
    }
    return previewText;
  };

  const blacklistedCount =
    rawContacts.length > 0 ? Math.max(0, rawContacts.length - contacts.length) : 0;
  const protectedOptOutCount = suppressionList.filter((s) => s.reason === 'unsubscribed').length;
  const placeholderAnalysis = analyzeBodyPlaceholders(body, contacts, globalVariables);
  const missingPlaceholderKeys = Object.keys(placeholderAnalysis.missingMap);
  const hasDraftContent = !subjects.some((s) => !s.trim()) && body.trim().length > 0;
  const isDraftComplete = hasDraftContent && missingPlaceholderKeys.length === 0;

  return (
    <AppShell
      activeWorkspace={activeWorkspace}
      onNavigate={navigateWorkspace}
      isAuthReady={isAuthReady}
      hasGmailToken={hasGmailToken}
      authUserEmail={authUserEmail}
      isSigningIn={isSigningIn}
      onGoogleSignIn={handleGoogleSignIn}
      onSignOut={handleSignOut}
      theme={theme}
      onToggleTheme={toggleTheme}
      onRequestClearForm={handleRequestClearForm}
      contactsCount={contacts.length}
      protectedOptOutCount={protectedOptOutCount}
      historyCount={campaignHistory.length}
      campaignActive={campaignActive}
      campaignPaused={campaignPaused}
      waitingToStart={waitingToStart}
      isDraftComplete={isDraftComplete}
      hasDraftContent={hasDraftContent}
      onOpenIvoragraphicaModal={() => setShowIvoragraphicaModal(true)}
      toasts={toasts}
      onDismissToast={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
    >
      {activeWorkspace === 'overview' && (
        <OverviewPage
          onNavigate={navigateWorkspace}
          isAuthReady={isAuthReady}
          hasGmailToken={hasGmailToken}
          authUserEmail={authUserEmail}
          isSigningIn={isSigningIn}
          onGoogleSignIn={handleGoogleSignIn}
          contacts={contacts}
          suppressionCount={suppressionList.length}
          protectedOptOutCount={protectedOptOutCount}
          campaignHistory={campaignHistory}
          results={results}
          engagementStats={engagementStats}
          engagementLoading={engagementLoading}
          engagementError={engagementError}
          engagementUpdatedAt={engagementUpdatedAt}
          onRefreshEngagement={fetchEngagement}
          campaignActive={campaignActive}
          campaignPaused={campaignPaused}
          campaignContacts={campaignContacts}
          waitingToStart={waitingToStart}
          scheduledAtMs={scheduledAtMs}
          onPauseCampaign={handlePauseCampaign}
          onResumeCampaign={handleResumeCampaign}
          onCancelCampaign={handleCancelCampaign}
          isDraftComplete={isDraftComplete}
          hasDraftContent={hasDraftContent}
          missingPlaceholderCount={missingPlaceholderKeys.length}
          matchedReplyCount={matchedReplyCount}
          oauthConnectedEmail={oauthMetadata?.connectedEmail || null}
          serverScheduledJobsCount={serverScheduledJobsCount}
          activeWorkspaceName={activeWorkspaceInfo?.name || null}
          activeWorkspaceRole={activeWorkspaceInfo?.role || null}
        />
      )}

      {activeWorkspace === 'contacts' && (
        <ContactsPage
          subTab={contactsSubTab}
          onChangeSubTab={setContactsSubTab}
          fileInputRef={fileInputRef}
          onFileInputChange={handleFileUpload}
          onParseCsvFile={parseCsvFile}
          onDownloadTemplate={handleDownloadTemplate}
          onExportContacts={handleExportContacts}
          contacts={contacts}
          filteredContacts={filteredContacts}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          allAvailableTags={allAvailableTags}
          selectedFilterTags={selectedFilterTags}
          onToggleFilterTag={(tag) =>
            setSelectedFilterTags((prev) =>
              prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
            )
          }
          onClearFilterTags={() => setSelectedFilterTags([])}
          availableVariables={availableVariables}
          filterInvalidOnly={filterInvalidOnly}
          onSetFilterInvalidOnly={setFilterInvalidOnly}
          tablePage={tablePage}
          onSetTablePage={setTablePage}
          isValidEmailSyntax={isValidEmailSyntax}
          blacklistedCount={blacklistedCount}
          crossCampaignSuppressedCount={crossCampaignSuppressedCount}
          duplicateEmailCount={duplicateEmailCount}
          onPurgeDuplicates={handlePurgeDuplicates}
          onDeleteAllInvalid={handleDeleteAllInvalid}
          integrityReport={integrityReport}
          isCheckingIntegrity={isCheckingIntegrity}
          verifyingContactId={verifyingContactId}
          onRunIntegrityCheck={handleRunIntegrityCheck}
          onVerifySingleContact={handleVerifySingleContact}
          onPurgeContacts={handlePurgeContacts}
          onUpdateContactEmails={handleUpdateContactEmails}
          onClearIntegrityReport={() => saveIntegrityReport(null)}
          onExcludeDeadDomains={handleExcludeDeadDomains}
          selectedContactIds={selectedContactIds}
          onClearSelectedContacts={() => setSelectedContactIds([])}
          onToggleSelectAllOnPage={handleToggleSelectAllOnPage}
          onToggleSelectContact={handleToggleSelectContact}
          bulkEditField={bulkEditField}
          onBulkEditFieldChange={setBulkEditField}
          bulkEditValue={bulkEditValue}
          onBulkEditValueChange={setBulkEditValue}
          onBulkUpdate={handleBulkUpdate}
          onBulkDelete={handleBulkDelete}
          editingContactId={editingContactId}
          editingEmail={editingEmail}
          editingName={editingName}
          editingCompany={editingCompany}
          editingTags={editingTags}
          newTagInput={newTagInput}
          onStartEditContact={handleStartEditContact}
          onSaveEditContact={handleSaveEditContact}
          onCancelEditContact={() => setEditingContactId(null)}
          onEditingEmailChange={setEditingEmail}
          onEditingNameChange={setEditingName}
          onEditingCompanyChange={setEditingCompany}
          onEditingTagsChange={setEditingTags}
          onNewTagInputChange={setNewTagInput}
          onDeleteContact={handleDeleteContact}
          blacklist={blacklist}
          onBlacklistChange={setBlacklist}
          suppressionList={suppressionList}
          suppressionAuditLog={suppressionAuditLog}
          onAddSuppressed={handleAddSuppressed}
          onRemoveSuppressed={handleRemoveSuppressed}
          onClearSuppressedByReason={handleClearSuppressedByReason}
          onImportEnrichedContacts={(newContacts) => {
            setRawContacts((prev) => {
              const existingEmails = new Set(
                prev.map((c) => (c.email || '').trim().toLowerCase())
              );
              const filtered = newContacts
                .filter((c) => c.email && !existingEmails.has(c.email.trim().toLowerCase()))
                .map((c, idx) => ({
                  ...c,
                  _id:
                    c._id ||
                    `enriched_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 7)}`,
                }));
              return [...prev, ...filtered];
            });
            setContactsSubTab('list');
          }}
          addToast={addToast}
        />
      )}

      {activeWorkspace === 'studio' && (
        <StudioPage
          onNavigate={navigateWorkspace}
          contacts={contacts}
          filteredContacts={filteredContacts}
          blacklistedCount={blacklistedCount}
          crossCampaignSuppressedCount={crossCampaignSuppressedCount}
          searchQuery={searchQuery}
          selectedFilterTags={selectedFilterTags}
          availableVariables={availableVariables}
          subjects={subjects}
          onSubjectsChange={setSubjects}
          isAbTesting={isAbTesting}
          onAbTestingChange={setIsAbTesting}
          body={body}
          onBodyChange={setBody}
          bcc={bcc}
          onBccChange={setBcc}
          globalVariables={globalVariables}
          onGlobalVariablesChange={setGlobalVariables}
          attachments={attachments}
          attachmentInputRef={attachmentInputRef}
          onAttachmentUpload={handleAttachmentUpload}
          onRemoveAttachment={removeAttachment}
          trackClicks={trackClicks}
          onTrackClicksChange={setTrackClicks}
          requestReadReceipt={requestReadReceipt}
          onRequestReadReceiptChange={setRequestReadReceipt}
          includeUnsubscribe={includeUnsubscribe}
          onIncludeUnsubscribeChange={setIncludeUnsubscribe}
          autoSuggestEnabled={autoSuggestEnabled}
          onAutoSuggestEnabledChange={setAutoSuggestEnabled}
          isGeneratingSuggestions={isGeneratingSuggestions}
          suggestionsError={suggestionsError}
          suggestedSubjects={suggestedSubjects}
          onGenerateSubjectSuggestions={handleGenerateSubjectSuggestions}
          onAddSuggestedSubject={handleAddSuggestedSubject}
          missingPlaceholderKeys={missingPlaceholderKeys}
          hasDraftContent={hasDraftContent}
          isDraftComplete={isDraftComplete}
          previewIndex={previewIndex}
          onPreviewIndexChange={setPreviewIndex}
          renderPreview={renderPreview}
          scheduledDate={scheduledDate}
          onScheduledDateChange={setScheduledDate}
          delaySeconds={delaySeconds}
          onDelaySecondsChange={setDelaySeconds}
          warmupMode={warmupMode}
          onWarmupModeChange={setWarmupMode}
          enableCircuitBreaker={enableCircuitBreaker}
          onEnableCircuitBreakerChange={(val) => {
            setEnableCircuitBreaker(val);
            localStorage.setItem('circuit_breaker_enabled', String(val));
          }}
          bounceThresholdPercent={bounceThresholdPercent}
          onBounceThresholdPercentChange={(val) => {
            setBounceThresholdPercent(val);
            localStorage.setItem('circuit_breaker_threshold', String(val));
          }}
          openEvents={engagementStats?.openEvents || []}
          isAuthReady={isAuthReady}
          isSigningIn={isSigningIn}
          onGoogleSignIn={handleGoogleSignIn}
          sending={sending}
          waitingToStart={waitingToStart}
          scheduledAtMs={scheduledAtMs}
          campaignActive={campaignActive}
          campaignPaused={campaignPaused}
          campaignContacts={campaignContacts}
          results={results}
          error={error}
          circuitBreakerTriggered={circuitBreakerTriggered}
          circuitBreakerDetails={circuitBreakerDetails}
          onOverrideCircuitBreaker={() => {
            setCircuitBreakerTriggered(false);
            handleResumeCampaign();
            addToast('Circuit breaker override applied. Resuming campaign sending...', 'info');
          }}
          onPauseCampaign={handlePauseCampaign}
          onResumeCampaign={handleResumeCampaign}
          onCancelCampaign={handleCancelCampaign}
          onConfirmSend={handleSend}
          onOpenIvoragraphicaModal={() => setShowIvoragraphicaModal(true)}
          onOpenAITemplateModal={() => setShowAITemplateModal(true)}
          onOpenAIWebsiteBodyWriterModal={() => setShowAIWebsiteBodyWriterModal(true)}
          onOpenTemplateGalleryModal={() => setShowTemplateGalleryModal(true)}
          onOpenSaveTemplateModal={() => setShowSaveTemplateModal(true)}
          addToast={addToast}
        />
      )}

      {activeWorkspace === 'inbox' && (
        <InboxFollowUpsPage
          contacts={contacts}
          trackedSentCount={engagementStats?.sent ?? 0}
          completedCampaignCount={campaignHistory.length}
          onTriggerFollowUp={(seq, targetContacts) => {
            setSubjects([seq.subject]);
            setBody(seq.body);
            navigateWorkspace('studio');
            addToast(
              `Staged Follow-up Step #${seq.stepNumber} into composer for ${targetContacts.length} non-replied contacts.`,
              'success'
            );
          }}
          onNavigate={navigateWorkspace}
          addToast={addToast}
        />
      )}

      {activeWorkspace === 'analytics' && (
        <AnalyticsPage
          contacts={contacts}
          filteredContactsCount={filteredContacts.length}
          results={results}
          activeTab={activeTab}
          onSetActiveTab={setActiveTab}
          engagementStats={engagementStats}
          engagementLoading={engagementLoading}
          engagementError={engagementError}
          engagementUpdatedAt={engagementUpdatedAt}
          onRefreshEngagement={fetchEngagement}
          isAuthReady={isAuthReady}
          campaignHistory={campaignHistory}
          campaignStartTime={campaignStartTime}
          campaignEndTime={campaignEndTime}
          nowTick={nowTick}
          onExportResults={handleExportResults}
          onDownloadCampaignHistory={handleDownloadCampaignHistory}
          onClearHistory={handleClearHistory}
          onSuppressOptOut={(email, source) => {
            handleAddSuppressed(email, 'unsubscribed', source);
            addToast(`Added ${email} to protected opt-outs.`, 'info');
          }}
          onNavigateStudio={() => navigateWorkspace('studio')}
          addToast={addToast}
        />
      )}

      {activeWorkspace === 'settings' && (
        <WorkspaceSettingsPage
          isAuthReady={isAuthReady}
          hasGmailToken={hasGmailToken}
          authUserEmail={authUserEmail}
          oauthMetadata={oauthMetadata}
          isSigningIn={isSigningIn}
          onGoogleSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
          theme={theme}
          onToggleTheme={toggleTheme}
          onWorkspaceChange={(info) => setActiveWorkspaceInfo(info)}
          addToast={addToast}
        />
      )}

      {/* Save Template Modal */}
      {showSaveTemplateModal && (
        <div
          className="fixed inset-0 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSaveTemplateModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-template-title"
            className="bg-[var(--surface)] rounded-[var(--radius-lg)] shadow-[var(--shadow-lg)] border border-[var(--border)] p-6 w-full max-w-sm"
          >
            <h3
              id="save-template-title"
              className="text-[16px] font-semibold text-[var(--text-primary)] mb-4"
            >
              Save Template
            </h3>
            <div className="flex flex-col gap-3">
              <label
                className="text-[13px] font-medium text-[var(--text-secondary)]"
                htmlFor="templateName"
              >
                Template Name
              </label>
              <input
                id="templateName"
                type="text"
                placeholder="e.g. Welcome Email v2"
                className="w-full h-10 px-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[14px] text-[var(--text-primary)] focus-ring"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newTemplateName.trim()) handleSaveTemplate();
                }}
                autoFocus
              />
              <div className="flex justify-end gap-2 mt-4">
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => setShowSaveTemplateModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleSaveTemplate}
                  disabled={!newTemplateName.trim()}
                >
                  Save Template
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showTemplateGalleryModal && (
        <TemplateGalleryModal
          templates={templates}
          onLoadTemplate={(t) => {
            handleLoadTemplate(t);
            setShowTemplateGalleryModal(false);
          }}
          onDeleteTemplate={handleDeleteTemplate}
          onClose={() => setShowTemplateGalleryModal(false)}
        />
      )}

      {/* CSV Column Mapping Modal with Pre-Commit Breakdown */}
      {showMappingModal && (
        <div
          className="fixed inset-0 bg-black/55 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMappingModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="csv-mapping-title"
            className="bg-[var(--surface)] rounded-[var(--radius-lg)] shadow-[var(--shadow-lg)] border border-[var(--border)] max-w-lg w-full overflow-hidden"
          >
            <div className="bg-[var(--surface-subtle)] border-b border-[var(--border)] px-6 py-4">
              <h3
                id="csv-mapping-title"
                className="text-[16px] font-semibold text-[var(--text-primary)]"
              >
                Map CSV Columns
              </h3>
              <p className="text-[12.5px] text-[var(--text-secondary)] mt-1">
                Link standard fields to your CSV headers and inspect deduplication and suppression
                filters before importing.
              </p>
            </div>

            <div className="p-6 flex flex-col gap-4 max-h-[75vh] overflow-y-auto">
              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Email Address Column <span className="text-[var(--danger)]">*</span>
                </label>
                <select
                  className="w-full h-10 px-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13.5px] text-[var(--text-primary)] focus-ring"
                  value={columnMapping.email}
                  onChange={(e) =>
                    setColumnMapping({ ...columnMapping, email: e.target.value })
                  }
                >
                  <option value="">-- Select Column --</option>
                  {csvHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Name Column{' '}
                  <span className="text-[var(--text-muted)] text-[12px] font-normal">
                    (Optional, maps to {'{{name}}'})
                  </span>
                </label>
                <select
                  className="w-full h-10 px-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13.5px] text-[var(--text-primary)] focus-ring"
                  value={columnMapping.name}
                  onChange={(e) =>
                    setColumnMapping({ ...columnMapping, name: e.target.value })
                  }
                >
                  <option value="">-- Do Not Map --</option>
                  {csvHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Company Column{' '}
                  <span className="text-[var(--text-muted)] text-[12px] font-normal">
                    (Optional, maps to {'{{company}}'})
                  </span>
                </label>
                <select
                  className="w-full h-10 px-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13.5px] text-[var(--text-primary)] focus-ring"
                  value={columnMapping.company}
                  onChange={(e) =>
                    setColumnMapping({ ...columnMapping, company: e.target.value })
                  }
                >
                  <option value="">-- Do Not Map --</option>
                  {csvHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Tags Column{' '}
                  <span className="text-[var(--text-muted)] text-[12px] font-normal">
                    (Optional, comma-separated)
                  </span>
                </label>
                <select
                  className="w-full h-10 px-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13.5px] text-[var(--text-primary)] focus-ring"
                  value={columnMapping.tags || ''}
                  onChange={(e) =>
                    setColumnMapping({ ...columnMapping, tags: e.target.value })
                  }
                >
                  <option value="">-- Do Not Map --</option>
                  {csvHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>

              {/* Pre-Commit Summary Breakdown */}
              {rawParsedData.length > 0 && (
                <div className="bg-[var(--surface-subtle)] border border-[var(--border)] rounded-[var(--radius-md)] p-3.5 flex flex-col gap-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Pre-Import Summary Breakdown
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <div className="flex items-center justify-between gap-2 bg-[var(--surface)] px-2.5 py-1.5 rounded border border-[var(--border)]">
                      <span className="text-[var(--text-secondary)]">Total CSV rows</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                        {csvImportSummary.totalRows}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[var(--surface)] px-2.5 py-1.5 rounded border border-[var(--border)]">
                      <span className="text-[var(--text-secondary)]">Valid email rows</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                        {csvImportSummary.validEmailRows}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[var(--surface)] px-2.5 py-1.5 rounded border border-[var(--border)]">
                      <span className="text-[var(--text-secondary)]">Duplicates in CSV</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--warning-text)]">
                        {csvImportSummary.duplicateEmailsInCsv}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[var(--surface)] px-2.5 py-1.5 rounded border border-[var(--border)]">
                      <span className="text-[var(--text-secondary)]">Suppressed / blacklisted</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--danger-text)]">
                        {csvImportSummary.alreadySuppressedOrBlacklisted}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-[13px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Net eligible to import
                    </span>
                    <span className="font-mono tabular-nums font-bold text-[var(--success-text)]">
                      {csvImportSummary.netEligibleToImport}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-[var(--border)] text-[12px] font-mono text-[var(--text-secondary)] flex flex-col gap-1">
                    <div className="text-[11px] font-sans font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      First Row Preview
                    </div>
                    <div className="truncate">
                      Email: {rawParsedData[0][columnMapping.email] || '—'}
                    </div>
                    <div className="truncate">
                      Name: {rawParsedData[0][columnMapping.name] || '—'} · Company:{' '}
                      {rawParsedData[0][columnMapping.company] || '—'}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-[var(--surface-subtle)] border-t border-[var(--border)] px-6 py-4 flex justify-end gap-2.5">
              <Button variant="outline" size="md" onClick={() => setShowMappingModal(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={handleConfirmMapping}
                disabled={!columnMapping.email}
              >
                Confirm Mapping
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* AI Template Generator Modal */}
      <AITemplateGeneratorModal
        isOpen={showAITemplateModal}
        onClose={() => setShowAITemplateModal(false)}
        onApplyTemplate={(chosenSubject, generatedBody, allSubjects) => {
          setBody(generatedBody);
          if (allSubjects && allSubjects.length > 1) {
            setSubjects(allSubjects);
            setIsAbTesting(true);
          } else {
            setSubjects([chosenSubject]);
          }
        }}
        addToast={addToast}
      />

      {/* AI Website Body Writer Modal */}
      <AIWebsiteBodyWriterModal
        isOpen={showAIWebsiteBodyWriterModal}
        onClose={() => setShowAIWebsiteBodyWriterModal(false)}
        onApplyBody={(generatedBody, generatedSubject) => {
          setBody(generatedBody);
          if (generatedSubject) {
            setSubjects([generatedSubject]);
          }
        }}
        addToast={addToast}
      />

      {/* Ivoragraphica Studio Bulk Personalizer Modal */}
      <IvoragraphicaStudioGeneratorModal
        isOpen={showIvoragraphicaModal}
        onClose={() => setShowIvoragraphicaModal(false)}
        campaignContacts={contacts}
        onApplyEmail={(subject, generatedBody) => {
          setBody(generatedBody);
          setSubjects([subject]);
        }}
        addToast={addToast}
      />

      {/* Clear Form Confirmation Dialog */}
      <ConfirmDialog
        isOpen={showClearConfirm}
        tone="danger"
        title="Clear Current Draft & Contacts?"
        description="This clears your active draft subject, body, scheduling fields, and loaded CSV audience from this workspace. Your saved templates, campaign history, and suppression memory remain protected."
        details={[
          { label: 'Active contacts to clear', value: contacts.length },
          { label: 'Draft body characters', value: body.trim().length },
        ]}
        confirmLabel="Clear Workspace Draft"
        onCancel={() => setShowClearConfirm(false)}
        onConfirm={() => {
          setShowClearConfirm(false);
          handleClearForm();
        }}
      />
    </AppShell>
  );
}
