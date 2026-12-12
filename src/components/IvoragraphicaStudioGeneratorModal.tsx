import React, { useState, useMemo, useEffect } from 'react';
import {
  Camera,
  Wand2,
  X,
  Loader2,
  Copy,
  Check,
  ArrowRight,
  Upload,
  CheckCircle2,
  AlertCircle,
  Clock,
  Download,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  Send,
  Search,
  Mail,
  SlidersHorizontal,
  MessageCircle,
  RefreshCw,
  LogOut,
  CheckSquare,
  Square,
  Ban,
  Plus,
  Users,
} from 'lucide-react';
import Papa from 'papaparse';
import { Contact } from '../types';
import {
  initGmailAuth,
  subscribeGmailAuth,
  googleGmailSignIn,
  logoutGmail,
  getGmailAccessToken,
  getFirebaseIdToken,
  getAuthBearerToken,
  clearGmailAccessToken,
  getGmailAuthUser,
  getActiveWorkspaceId,
} from '../lib/gmailAuth';
import { parseApiJson, parseApiJsonOrThrow } from '../lib/apiResponse';
import {
  loadUserProspectsFromFirestore,
  saveUserProspectToFirestore,
} from '../lib/firebase';
import { GoogleSignInButton } from './GoogleSignInButton';
import { evaluateTimezoneWindow } from '../lib/timezoneWindows';
import { evaluate10Rules, QAChecklist10 } from '../lib/studioQa';
export { evaluate10Rules };
export type { QAChecklist10 };

export interface ProspectItem {
  id: string;
  Contact_Name: string;
  Company: string;
  Industry: string;
  Status: 'FAILED' | 'SENT' | 'PENDING' | 'STAGED';
  Founder_Background: string;
  Key_Facts: string;
  Visual_Gap: string;
  Outreach_Angle: string;
  Timezone: string;
  tier: 1 | 2 | 3 | 4;
  email?: string;
  originalBouncedEmail?: string;
  generatedSubject?: string;
  generatedBody?: string;
  generatedPs?: string;
  dmScript?: string;
  openingHook?: string;
  wordCount?: number;
  activeTone?: 'founder' | 'editorial' | 'dtc' | 'craft';
  voiceSettings?: {
    warmth: number;
    storytelling: number;
    creativeFocus: number;
  };
  needsClarification?: boolean;
  clarificationNote?: string;
  excludedFromBatch?: boolean;
  aiAuthored?: boolean;
  lastDispatchedAt?: number;
  gmailMessageId?: string;
  isGenerating?: boolean;
  domainDnsStatus?: {
    mxRecordsFound: boolean;
    aRecordFallback: boolean;
    smtpStatus?: string;
    isCatchAll?: boolean;
    reason?: string;
    checkedEmail?: string;
  };
  aiChecklistOverrides?: Partial<QAChecklist10>;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onApplyEmail: (subject: string, body: string) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  campaignContacts?: Contact[];
}

const DEFAULT_VOICE_SETTINGS = {
  warmth: 65,
  storytelling: 60,
  creativeFocus: 50,
};

export const IvoragraphicaStudioGeneratorModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onApplyEmail,
  addToast,
  campaignContacts = [],
}) => {
  const [prospects, setProspects] = useState<ProspectItem[]>([]);
  const [selectedProspectId, setSelectedProspectId] = useState<string>('');
  const [filterSegment, setFilterSegment] = useState<
    'ALL' | 'RECOVERY' | 'CLARIFY' | 'IN_WINDOW' | 'FOLLOWUP'
  >('ALL');
  const [filterTier, setFilterTier] = useState<number | 'ALL'>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [isBatchGenerating, setIsBatchGenerating] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedDmId, setCopiedDmId] = useState<string | null>(null);
  const [showVoiceSliders, setShowVoiceSliders] = useState<boolean>(true);
  const [activeEditorTab, setActiveEditorTab] = useState<'email' | 'dm'>('email');
  const [isVerifyingMailbox, setIsVerifyingMailbox] = useState<boolean>(false);
  const [isRepairingQa, setIsRepairingQa] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  // Manual prospect entry modal state
  const [showAddProspectForm, setShowAddProspectForm] = useState<boolean>(false);
  const [newProspectForm, setNewProspectForm] = useState({
    Company: '',
    Contact_Name: '',
    email: '',
    Industry: 'Fashion',
    Status: 'PENDING' as ProspectItem['Status'],
    Visual_Gap: '',
    Founder_Background: '',
    Key_Facts: '',
    Outreach_Angle: '',
    Timezone: 'EST (Best call: 10am-2pm)',
  });

  // Google Workspace OAuth session state (token stays in memory only)
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(null);
  const [hasGmailToken, setHasGmailToken] = useState<boolean>(false);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);

  // Confirmation modal for direct Gmail sending (carries stable dispatchId for atomic idempotency)
  const [sendConfirmation, setSendConfirmation] = useState<{
    mode: 'single' | 'batch';
    recipients: ProspectItem[];
    dispatchId: string;
  } | null>(null);
  const [isDispatchingGmail, setIsDispatchingGmail] = useState<boolean>(false);

  useEffect(() => {
    const unsubAuth = initGmailAuth();
    const unsubSub = subscribeGmailAuth(({ user, accessToken }) => {
      setAuthUserEmail(user?.email || null);
      setHasGmailToken(Boolean(accessToken));
    });
    return () => {
      unsubAuth();
      unsubSub();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => setNowTick(Date.now()), 30000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBatchGenerating && !isDispatchingGmail && !sendConfirmation) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, isBatchGenerating, isDispatchingGmail, sendConfirmation, onClose]);

  const persistProspectCloud = (p: ProspectItem) => {
    const uid = getGmailAuthUser()?.uid;
    if (!uid) return;
    void saveUserProspectToFirestore(uid, {
      id: p.id,
      email: p.email || '',
      contactName: p.Contact_Name || undefined,
      company: p.Company || 'Unknown',
      industry: p.Industry || undefined,
      status: p.Status,
      generatedSubject: p.generatedSubject || undefined,
      generatedBody: p.generatedBody || undefined,
      needsClarification: Boolean(p.needsClarification),
    }).catch((err) => {
      console.error('Studio prospect sync failed:', err);
    });
  };

  useEffect(() => {
    const uid = getGmailAuthUser()?.uid;
    if (!isOpen || !uid || prospects.length > 0) return;
    let active = true;
    loadUserProspectsFromFirestore(uid)
      .then((saved) => {
        if (!active || saved.length === 0) return;
        const mapped: ProspectItem[] = saved.map((s) => ({
          id: s.id,
          Contact_Name: s.contactName || '',
          Company: s.company,
          Industry: s.industry || 'General DTC',
          Status: s.status === 'RECOVERED' ? 'STAGED' : s.status,
          Founder_Background: '',
          Key_Facts: '',
          Visual_Gap: '',
          Outreach_Angle: '',
          Timezone: 'EST (Best call: 10am-2pm)',
          tier: s.status === 'FAILED' ? 1 : s.status === 'SENT' ? 2 : s.needsClarification ? 4 : 3,
          email: s.email,
          generatedSubject: s.generatedSubject || '',
          generatedBody: s.generatedBody || '',
          needsClarification: Boolean(s.needsClarification),
          aiAuthored: Boolean(s.generatedBody),
        }));
        setProspects((prev) => (prev.length === 0 ? mapped : prev));
        setSelectedProspectId((prev) => prev || mapped[0].id);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, authUserEmail]);

  const currentProspect = useMemo(
    () => prospects.find((p) => p.id === selectedProspectId) || prospects[0],
    [prospects, selectedProspectId]
  );

  const currentTone = currentProspect?.activeTone || 'founder';
  const currentVoice = currentProspect?.voiceSettings || DEFAULT_VOICE_SETTINGS;

  const qaResult = useMemo(() => {
    if (!currentProspect) return null;
    return evaluate10Rules(currentProspect);
  }, [currentProspect]);

  const currentWindow = useMemo(() => {
    if (!currentProspect) return null;
    return evaluateTimezoneWindow(currentProspect.Timezone, new Date(nowTick));
  }, [currentProspect, nowTick]);

  // Batch counts for segment triage
  const segmentCounts = useMemo(() => {
    const now = new Date(nowTick);
    let recovery = 0;
    let clarify = 0;
    let inWindow = 0;
    let followup = 0;

    prospects.forEach((p) => {
      if (p.Status === 'FAILED') recovery++;
      if (p.needsClarification) clarify++;
      if (p.Status === 'SENT') followup++;
      if (
        !p.needsClarification &&
        !p.excludedFromBatch &&
        (p.Status === 'PENDING' || p.Status === 'STAGED') &&
        evaluateTimezoneWindow(p.Timezone, now).isWithinWindow
      ) {
        inWindow++;
      }
    });

    return { recovery, clarify, inWindow, followup };
  }, [prospects, nowTick]);

  const eligibleInWindowBatch = useMemo(() => {
    const now = new Date(nowTick);
    return prospects.filter((p) => {
      if (p.needsClarification || p.excludedFromBatch) return false;
      if (p.Status !== 'PENDING' && p.Status !== 'STAGED') return false;
      if (!p.email || !p.email.includes('@')) return false;
      const win = evaluateTimezoneWindow(p.Timezone, now);
      const qa = evaluate10Rules(p);
      return win.isWithinWindow && qa.allPassed;
    });
  }, [prospects, nowTick]);

  const filteredProspects = useMemo(() => {
    const now = new Date(nowTick);
    return prospects.filter((p) => {
      if (filterSegment === 'RECOVERY' && p.Status !== 'FAILED') return false;
      if (filterSegment === 'CLARIFY' && !p.needsClarification) return false;
      if (filterSegment === 'FOLLOWUP' && p.Status !== 'SENT') return false;
      if (filterSegment === 'IN_WINDOW' && !evaluateTimezoneWindow(p.Timezone, now).isWithinWindow) {
        return false;
      }
      if (filterTier !== 'ALL' && p.tier !== filterTier) return false;
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        return (
          p.Company.toLowerCase().includes(term) ||
          p.Contact_Name.toLowerCase().includes(term) ||
          p.Industry.toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [prospects, filterSegment, filterTier, searchTerm, nowTick]);

  if (!isOpen) return null;

  const collectAvoidOpenings = (excludeId: string): string[] => {
    return prospects
      .filter((p) => p.id !== excludeId && (p.openingHook || p.generatedBody))
      .slice(0, 10)
      .map((p) => {
        if (p.openingHook) return p.openingHook;
        const lines = (p.generatedBody || '').split('\n').map((l) => l.trim()).filter(Boolean);
        return lines[1] || lines[0] || '';
      })
      .filter(Boolean);
  };

  // Real Gemini 4 Hydrogen Generation for a single prospect
  const generateSingleWithAI = async (
    prospect: ProspectItem,
    options?: {
      toneOverride?: 'founder' | 'editorial' | 'dtc' | 'craft';
      voiceOverride?: { warmth: number; storytelling: number; creativeFocus: number };
      mode?: 'email' | 'dm' | 'repair';
      failingRules?: string[];
      silent?: boolean;
    }
  ): Promise<ProspectItem | null> => {
    if (!prospect.Contact_Name?.trim()) {
      if (!options?.silent) {
        addToast('Add the founder/contact name in the clarification bar before generating with AI.', 'warning');
      }
      return null;
    }

    const token = await getAuthBearerToken();
    if (!token) {
      if (!options?.silent) {
        addToast('Sign in with Google first to generate AI outreach drafts.', 'warning');
      }
      return null;
    }

    const tone = options?.toneOverride || prospect.activeTone || 'founder';
    const voiceSettings = options?.voiceOverride || prospect.voiceSettings || DEFAULT_VOICE_SETTINGS;
    const mode = options?.mode || 'email';

    setProspects((prev) =>
      prev.map((p) => (p.id === prospect.id ? { ...p, isGenerating: true } : p))
    );

    try {
      const response = await fetch('/api/ai-writer/ivoragraphica-studio', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          contactName: prospect.Contact_Name,
          company: prospect.Company,
          industry: prospect.Industry,
          status: prospect.Status,
          founderBackground: prospect.Founder_Background,
          keyFacts: prospect.Key_Facts,
          visualGap: prospect.Visual_Gap,
          outreachAngle: prospect.Outreach_Angle,
          timezone: prospect.Timezone,
          tone,
          voiceSettings,
          avoidOpenings: collectAvoidOpenings(prospect.id),
          mode,
          existingSubject: prospect.generatedSubject || '',
          existingBody: prospect.generatedBody || '',
          failingRules: options?.failingRules || [],
        }),
      });

      const data = await parseApiJsonOrThrow(response, 'Failed to generate AI personalized draft.');

      const updatedItem: ProspectItem = {
        ...prospect,
        activeTone: tone,
        voiceSettings,
        generatedSubject: data.subject ?? prospect.generatedSubject,
        generatedBody: data.body ?? prospect.generatedBody,
        generatedPs: data.ps ?? prospect.generatedPs,
        dmScript: data.dmScript ?? prospect.dmScript,
        openingHook: data.openingHook ?? prospect.openingHook,
        wordCount: data.wordCount ?? (data.body ? String(data.body).trim().split(/\s+/).length : prospect.wordCount),
        aiChecklistOverrides: data.qaChecklist || prospect.aiChecklistOverrides,
        aiAuthored: true,
        isGenerating: false,
      };

      setProspects((prev) =>
        prev.map((p) => (p.id === prospect.id ? updatedItem : p))
      );
      persistProspectCloud(updatedItem);

      if (!options?.silent) {
        addToast(
          mode === 'dm'
            ? `Generated Instagram DM / WhatsApp script for ${prospect.Company}.`
            : mode === 'repair'
            ? `Repaired QA rules for ${prospect.Company} using Gemini AI.`
            : `Generated unique AI draft for ${prospect.Company}.`,
          'success'
        );
      }

      return updatedItem;
    } catch (err: any) {
      setProspects((prev) =>
        prev.map((p) => (p.id === prospect.id ? { ...p, isGenerating: false } : p))
      );
      if (!options?.silent) {
        addToast(err?.message || `AI generation failed for ${prospect.Company}.`, 'error');
      }
      return null;
    }
  };

  // Batch AI Generation across filtered prospects (excludes unclarified/excluded rows)
  const handleBatchGenerateAI = async () => {
    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to run batch AI generation.', 'warning');
      return;
    }
    const targets = filteredProspects.filter((p) => !p.needsClarification && !p.excludedFromBatch);
    if (targets.length === 0) {
      addToast('No clarified, active prospects in the current filter to generate.', 'warning');
      return;
    }

    setIsBatchGenerating(true);
    setBatchProgress({ done: 0, total: targets.length });
    let successCount = 0;
    let firstError: string | null = null;

    // Sequential/small batch ensures avoidOpenings accumulates so every draft stays structurally distinct
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const result = await generateSingleWithAI(target, { silent: true });
      if (result) {
        successCount++;
      } else if (!firstError) {
        firstError = `Failed starting at ${target.Company}. Check API key in Settings > Secrets.`;
      }
      setBatchProgress({ done: i + 1, total: targets.length });
      if (!result && i === 0) {
        // Abort early if API key or server fails on the very first call
        break;
      }
    }

    setIsBatchGenerating(false);
    setBatchProgress(null);

    if (successCount > 0) {
      addToast(
        `AI authored ${successCount} unique, non-repetitive email${successCount === 1 ? '' : 's'}.`,
        'success'
      );
    } else if (firstError) {
      addToast(firstError, 'error');
    }
  };

  const handleRepairFailingRules = async () => {
    if (!currentProspect || !qaResult || qaResult.allPassed) return;
    const failing = qaResult.rules.filter((r) => !r.passed).map((r) => `${r.label} (${r.hint})`);
    setIsRepairingQa(true);
    await generateSingleWithAI(currentProspect, {
      mode: 'repair',
      failingRules: failing,
    });
    setIsRepairingQa(false);
  };

  const handleVoiceSettingChange = (
    key: 'warmth' | 'storytelling' | 'creativeFocus',
    value: number
  ) => {
    if (!currentProspect) return;
    const newSettings = {
      ...(currentProspect.voiceSettings || DEFAULT_VOICE_SETTINGS),
      [key]: value,
    };
    setProspects((prev) =>
      prev.map((p) => (p.id === currentProspect.id ? { ...p, voiceSettings: newSettings } : p))
    );
  };

  const handleToneChange = async (tone: 'founder' | 'editorial' | 'dtc' | 'craft') => {
    if (!currentProspect) return;
    setProspects((prev) =>
      prev.map((p) => (p.id === currentProspect.id ? { ...p, activeTone: tone } : p))
    );
    await generateSingleWithAI(currentProspect, { toneOverride: tone });
  };

  const handleUpdateField = (field: keyof ProspectItem, value: any) => {
    if (!currentProspect) return;
    setProspects((prev) =>
      prev.map((p) => {
        if (p.id !== currentProspect.id) return p;
        const updated = { ...p, [field]: value };
        if (field === 'generatedBody') {
          const text = String(value || '').trim();
          updated.wordCount = text ? text.split(/\s+/).length : 0;
        }
        return updated;
      })
    );
  };

  const handleMarkClarified = () => {
    if (!currentProspect) return;
    setProspects((prev) =>
      prev.map((p) =>
        p.id === currentProspect.id
          ? {
              ...p,
              needsClarification: false,
              excludedFromBatch: false,
              clarificationNote: '',
            }
          : p
      )
    );
    addToast(`Clarified ${currentProspect.Company} and unlocked for outreach.`, 'success');
  };

  const handleVerifyMailbox = async () => {
    if (!currentProspect?.email) {
      addToast('Enter an email address first to check domain DNS.', 'warning');
      return;
    }
    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to check domain MX & DNS records.', 'warning');
      return;
    }
    setIsVerifyingMailbox(true);
    try {
      const checkedEmail = currentProspect.email.trim().toLowerCase();
      const res = await fetch('/api/verify-mailbox', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email: checkedEmail }),
      });
      const data = await parseApiJsonOrThrow(res, 'Domain DNS check failed.');

      const mxActive = Boolean(data.syntaxValid && data.mxRecordsFound && !data.isDisposable);
      setProspects((prev) =>
        prev.map((p) =>
          p.id === currentProspect.id
            ? {
                ...p,
                domainDnsStatus: {
                  mxRecordsFound: Boolean(data.mxRecordsFound),
                  aRecordFallback: Boolean(data.aRecordFallback),
                  smtpStatus: data.smtpStatus || (mxActive ? 'MX Active · Mailbox Unknown' : 'Unreachable'),
                  isCatchAll: Boolean(data.isCatchAll),
                  reason: data.reason,
                  checkedEmail,
                },
              }
            : p
        )
      );
      addToast(
        mxActive
          ? `Domain MX active for @${checkedEmail.split('@')[1]} (individual mailbox existence remains unknown).`
          : `${checkedEmail}: ${data.reason || 'Domain lacks active MX records'}`,
        mxActive ? 'info' : 'warning'
      );
    } catch (err: any) {
      addToast(err?.message || 'Could not check domain DNS.', 'error');
    } finally {
      setIsVerifyingMailbox(false);
    }
  };

  // Google Auth handlers
  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const res = await googleGmailSignIn();
      if (res) {
        addToast(`Connected Gmail (${res.user.email}) for direct sending.`, 'success');
      }
    } catch (err: any) {
      addToast(err?.message || 'Google sign-in failed or was cancelled.', 'error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRequestDirectSendSingle = async () => {
    if (!currentProspect) return;
    if (currentProspect.needsClarification) {
      addToast('Resolve brand clarification before sending this email.', 'warning');
      return;
    }
    const cleanEmail = (currentProspect.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      addToast('Enter a valid recipient email address before sending.', 'warning');
      return;
    }
    if (currentProspect.Status === 'FAILED') {
      const bouncedEmail = (currentProspect.originalBouncedEmail || '').trim().toLowerCase();
      const changedToDifferentAddress = Boolean(bouncedEmail && cleanEmail !== bouncedEmail);
      const checkedNewEmailMx =
        currentProspect.domainDnsStatus?.mxRecordsFound &&
        currentProspect.domainDnsStatus?.checkedEmail === cleanEmail;
      if (!changedToDifferentAddress || !checkedNewEmailMx) {
        addToast(
          'Previously bounced (FAILED). Replace with a DIFFERENT recipient address and run domain MX check, or use Instagram DM / WhatsApp.',
          'warning'
        );
        return;
      }
    }
    if (!qaResult?.allPassed) {
      addToast('Pass all 10 QA rules (or click Fix Failing Rules) before direct send.', 'warning');
      return;
    }
    const token = await getGmailAccessToken();
    if (!token) {
      addToast('Click "Sign in with Google" in the top bar first to send via Gmail.', 'warning');
      return;
    }
    const dispatchId = `disp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setSendConfirmation({ mode: 'single', recipients: [currentProspect], dispatchId });
  };

  const handleRequestDirectSendBatch = async () => {
    if (eligibleInWindowBatch.length === 0) {
      addToast(
        'No prospects are currently both In Window (10am–2pm local) and passing all 10 QA rules.',
        'warning'
      );
      return;
    }
    const token = await getGmailAccessToken();
    if (!token) {
      addToast('Click "Sign in with Google" in the top bar first to send via Gmail.', 'warning');
      return;
    }
    const dispatchId = `disp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setSendConfirmation({ mode: 'batch', recipients: eligibleInWindowBatch, dispatchId });
  };

  const handleConfirmGmailDispatch = async () => {
    if (!sendConfirmation) return;
    const token = await getGmailAccessToken();
    if (!token) {
      addToast('Gmail session expired. Please sign in with Google again.', 'warning');
      setSendConfirmation(null);
      return;
    }

    setIsDispatchingGmail(true);
    let sentCount = 0;
    const failedMessages: string[] = [];

    for (const target of sendConfirmation.recipients) {
      const firebaseIdToken = await getFirebaseIdToken();
      const wsId = getActiveWorkspaceId();
      try {
        const res = await fetch('/api/gmail/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...(firebaseIdToken ? { 'X-Firebase-Id-Token': firebaseIdToken } : {}),
            ...(wsId ? { 'X-Workspace-Id': wsId } : {}),
          },
          body: JSON.stringify({
            to: target.email,
            subject: target.generatedSubject || '',
            body: target.generatedBody || '',
            idempotencyKey: `${sendConfirmation.dispatchId}:${target.id}`,
            campaignId: 'ivoragraphica_studio',
            includeUnsubscribe: true,
            studioMode: true,
            qaContext: {
              Contact_Name: target.Contact_Name,
              Company: target.Company,
              Industry: target.Industry,
              Founder_Background: target.Founder_Background,
              Key_Facts: target.Key_Facts,
              Visual_Gap: target.Visual_Gap,
              Outreach_Angle: target.Outreach_Angle,
              needsClarification: Boolean(target.needsClarification),
            },
          }),
        });
        const parsed = await parseApiJson(res, `Failed sending to ${target.email}`);
        const data = parsed.data || {};

        if (res.status === 401) {
          clearGmailAccessToken();
          throw new Error('Gmail authorization expired. Please sign in again.');
        }

        if (!parsed.ok) {
          throw new Error(parsed.errorMessage || data.error || `Failed sending to ${target.email}`);
        }

        sentCount++;
        setProspects((prev) =>
          prev.map((p) =>
            p.id === target.id
              ? {
                  ...p,
                  Status: 'SENT',
                  lastDispatchedAt: Date.now(),
                  gmailMessageId: data.messageId,
                }
              : p
          )
        );
        persistProspectCloud({ ...target, Status: 'SENT' });
      } catch (err: any) {
        failedMessages.push(`${target.Company}: ${err?.message || 'Send failed'}`);
        if (err?.message?.includes('expired')) break;
      }
    }

    setIsDispatchingGmail(false);
    setSendConfirmation(null);

    if (sentCount > 0) {
      addToast(
        `Sent ${sentCount} personalized email${sentCount === 1 ? '' : 's'} directly via Gmail!`,
        'success'
      );
    }
    if (failedMessages.length > 0) {
      addToast(failedMessages[0], 'error');
    }
  };

  // Secondary manual dispatch helpers
  const handleCopyForGmail = async (prospect: ProspectItem) => {
    const emailText = `SUBJECT: ${prospect.generatedSubject || ''}\n\n${prospect.generatedBody || ''}`;
    try {
      await navigator.clipboard.writeText(emailText);
      setCopiedId(prospect.id);
      setProspects((prev) =>
        prev.map((p) =>
          p.id === prospect.id ? { ...p, Status: 'STAGED', lastDispatchedAt: Date.now() } : p
        )
      );
      addToast('Copied for Gmail! Status updated to STAGED.', 'success');
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      addToast('Clipboard permission denied. Select and copy the draft text manually.', 'error');
    }
  };

  const handleCopyDm = async (prospect: ProspectItem) => {
    if (!prospect.dmScript) return;
    try {
      await navigator.clipboard.writeText(prospect.dmScript);
      setCopiedDmId(prospect.id);
      addToast(`Copied Instagram DM / WhatsApp recovery script for ${prospect.Company}!`, 'success');
      setTimeout(() => setCopiedDmId(null), 2500);
    } catch {
      addToast('Clipboard permission denied. Select and copy the DM script manually.', 'error');
    }
  };

  const handleOpenGmailWeb = (prospect: ProspectItem) => {
    const to = (prospect.email || '').trim();
    if (!to || !to.includes('@')) {
      addToast('Enter a verified founder email address before opening Gmail Web compose.', 'warning');
      return;
    }
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(prospect.generatedSubject || '')}&body=${encodeURIComponent(prospect.generatedBody || '')}`;
    setProspects((prev) =>
      prev.map((p) =>
        p.id === prospect.id ? { ...p, Status: 'STAGED', lastDispatchedAt: Date.now() } : p
      )
    );
    window.open(gmailUrl, '_blank', 'noopener,noreferrer');
    addToast(`Opened Gmail Web compose for ${prospect.Company} (marked STAGED until sent).`, 'info');
  };

  const handleOpenMailApp = (prospect: ProspectItem) => {
    const to = (prospect.email || '').trim();
    if (!to || !to.includes('@')) {
      addToast('Enter a verified founder email address before opening Mail App.', 'warning');
      return;
    }
    const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(prospect.generatedSubject || '')}&body=${encodeURIComponent(prospect.generatedBody || '')}`;
    setProspects((prev) =>
      prev.map((p) =>
        p.id === prospect.id ? { ...p, Status: 'STAGED', lastDispatchedAt: Date.now() } : p
      )
    );
    window.location.href = mailtoUrl;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const parsedRows: ProspectItem[] = (results.data as any[]).map((row, idx) => {
          const rawStatus = String(row.Status || row.status || 'PENDING').toUpperCase();
          const status: ProspectItem['Status'] =
            rawStatus.includes('FAIL')
              ? 'FAILED'
              : rawStatus.includes('SENT')
              ? 'SENT'
              : rawStatus.includes('STAGED')
              ? 'STAGED'
              : 'PENDING';

          const company = String(row.Company || row.Brand || row.company || '').trim();
          const contact = String(row.Contact_Name || row.Founder || row.Name || row.contact || '').trim();
          const email = String(row.Email || row.email || '').trim();
          const visualGap = String(row.Visual_Gap || row.Gap || '').trim();
          const confidenceStr = String(row.Confidence || row.Clarification || row.Notes || '').toUpperCase();
          const rowText = JSON.stringify(row).toUpperCase();

          const missingFields: string[] = [];
          if (!company) missingFields.push('Company');
          if (!contact) missingFields.push('Founder Name');
          if (!email || !email.includes('@')) missingFields.push('Email');
          if (visualGap.length < 12) missingFields.push('Visual Gap');

          const needsClarification =
            rowText.includes('NEEDS CLARIFICATION') ||
            confidenceStr.includes('LOW') ||
            missingFields.length > 0;

          let tier: 1 | 2 | 3 | 4 = 3;
          if (status === 'FAILED') tier = 1;
          else if (status === 'SENT') tier = 2;
          else if (needsClarification) tier = 4;

          const customNote = String(row.Clarification_Note || row.Notes || '').trim();
          const derivedNote =
            customNote ||
            (missingFields.length > 0
              ? `Missing or incomplete fields: ${missingFields.join(', ')}`
              : 'Flagged for brand clarification before outreach');

          return {
            id: `uploaded-${idx}-${Date.now()}`,
            Contact_Name: contact,
            Company: company || `Unverified Row ${idx + 1}`,
            Industry: String(row.Industry || row.Vertical || 'General DTC').trim(),
            Status: status,
            Founder_Background: String(row.Founder_Background || row.Background || '').trim(),
            Key_Facts: String(row.Key_Facts || row.Facts || '').trim(),
            Visual_Gap: visualGap,
            Outreach_Angle: String(row.Outreach_Angle || row.Angle || '').trim(),
            Timezone: String(row.Timezone || row.Best_Call_Time || 'EST (Best call: 10am-2pm)').trim(),
            tier,
            email,
            originalBouncedEmail: status === 'FAILED' ? email : undefined,
            activeTone: 'founder',
            voiceSettings: { ...DEFAULT_VOICE_SETTINGS },
            needsClarification,
            clarificationNote: needsClarification ? derivedNote : '',
            excludedFromBatch: needsClarification,
            generatedSubject: String(row.Subject || '').trim(),
            generatedBody: String(row.Body || '').trim(),
            generatedPs: String(row.PS || '').trim(),
            aiAuthored: Boolean(row.Body),
            wordCount: row.Body ? String(row.Body).trim().split(/\s+/).length : 0,
          };
        });

        if (parsedRows.length > 0) {
          setUploadedFileName(file.name);
          setProspects(parsedRows);
          setSelectedProspectId(parsedRows[0].id);
          const unclearCount = parsedRows.filter((p) => p.needsClarification).length;
          const bouncedCount = parsedRows.filter((p) => p.Status === 'FAILED').length;
          addToast(
            `Loaded ${parsedRows.length} prospects (${bouncedCount} bounced, ${unclearCount} flagged for clarification). Click "AI Personalize Batch" to author custom pitches.`,
            'success'
          );
        } else {
          addToast('No valid rows found in uploaded CSV file.', 'warning');
        }
      },
      error: () => {
        addToast('Failed to parse uploaded CSV file.', 'error');
      },
    });
  };

  const handleAddManualProspect = (e: React.FormEvent) => {
    e.preventDefault();
    const company = newProspectForm.Company.trim();
    const contact = newProspectForm.Contact_Name.trim();
    const email = newProspectForm.email.trim();
    const visualGap = newProspectForm.Visual_Gap.trim();

    if (!company) {
      addToast('Enter a brand or company name.', 'warning');
      return;
    }

    const missingFields: string[] = [];
    if (!contact) missingFields.push('Founder Name');
    if (!email || !email.includes('@')) missingFields.push('Email');
    if (visualGap.length < 12) missingFields.push('Visual Gap');

    const needsClarification = missingFields.length > 0;
    const newId = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const status = newProspectForm.Status;
    let tier: 1 | 2 | 3 | 4 = 3;
    if (status === 'FAILED') tier = 1;
    else if (status === 'SENT') tier = 2;
    else if (needsClarification) tier = 4;

    const item: ProspectItem = {
      id: newId,
      Company: company,
      Contact_Name: contact,
      email,
      Industry: newProspectForm.Industry.trim() || 'General DTC',
      Status: status,
      Founder_Background: newProspectForm.Founder_Background.trim(),
      Key_Facts: newProspectForm.Key_Facts.trim(),
      Visual_Gap: visualGap,
      Outreach_Angle: newProspectForm.Outreach_Angle.trim(),
      Timezone: newProspectForm.Timezone.trim() || 'EST (Best call: 10am-2pm)',
      tier,
      originalBouncedEmail: status === 'FAILED' ? email : undefined,
      activeTone: 'founder',
      voiceSettings: { ...DEFAULT_VOICE_SETTINGS },
      needsClarification,
      clarificationNote: needsClarification
        ? `Complete missing fields before generating/sending: ${missingFields.join(', ')}`
        : '',
      excludedFromBatch: needsClarification,
    };

    setProspects((prev) => [item, ...prev]);
    persistProspectCloud(item);
    setSelectedProspectId(newId);
    setShowAddProspectForm(false);
    setNewProspectForm({
      Company: '',
      Contact_Name: '',
      email: '',
      Industry: 'Fashion',
      Status: 'PENDING',
      Visual_Gap: '',
      Founder_Background: '',
      Key_Facts: '',
      Outreach_Angle: '',
      Timezone: 'EST (Best call: 10am-2pm)',
    });
    addToast(
      needsClarification
        ? `Added ${company} (marked Unclear until missing fields are completed).`
        : `Added ${company} to Studio queue. Click "Generate Fresh AI Draft" to personalize.`,
      'success'
    );
  };

  const handleImportCampaignContacts = () => {
    if (!campaignContacts || campaignContacts.length === 0) {
      addToast('No contacts are currently loaded in BulkMail Pro.', 'warning');
      return;
    }

    const existingEmails = new Set(
      prospects.map((p) => (p.email || '').trim().toLowerCase()).filter(Boolean)
    );

    const imported: ProspectItem[] = [];
    campaignContacts.forEach((c, idx) => {
      const email = String(c.email || '').trim();
      if (!email || existingEmails.has(email.toLowerCase())) return;
      existingEmails.add(email.toLowerCase());

      const company = String(c.company || c.company_name || c.Company || c.Brand || '').trim();
      const contactName = String(c.name || c.Contact_Name || c.first_name || '').trim();
      const visualGap = String(c.visual_gap || c.Visual_Gap || '').trim();

      const missingFields: string[] = [];
      if (!company) missingFields.push('Company');
      if (!contactName) missingFields.push('Founder Name');
      if (visualGap.length < 12) missingFields.push('Visual Gap');
      const needsClarification = missingFields.length > 0;

      imported.push({
        id: `imported-${idx}-${Date.now()}`,
        Company: company || email.split('@')[1] || `Contact ${idx + 1}`,
        Contact_Name: contactName,
        email,
        Industry: String(c.industry || c.Industry || 'General DTC').trim(),
        Status: 'PENDING',
        Founder_Background: String(c.founder_background || c.Founder_Background || '').trim(),
        Key_Facts: String(c.key_facts || c.Key_Facts || '').trim(),
        Visual_Gap: visualGap,
        Outreach_Angle: String(c.outreach_angle || c.Outreach_Angle || '').trim(),
        Timezone: String(c.timezone || c.Timezone || 'EST (Best call: 10am-2pm)').trim(),
        tier: needsClarification ? 4 : 3,
        activeTone: 'founder',
        voiceSettings: { ...DEFAULT_VOICE_SETTINGS },
        needsClarification,
        clarificationNote: needsClarification
          ? `Add missing Studio dossier fields (${missingFields.join(', ')}) before AI personalization.`
          : '',
        excludedFromBatch: needsClarification,
      });
    });

    if (imported.length === 0) {
      addToast('All loaded campaign contacts are already in the Studio queue.', 'info');
      return;
    }

    setProspects((prev) => [...imported, ...prev]);
    if (!selectedProspectId) {
      setSelectedProspectId(imported[0].id);
    }
    addToast(
      `Imported ${imported.length} contact${imported.length === 1 ? '' : 's'} from campaign list.`,
      'success'
    );
  };

  const handleDownloadBlankCsvTemplate = () => {
    const headerOnly =
      'Company,Contact_Name,Email,Industry,Status,Founder_Background,Key_Facts,Visual_Gap,Outreach_Angle,Timezone\n';
    const blob = new Blob([headerOnly], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'ivoragraphica_studio_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast('Downloaded blank Studio CSV header template.', 'info');
  };

  const handleExportCSV = (filename?: string) => {
    if (prospects.length === 0) return;
    const exportData = prospects.map((p) => ({
      Company: p.Company,
      Contact_Name: p.Contact_Name,
      Email: p.email || '',
      Industry: p.Industry,
      Status: p.Status,
      Tier: p.tier,
      Needs_Clarification: p.needsClarification ? 'YES' : 'NO',
      Excluded_From_Batch: p.excludedFromBatch ? 'YES' : 'NO',
      Timezone: p.Timezone,
      Active_Tone: p.activeTone || 'founder',
      Subject: p.generatedSubject || '',
      Body: p.generatedBody || '',
      PS: p.generatedPs || '',
      Instagram_DM_Recovery: p.dmScript || '',
      BookingLink: 'ivoragraphica.lovable.app',
      WordCount: p.wordCount || 0,
      QA_Passed: `${evaluate10Rules(p).passedCount}/10`,
      Visual_Gap: p.Visual_Gap,
      Founder_Background: p.Founder_Background,
      Key_Facts: p.Key_Facts,
      Last_Dispatched: p.lastDispatchedAt ? new Date(p.lastDispatchedAt).toISOString() : '',
      Gmail_Message_ID: p.gmailMessageId || '',
    }));

    const csvStr = Papa.unparse(exportData);
    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const downloadName = filename || 'ivoragraphica_outreach_export.csv';
    link.setAttribute('download', downloadName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast(`Exported ${prospects.length} rows to ${downloadName}!`, 'success');
  };

  return (
    <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 z-50">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-[1380px] w-full shadow-2xl overflow-hidden flex flex-col h-[94vh]">
        {/* Top Studio Header Bar */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-amber-500/15 border border-amber-400/30 text-amber-300 rounded-lg shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight text-white truncate">
                Ivoragraphica Studio Outreach Workbench
              </h2>
              <p className="text-xs text-slate-300 flex items-center gap-2 flex-wrap">
                <span>AI-Authored Pitches</span>
                <span aria-hidden="true">·</span>
                <span>10-Rule QA Gate</span>
                <span aria-hidden="true">·</span>
                <span>Timezone-Matched Gmail Dispatch</span>
                {uploadedFileName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300 font-mono">{uploadedFileName}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            {!hasGmailToken ? (
              <GoogleSignInButton onClick={handleGoogleSignIn} loading={isSigningIn} label="Sign in with Google" />
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-200 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5">
                <span className="font-medium truncate max-w-[180px]">{authUserEmail || 'Gmail Ready'}</span>
                <button
                  type="button"
                  onClick={() => logoutGmail()}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  title="Sign out of Google"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {campaignContacts.length > 0 && (
              <button
                type="button"
                onClick={handleImportCampaignContacts}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                title="Import loaded contacts from the main campaign list"
              >
                <Users className="w-3.5 h-3.5" />
                Import Loaded ({campaignContacts.length})
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAddProspectForm(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Prospect
            </button>

            <label className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              Upload CSV
              <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
            </label>

            <button
              type="button"
              onClick={() => handleExportCSV('ivoragraphica_outreach_export.csv')}
              disabled={prospects.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 bg-amber-400 hover:bg-amber-500 disabled:opacity-40 text-slate-950 font-bold rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap"
              title="Export Studio prospects & drafts to CSV"
            >
              <Download className="w-3.5 h-3.5" />
              Export Studio CSV
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Column: Queue Triage & Prospect List */}
          <div className="lg:col-span-4 flex flex-col bg-slate-50 dark:bg-slate-900/60 overflow-hidden">
            {/* Search, Segmented Tabs & Batch AI Trigger */}
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-2.5 shrink-0 bg-white dark:bg-slate-900">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search founder, brand, or vertical..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              {/* Interactive Segment Filter Tabs */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
                {[
                  { id: 'ALL', label: `All (${prospects.length})` },
                  { id: 'RECOVERY', label: `Bounced (${segmentCounts.recovery})` },
                  { id: 'CLARIFY', label: `Unclear (${segmentCounts.clarify})` },
                  { id: 'IN_WINDOW', label: `In Window (${segmentCounts.inWindow})` },
                  { id: 'FOLLOWUP', label: `Follow-Up (${segmentCounts.followup})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterSegment(tab.id as any)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      filterSegment === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tier Filter + Batch AI Generate */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto">
                  {[
                    { label: 'All Tiers', val: 'ALL' },
                    { label: 'T1', val: 1 },
                    { label: 'T2', val: 2 },
                    { label: 'T3', val: 3 },
                    { label: 'T4', val: 4 },
                  ].map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => setFilterTier(t.val as any)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        filterTier === t.val
                          ? 'bg-slate-900 dark:bg-amber-400 text-white dark:text-slate-950'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleBatchGenerateAI}
                  disabled={isBatchGenerating}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-xs transition-colors shrink-0 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {isBatchGenerating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {batchProgress ? `${batchProgress.done}/${batchProgress.total}` : 'Writing...'}
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-3.5 h-3.5" /> AI Personalize Batch
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Prospect List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {filteredProspects.length === 0 ? (
                prospects.length === 0 ? (
                  <div className="p-8 text-center flex flex-col items-center gap-3">
                    <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      <Camera className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Your Studio queue is empty
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        Upload your outreach CSV, add a brand manually, or import contacts from the main campaign list.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setShowAddProspectForm(true)}
                        className="px-3 py-1.5 text-xs font-semibold bg-slate-900 dark:bg-amber-400 text-white dark:text-slate-950 rounded-lg cursor-pointer flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Prospect
                      </button>
                      {campaignContacts.length > 0 && (
                        <button
                          type="button"
                          onClick={handleImportCampaignContacts}
                          className="px-3 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-white dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1"
                        >
                          <Users className="w-3.5 h-3.5" /> Import ({campaignContacts.length})
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-8 text-center flex flex-col items-center gap-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No prospects match this filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setFilterSegment('ALL');
                        setFilterTier('ALL');
                        setSearchTerm('');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Clear Filters
                    </button>
                  </div>
                )
              ) : (
                filteredProspects.map((p) => {
                  const isSelected = p.id === currentProspect?.id;
                  const win = evaluateTimezoneWindow(p.Timezone, new Date(nowTick));
                  const qa = evaluate10Rules(p);

                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedProspectId(p.id)}
                      className={`px-4 py-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-slate-800 ring-1 ring-inset ring-amber-500/60'
                          : 'hover:bg-white/70 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                            {p.Company}
                            <span className="font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                              · {p.Contact_Name}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span>{p.Industry}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {win.localTimeStr} {win.tzAbbr}
                            </span>
                            {win.isWithinWindow && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  In Window
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span
                            className={`text-[11px] font-bold font-mono ${
                              p.Status === 'FAILED'
                                ? 'text-rose-600 dark:text-rose-400'
                                : p.Status === 'SENT'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : p.Status === 'STAGED'
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {p.Status}
                          </span>
                        </div>
                      </div>

                      <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-1">
                        {p.Visual_Gap || 'No visual gap noted yet'}
                      </p>

                      <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>
                          {p.isGenerating
                            ? 'AI authoring...'
                            : `${p.wordCount || 0} words · QA ${qa.passedCount}/10`}
                        </span>
                        {p.needsClarification ? (
                          <span className="text-amber-600 dark:text-amber-400 font-sans font-semibold flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> Needs Clarification
                          </span>
                        ) : p.excludedFromBatch ? (
                          <span className="text-slate-400 font-sans font-medium flex items-center gap-1">
                            <Ban className="w-3 h-3" /> Excluded
                          </span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400 font-sans font-semibold">
                            {p.aiAuthored ? 'AI Authored' : 'Ready'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Dossier, AI Tuning, Inline Editor, 10-Rule QA & Gmail Dispatch */}
          <div className="lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 overflow-y-auto p-5 gap-5">
            {currentProspect && qaResult && currentWindow ? (
              <>
                {/* Prospect Header + Live Timezone Window */}
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        {currentProspect.Company}
                      </h3>
                      <span className="text-slate-400">·</span>
                      <span className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                        {currentProspect.Contact_Name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                      <span>{currentProspect.Industry}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Local: {currentWindow.localTimeStr} {currentWindow.tzAbbr}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold flex items-center gap-1 ${
                          currentWindow.isWithinWindow
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {currentWindow.windowStatusLabel}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <input
                        type="email"
                        value={currentProspect.email || ''}
                        onChange={(e) => handleUpdateField('email', e.target.value)}
                        placeholder="founder@brand.com"
                        className="bg-transparent border-none text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none w-44"
                      />
                    </div>

                    <select
                      value={currentProspect.Status}
                      onChange={(e) => handleUpdateField('Status', e.target.value)}
                      className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <option value="PENDING">PENDING</option>
                      <option value="STAGED">STAGED</option>
                      <option value="SENT">SENT</option>
                      <option value="FAILED">FAILED</option>
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateField('excludedFromBatch', !currentProspect.excludedFromBatch)
                      }
                      className="flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      title="Toggle inclusion in batch send & AI personalization"
                    >
                      {currentProspect.excludedFromBatch ? (
                        <>
                          <Square className="w-3.5 h-3.5 text-slate-400" /> Excluded
                        </>
                      ) : (
                        <>
                          <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> Included
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Unclarified Brand Alert & Inline Resolver */}
                {currentProspect.needsClarification && (
                  <div className="border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        Unclarified Brand — Sending Blocked Until Confirmed
                      </div>
                      <button
                        type="button"
                        onClick={handleMarkClarified}
                        className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Mark Clarified & Unlock
                      </button>
                    </div>
                    {currentProspect.clarificationNote && (
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        {currentProspect.clarificationNote}
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={currentProspect.Company}
                        onChange={(e) => handleUpdateField('Company', e.target.value)}
                        placeholder="Brand Name"
                        className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-lg"
                      />
                      <input
                        type="text"
                        value={currentProspect.Contact_Name}
                        onChange={(e) => handleUpdateField('Contact_Name', e.target.value)}
                        placeholder="Founder Name"
                        className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-lg"
                      />
                      <input
                        type="text"
                        value={currentProspect.Visual_Gap}
                        onChange={(e) => handleUpdateField('Visual_Gap', e.target.value)}
                        placeholder="Specific Visual Gap"
                        className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-lg"
                      />
                    </div>
                  </div>
                )}

                {/* Bounced (FAILED) Recovery Routing Strip */}
                {currentProspect.Status === 'FAILED' && (
                  <div className="border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20 rounded-xl p-4 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-rose-900 dark:text-rose-300">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        Bounced Contact Recovery Queue (Priority 1)
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={handleVerifyMailbox}
                          disabled={isVerifyingMailbox}
                          className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 font-semibold text-xs rounded-lg hover:bg-rose-50 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {isVerifyingMailbox ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          Check Domain DNS
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveEditorTab('dm');
                            generateSingleWithAI(currentProspect, { mode: 'dm' });
                          }}
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs rounded-lg cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Draft IG DM / WhatsApp
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-rose-800 dark:text-rose-300">
                      {currentProspect.domainDnsStatus
                        ? `Domain DNS check (${currentProspect.domainDnsStatus.checkedEmail || 'address'}): ${currentProspect.domainDnsStatus.smtpStatus} · ${
                            currentProspect.domainDnsStatus.isCatchAll ? 'Role/Shared Inbox · ' : ''
                          }${currentProspect.domainDnsStatus.reason || ''} Individual mailbox existence remains unknown.`
                        : 'Replace the bounced address above with a new founder email and run Domain DNS check, or switch to the Instagram DM / WhatsApp backup pitch.'}
                    </p>
                  </div>
                )}

                {/* Research Dossier (Single-level flat 2-column grid) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/70 dark:bg-slate-800/30">
                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-200 mb-1">
                      Founder Background & Key Facts
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                      {currentProspect.Founder_Background || 'Not provided'}
                    </p>
                    {currentProspect.Key_Facts && (
                      <p className="text-amber-800 dark:text-amber-300 font-medium mt-1.5">
                        Key Detail: {currentProspect.Key_Facts}
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-200 mb-1">
                      Visual Gap & Creative Angle
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                      {currentProspect.Visual_Gap || 'Not provided'}
                    </p>
                    {currentProspect.Outreach_Angle && (
                      <p className="text-indigo-700 dark:text-indigo-400 font-medium mt-1.5">
                        Angle: {currentProspect.Outreach_Angle}
                      </p>
                    )}
                  </div>
                </div>

                {/* AI Personalization & Brand Voice Controls */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        AI Voice Controls (Gemini 4 Hydrogen)
                      </h4>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowVoiceSliders(!showVoiceSliders)}
                        className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        {showVoiceSliders ? 'Hide Sliders' : 'Show Sliders'}
                      </button>

                      <button
                        type="button"
                        onClick={() => generateSingleWithAI(currentProspect)}
                        disabled={currentProspect.isGenerating}
                        className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {currentProspect.isGenerating ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Writing Fresh Draft...
                          </>
                        ) : (
                          <>
                            <Wand2 className="w-3.5 h-3.5" /> Generate Fresh AI Draft
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Tone Preset Switcher */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-slate-500 mr-1">Voice Preset:</span>
                    {[
                      { id: 'founder', label: 'Founder-to-Founder' },
                      { id: 'editorial', label: 'Punchy Editorial' },
                      { id: 'dtc', label: 'High-Energy DTC' },
                      { id: 'craft', label: 'Tactile & Heritage' },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleToneChange(t.id as any)}
                        disabled={currentProspect.isGenerating}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          currentTone === t.id
                            ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* Voice Sliders */}
                  {showVoiceSliders && (
                    <div className="flex flex-col gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            <span>Warmth</span>
                            <span className="font-mono tabular-nums">{currentVoice.warmth}%</span>
                          </div>
                          <input
                            type="range"
                            min="10"
                            max="95"
                            value={currentVoice.warmth}
                            onChange={(e) => handleVoiceSettingChange('warmth', Number(e.target.value))}
                            className="w-full accent-amber-500 cursor-pointer h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg"
                          />
                          <div className="flex justify-between text-[11px] text-slate-400 mt-0.5">
                            <span>Direct</span>
                            <span>Warm</span>
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            <span>Story vs Conversion</span>
                            <span className="font-mono tabular-nums">{currentVoice.storytelling}%</span>
                          </div>
                          <input
                            type="range"
                            min="10"
                            max="95"
                            value={currentVoice.storytelling}
                            onChange={(e) =>
                              handleVoiceSettingChange('storytelling', Number(e.target.value))
                            }
                            className="w-full accent-indigo-600 cursor-pointer h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg"
                          />
                          <div className="flex justify-between text-[11px] text-slate-400 mt-0.5">
                            <span>ROAS Focus</span>
                            <span>Heritage Story</span>
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            <span>Asset Focus</span>
                            <span className="font-mono tabular-nums">{currentVoice.creativeFocus}%</span>
                          </div>
                          <input
                            type="range"
                            min="10"
                            max="95"
                            value={currentVoice.creativeFocus}
                            onChange={(e) =>
                              handleVoiceSettingChange('creativeFocus', Number(e.target.value))
                            }
                            className="w-full accent-emerald-600 cursor-pointer h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg"
                          />
                          <div className="flex justify-between text-[11px] text-slate-400 mt-0.5">
                            <span>Macro Stills</span>
                            <span>Motion Loops</span>
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        What these change: <strong className="font-medium text-slate-700 dark:text-slate-300">Warmth</strong> shifts greeting & cadence; <strong className="font-medium text-slate-700 dark:text-slate-300">Story vs Conversion</strong> weighs brand origin vs PDP performance; <strong className="font-medium text-slate-700 dark:text-slate-300">Asset Focus</strong> tunes the 3 numbered directions between macro stills and 6s motion loops. Click <strong className="font-medium text-slate-700 dark:text-slate-300">Generate Fresh AI Draft</strong> to apply.
                      </p>
                    </div>
                  )}
                </div>

                {/* Inline Editor: Email Draft vs Instagram DM / WhatsApp Tab */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setActiveEditorTab('email')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                          activeEditorTab === 'email'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Cold Email Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveEditorTab('dm')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                          activeEditorTab === 'dm'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Instagram DM / WhatsApp
                      </button>
                    </div>

                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {activeEditorTab === 'email' ? (
                        <span>
                          Subject {qaResult.subjectLength}/60 chars · Body {qaResult.wordCount}/500 words
                        </span>
                      ) : (
                        <span>
                          {currentProspect.dmScript
                            ? `${currentProspect.dmScript.trim().split(/\s+/).length} words`
                            : 'Not generated yet'}
                        </span>
                      )}
                    </div>
                  </div>

                  {activeEditorTab === 'email' ? (
                    <>
                      <input
                        type="text"
                        value={currentProspect.generatedSubject || ''}
                        onChange={(e) => handleUpdateField('generatedSubject', e.target.value)}
                        placeholder="Subject line under 60 characters..."
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                      <textarea
                        rows={11}
                        value={currentProspect.generatedBody || ''}
                        onChange={(e) => handleUpdateField('generatedBody', e.target.value)}
                        placeholder="Click 'Generate Fresh AI Draft' to write a bespoke pitch..."
                        className="w-full p-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[13px] text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/30 resize-y"
                      />
                    </>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <textarea
                        rows={5}
                        value={currentProspect.dmScript || ''}
                        onChange={(e) => handleUpdateField('dmScript', e.target.value)}
                        placeholder="Short, natural DM recovery message (<80 words)..."
                        className="w-full p-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[13px] text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => generateSingleWithAI(currentProspect, { mode: 'dm' })}
                          disabled={currentProspect.isGenerating}
                          className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Wand2 className="w-3.5 h-3.5" /> Generate AI DM Script
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyDm(currentProspect)}
                          disabled={!currentProspect.dmScript}
                          className="px-3 py-2 bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {copiedDmId === currentProspect.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Copied DM
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy DM Script
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Automatic 10-Rule QA Gate */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck
                        className={`w-4 h-4 ${
                          qaResult.allPassed ? 'text-emerald-600' : 'text-amber-600'
                        }`}
                      />
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        10-Rule Ivoragraphica Quality Gate
                      </h4>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {qaResult.passedCount}/10 Passed
                      </span>
                    </div>

                    {!qaResult.allPassed && (
                      <button
                        type="button"
                        onClick={handleRepairFailingRules}
                        disabled={isRepairingQa || currentProspect.isGenerating}
                        className="px-3 py-1.5 bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {isRepairingQa ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        Fix Failing Rules with AI
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
                    {qaResult.rules.map((rule) => (
                      <div
                        key={rule.id}
                        title={rule.passed ? 'Passed' : rule.hint}
                        className={`flex items-center gap-1.5 py-1.5 px-2 rounded-lg border ${
                          rule.passed
                            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300'
                            : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300'
                        }`}
                      >
                        {rule.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        )}
                        <span className="truncate font-medium">{rule.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Direct Gmail Send & Fallback Dispatch Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleRequestDirectSendSingle}
                      className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" /> Send via Gmail
                    </button>

                    <button
                      type="button"
                      onClick={handleRequestDirectSendBatch}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      title="Send all QA-passed, clarified prospects currently inside their 10am–2pm local window"
                    >
                      <Clock className="w-3.5 h-3.5" /> Batch Send In-Window ({eligibleInWindowBatch.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyForGmail(currentProspect)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {copiedId === currentProspect.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenGmailWeb(currentProspect)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Gmail Web
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenMailApp(currentProspect)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Mail className="w-3.5 h-3.5" /> Mail App
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onApplyEmail(
                        currentProspect.generatedSubject || '',
                        currentProspect.generatedBody || ''
                      );
                      addToast(`Applied ${currentProspect.Company} pitch to main campaign editor!`, 'success');
                      onClose();
                    }}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <ArrowRight className="w-3.5 h-3.5" /> Apply to Campaign
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="max-w-xl w-full border border-slate-200 dark:border-slate-800 rounded-2xl p-6 bg-slate-50/70 dark:bg-slate-800/30 flex flex-col gap-5 text-center items-center">
                  <div className="p-3.5 bg-amber-500/10 border border-amber-400/30 text-amber-600 dark:text-amber-300 rounded-xl">
                    <Camera className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Load Real Prospects to Begin AI Personalization
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed max-w-md mx-auto">
                      No sample contacts or prewritten pitches are loaded. Upload your prospect CSV, import contacts from your main campaign list, or enter a brand dossier manually.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full text-left">
                    <label className="flex items-start gap-3 p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-amber-400 rounded-xl cursor-pointer transition-colors">
                      <Upload className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          Upload Studio CSV
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Import Company, Contact_Name, Email, Visual_Gap & Timezone columns.
                        </div>
                      </div>
                      <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowAddProspectForm(true)}
                      className="flex items-start gap-3 p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 rounded-xl cursor-pointer transition-colors text-left"
                    >
                      <Plus className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          Add Prospect Manually
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Enter a single founder dossier, email, and visual gap directly.
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleImportCampaignContacts}
                      disabled={campaignContacts.length === 0}
                      className="flex items-start gap-3 p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl cursor-pointer transition-colors text-left"
                    >
                      <Users className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          Import Campaign Contacts ({campaignContacts.length})
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {campaignContacts.length > 0
                            ? 'Pull contacts already loaded in BulkMail Pro.'
                            : 'Upload a contact sheet in the main app first to import here.'}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadBlankCsvTemplate}
                      className="flex items-start gap-3 p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-400 rounded-xl cursor-pointer transition-colors text-left"
                    >
                      <Download className="w-4 h-4 text-slate-600 dark:text-slate-300 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          Download Blank CSV Template
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Header-only CSV schema with zero fake prospect rows.
                        </div>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explicit User Confirmation Dialog for Gmail API Send */}
      {sendConfirmation && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-5 shadow-2xl flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Confirm Gmail Dispatch ({sendConfirmation.recipients.length}{' '}
                  {sendConfirmation.recipients.length === 1 ? 'Email' : 'Emails'})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Sending directly from {authUserEmail || 'your connected Gmail account'}. Review recipients before confirming.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isDispatchingGmail && setSendConfirmation(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {sendConfirmation.recipients.map((r) => {
                const win = evaluateTimezoneWindow(r.Timezone, new Date(nowTick));
                return (
                  <div key={r.id} className="p-3 text-xs flex flex-col gap-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {r.Company} ({r.Contact_Name})
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          win.isWithinWindow ? 'text-emerald-600' : 'text-amber-600'
                        }`}
                      >
                        {win.localTimeStr} {win.tzAbbr} · {win.isWithinWindow ? 'In Window' : 'Outside Window'}
                      </span>
                    </div>
                    <div className="font-mono text-slate-500 dark:text-slate-400">{r.email}</div>
                    <div className="text-slate-700 dark:text-slate-300 truncate">
                      Subject: {r.generatedSubject}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSendConfirmation(null)}
                disabled={isDispatchingGmail}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmGmailDispatch}
                disabled={isDispatchingGmail}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDispatchingGmail ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Sending...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" /> Confirm & Send Now
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Prospect Entry Modal */}
      {showAddProspectForm && (
        <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-[60]">
          <form
            onSubmit={handleAddManualProspect}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-5 shadow-2xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Add Studio Prospect
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Provide evidence-backed details so Gemini writes a grounded pitch with zero invented facts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddProspectForm(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Close add prospect dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Brand / Company *
                </label>
                <input
                  type="text"
                  required
                  value={newProspectForm.Company}
                  onChange={(e) => setNewProspectForm((f) => ({ ...f, Company: e.target.value }))}
                  placeholder="e.g. Atelier Solenne"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Founder / Contact Name
                </label>
                <input
                  type="text"
                  value={newProspectForm.Contact_Name}
                  onChange={(e) => setNewProspectForm((f) => ({ ...f, Contact_Name: e.target.value }))}
                  placeholder="e.g. Claire Vance"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={newProspectForm.email}
                  onChange={(e) => setNewProspectForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="founder@brand.com"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Industry / Vertical
                </label>
                <input
                  type="text"
                  value={newProspectForm.Industry}
                  onChange={(e) => setNewProspectForm((f) => ({ ...f, Industry: e.target.value }))}
                  placeholder="Fashion, Beverage, Skincare, Craft..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Initial Status
                </label>
                <select
                  value={newProspectForm.Status}
                  onChange={(e) =>
                    setNewProspectForm((f) => ({ ...f, Status: e.target.value as ProspectItem['Status'] }))
                  }
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                >
                  <option value="PENDING">PENDING</option>
                  <option value="STAGED">STAGED</option>
                  <option value="FAILED">FAILED (Bounce Recovery)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Timezone
                </label>
                <input
                  type="text"
                  value={newProspectForm.Timezone}
                  onChange={(e) => setNewProspectForm((f) => ({ ...f, Timezone: e.target.value }))}
                  placeholder="EST (Best call: 10am-2pm)"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Specific Visual Gap (Observed on their PDP/IG)
              </label>
              <textarea
                rows={2}
                value={newProspectForm.Visual_Gap}
                onChange={(e) => setNewProspectForm((f) => ({ ...f, Visual_Gap: e.target.value }))}
                placeholder="e.g. Bottle glaze highlights clip on white studio backdrops without warm stone shadows..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Founder Background
                </label>
                <input
                  type="text"
                  value={newProspectForm.Founder_Background}
                  onChange={(e) =>
                    setNewProspectForm((f) => ({ ...f, Founder_Background: e.target.value }))
                  }
                  placeholder="Optional verified note"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Key Facts / Outreach Angle
                </label>
                <input
                  type="text"
                  value={newProspectForm.Key_Facts}
                  onChange={(e) => setNewProspectForm((f) => ({ ...f, Key_Facts: e.target.value }))}
                  placeholder="Optional product/launch detail"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowAddProspectForm(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add to Studio Queue
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
