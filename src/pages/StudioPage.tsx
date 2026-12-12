import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Globe,
  Loader2,
  Pause,
  Play,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { WorkspaceId } from '../app/workspaces';
import { Contact, SendResult } from '../types';
import { EngagementEvent } from '../lib/analyticsMetrics';
import { PlaceholderValidator } from '../components/PlaceholderValidator';
import { SpamScoreEstimator } from '../components/SpamScoreEstimator';
import { SpamPlacementTester } from '../components/SpamPlacementTester';
import { SmartSendTime } from '../components/SmartSendTime';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface StudioPageProps {
  onNavigate: (id: WorkspaceId) => void;
  contacts: Contact[];
  filteredContacts: Contact[];
  blacklistedCount: number;
  crossCampaignSuppressedCount: number;
  searchQuery: string;
  selectedFilterTags: string[];
  availableVariables: string[];
  subjects: string[];
  onSubjectsChange: (subjects: string[]) => void;
  isAbTesting: boolean;
  onAbTestingChange: (val: boolean) => void;
  body: string;
  onBodyChange: (val: string) => void;
  bcc: string;
  onBccChange: (val: string) => void;
  globalVariables: { key: string; value: string }[];
  onGlobalVariablesChange: (vars: { key: string; value: string }[]) => void;
  attachments: { name: string; content: string; type: string }[];
  attachmentInputRef: React.RefObject<HTMLInputElement | null>;
  onAttachmentUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveAttachment: (idx: number) => void;
  trackClicks: boolean;
  onTrackClicksChange: (val: boolean) => void;
  requestReadReceipt: boolean;
  onRequestReadReceiptChange: (val: boolean) => void;
  includeUnsubscribe: boolean;
  onIncludeUnsubscribeChange: (val: boolean) => void;
  autoSuggestEnabled: boolean;
  onAutoSuggestEnabledChange: (val: boolean) => void;
  isGeneratingSuggestions: boolean;
  suggestionsError: string | null;
  suggestedSubjects: string[];
  onGenerateSubjectSuggestions: () => void;
  onAddSuggestedSubject: (subject: string) => void;
  missingPlaceholderKeys: string[];
  hasDraftContent: boolean;
  isDraftComplete: boolean;
  previewIndex: number;
  onPreviewIndexChange: React.Dispatch<React.SetStateAction<number>>;
  renderPreview: (text: string) => string;
  scheduledDate: string;
  onScheduledDateChange: (val: string) => void;
  delaySeconds: number;
  onDelaySecondsChange: (val: number) => void;
  warmupMode: boolean;
  onWarmupModeChange: (val: boolean) => void;
  enableCircuitBreaker: boolean;
  onEnableCircuitBreakerChange: (val: boolean) => void;
  bounceThresholdPercent: number;
  onBounceThresholdPercentChange: (val: number) => void;
  openEvents: EngagementEvent[];
  isAuthReady: boolean;
  isSigningIn: boolean;
  onGoogleSignIn: () => void;
  sending: boolean;
  waitingToStart: boolean;
  scheduledAtMs: number | null;
  campaignActive: boolean;
  campaignPaused: boolean;
  campaignContacts: Contact[];
  results: SendResult[] | null;
  error: string | null;
  circuitBreakerTriggered: boolean;
  circuitBreakerDetails: {
    triggeredAt: number;
    failedCount: number;
    processedCount: number;
    bounceRate: number;
  } | null;
  onOverrideCircuitBreaker: () => void;
  onPauseCampaign: () => void;
  onResumeCampaign: () => void;
  onCancelCampaign: () => void;
  onConfirmSend: () => void;
  onOpenIvoragraphicaModal: () => void;
  onOpenAITemplateModal: () => void;
  onOpenAIWebsiteBodyWriterModal: () => void;
  onOpenTemplateGalleryModal: () => void;
  onOpenSaveTemplateModal: () => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const StudioPage: React.FC<StudioPageProps> = ({
  onNavigate,
  contacts,
  filteredContacts,
  blacklistedCount,
  crossCampaignSuppressedCount,
  searchQuery,
  selectedFilterTags,
  availableVariables,
  subjects,
  onSubjectsChange,
  isAbTesting,
  onAbTestingChange,
  body,
  onBodyChange,
  bcc,
  onBccChange,
  globalVariables,
  onGlobalVariablesChange,
  attachments,
  attachmentInputRef,
  onAttachmentUpload,
  onRemoveAttachment,
  trackClicks,
  onTrackClicksChange,
  requestReadReceipt,
  onRequestReadReceiptChange,
  includeUnsubscribe,
  onIncludeUnsubscribeChange,
  autoSuggestEnabled,
  onAutoSuggestEnabledChange,
  isGeneratingSuggestions,
  suggestionsError,
  suggestedSubjects,
  onGenerateSubjectSuggestions,
  onAddSuggestedSubject,
  missingPlaceholderKeys,
  hasDraftContent,
  isDraftComplete,
  previewIndex,
  onPreviewIndexChange,
  renderPreview,
  scheduledDate,
  onScheduledDateChange,
  delaySeconds,
  onDelaySecondsChange,
  warmupMode,
  onWarmupModeChange,
  enableCircuitBreaker,
  onEnableCircuitBreakerChange,
  bounceThresholdPercent,
  onBounceThresholdPercentChange,
  openEvents,
  isAuthReady,
  isSigningIn,
  onGoogleSignIn,
  sending,
  waitingToStart,
  scheduledAtMs,
  campaignActive,
  campaignPaused,
  campaignContacts,
  results,
  error,
  circuitBreakerTriggered,
  circuitBreakerDetails,
  onOverrideCircuitBreaker,
  onPauseCampaign,
  onResumeCampaign,
  onCancelCampaign,
  onConfirmSend,
  onOpenIvoragraphicaModal,
  onOpenAITemplateModal,
  onOpenAIWebsiteBodyWriterModal,
  onOpenTemplateGalleryModal,
  onOpenSaveTemplateModal,
  addToast,
}) => {
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);

  const isScheduledFuture = Boolean(scheduledDate && new Date(scheduledDate).getTime() > Date.now());
  const canLaunch = !sending && !waitingToStart && filteredContacts.length > 0 && isDraftComplete;

  const acceptedCount = results?.filter((r) => r.status === 'success').length ?? 0;
  const failedCount = results?.filter((r) => r.status === 'error').length ?? 0;
  const skippedCount = results?.filter((r) => r.status === 'skipped').length ?? 0;

  const qaStatus: 'ready' | 'attention' | 'blocked' =
    filteredContacts.length === 0 || !hasDraftContent || missingPlaceholderKeys.length > 0
      ? 'blocked'
      : !includeUnsubscribe
      ? 'attention'
      : 'ready';

  const insertTokenAtCursor = (tokenName: string) => {
    const token = `{{${tokenName}}}`;
    const el = bodyTextareaRef.current;
    if (!el) {
      onBodyChange(body + token);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const nextBody = body.slice(0, start) + token + body.slice(end);
    onBodyChange(nextBody);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const insertableTokens = Array.from(
    new Set([
      'email',
      ...availableVariables.filter((v) => v !== '_id' && v !== 'tags'),
      ...globalVariables.map((g) => g.key.trim()).filter(Boolean),
    ])
  );

  return (
    <div className="flex flex-col gap-6 pb-20 lg:pb-6">
      <PageHeader
        title="Ivoragraphica Studio"
        description="Prepare your audience, compose personalized outreach, verify pre-flight QA rules, and dispatch via SMTP."
        status={
          campaignActive ? (
            <StatusBadge
              kind={campaignPaused ? 'uncertain' : 'accepted'}
              label={campaignPaused ? 'Campaign Paused' : 'Sending In Progress'}
            />
          ) : qaStatus === 'ready' ? (
            <StatusBadge kind="connected" label="Pre-Flight Ready" />
          ) : qaStatus === 'attention' ? (
            <StatusBadge kind="uncertain" label="Needs Attention" />
          ) : (
            <StatusBadge kind="failed" label="Blocked" />
          )
        }
        primaryAction={
          <Button
            variant="primary"
            size="md"
            onClick={onOpenIvoragraphicaModal}
            icon={<Camera className="w-4 h-4" />}
          >
            Ivoragraphica Studio AI
          </Button>
        }
      />

      {/* 4-Step Workflow Stepper */}
      <nav
        aria-label="Campaign studio workflow steps"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-lg)] p-2.5"
      >
        {[
          {
            id: 'studio-audience',
            step: '1',
            label: 'Audience',
            meta: `${filteredContacts.length} eligible`,
            ok: filteredContacts.length > 0,
          },
          {
            id: 'studio-message',
            step: '2',
            label: 'Message',
            meta: hasDraftContent ? 'Drafted' : 'Empty',
            ok: hasDraftContent,
          },
          {
            id: 'studio-qa',
            step: '3',
            label: 'Pre-flight QA',
            meta:
              qaStatus === 'ready'
                ? 'Ready'
                : qaStatus === 'attention'
                ? 'Review'
                : 'Blocked',
            ok: qaStatus === 'ready',
          },
          {
            id: 'studio-send',
            step: '4',
            label: 'Schedule & Send',
            meta: isScheduledFuture ? 'Scheduled' : 'Immediate',
            ok: canLaunch,
          },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => scrollToSection(item.id)}
            className="flex items-center gap-2.5 p-2.5 rounded-[var(--radius-sm)] hover:bg-[var(--surface-muted)] text-left transition-colors cursor-pointer focus-ring"
          >
            <span
              className={`w-6 h-6 rounded-md font-mono text-[12px] font-semibold flex items-center justify-center shrink-0 ${
                item.ok
                  ? 'bg-[var(--success-soft)] text-[var(--success-text)]'
                  : 'bg-[var(--brand-soft)] text-[var(--brand-text)]'
              }`}
            >
              {item.step}
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                {item.label}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate">
                {item.meta}
              </div>
            </div>
          </button>
        ))}
      </nav>

      {/* STEP 1: AUDIENCE CARD */}
      <Card id="studio-audience" padding="sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-[var(--radius-sm)] bg-[var(--brand-soft)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[14px] font-semibold text-[var(--text-primary)] flex items-center gap-2 flex-wrap">
                <span>1. Audience Selection</span>
                <span className="font-mono tabular-nums text-[13px] text-[var(--brand-text)]">
                  {filteredContacts.length} eligible recipient{filteredContacts.length === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                {contacts.length === 0
                  ? 'No contacts loaded. Import a CSV or run Prospect Research before sending.'
                  : `${contacts.length} total non-suppressed contacts${
                      filteredContacts.length !== contacts.length
                        ? ` (${filteredContacts.length} matching active search/tag filters)`
                        : ''
                    }${
                      blacklistedCount > 0
                        ? ` · ${blacklistedCount} excluded (${crossCampaignSuppressedCount} cross-campaign suppressed)`
                        : ''
                    }.`}
              </p>
              {(searchQuery || selectedFilterTags.length > 0) && (
                <p className="text-[11.5px] text-[var(--info-text)] mt-1 font-mono">
                  Active contact filters: {searchQuery ? `query="${searchQuery}" ` : ''}
                  {selectedFilterTags.length > 0 ? `tags=[${selectedFilterTags.join(', ')}]` : ''}
                </p>
              )}
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigate('contacts')}
            icon={<ArrowRight className="w-3.5 h-3.5" />}
          >
            Manage Contacts
          </Button>
        </div>
      </Card>

      {/* STEP 2 & 3: TWO-COLUMN EDITOR + STICKY PREVIEW & QA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: COMPOSER (7 cols) */}
        <Card id="studio-message" className="lg:col-span-7 flex flex-col gap-5">
          <CardHeader
            title="2. Compose Message"
            description="Write personalized outreach or invoke AI template and website copy tools."
          />

          {/* Consistent AI & Template Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={onOpenIvoragraphicaModal}
              icon={<Camera className="w-3.5 h-3.5" />}
            >
              Ivoragraphica AI
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenAITemplateModal}
              icon={<Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" />}
            >
              AI Template Generator
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenAIWebsiteBodyWriterModal}
              icon={<Globe className="w-3.5 h-3.5" />}
            >
              Website Body Writer
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenTemplateGalleryModal}
              icon={<Bookmark className="w-3.5 h-3.5" />}
            >
              Load Template
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={subjects.some((s) => !s.trim()) || !body.trim()}
              onClick={onOpenSaveTemplateModal}
              icon={<Save className="w-3.5 h-3.5" />}
            >
              Save Template
            </Button>
          </div>

          {/* Subject Line + A/B Testing */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[13px] font-semibold text-[var(--text-primary)]">
                Subject Line
              </label>
              <label className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAbTesting}
                  onChange={(e) => {
                    onAbTestingChange(e.target.checked);
                    if (!e.target.checked && subjects.length > 1) {
                      onSubjectsChange([subjects[0]]);
                    }
                  }}
                  className="w-4 h-4 rounded border-[var(--border-strong)] cursor-pointer"
                />
                A/B Test Variations
              </label>
            </div>

            {subjects.map((sub, idx) => (
              <div key={idx} className="flex items-center gap-2">
                {isAbTesting && (
                  <span className="w-6 text-center font-mono text-[12px] font-semibold text-[var(--text-secondary)]">
                    {String.fromCharCode(65 + idx)}
                  </span>
                )}
                <input
                  type="text"
                  placeholder="e.g. Quick note for {{name}} at {{company}}"
                  value={sub}
                  onChange={(e) => {
                    const next = [...subjects];
                    next[idx] = e.target.value;
                    onSubjectsChange(next);
                  }}
                  className="flex-1 h-10 px-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-ring"
                />
                {isAbTesting && subjects.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove subject variation ${idx + 1}`}
                    onClick={() => onSubjectsChange(subjects.filter((_, i) => i !== idx))}
                    className="p-2 rounded text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer focus-ring"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}

            {isAbTesting && (
              <button
                type="button"
                onClick={() => onSubjectsChange([...subjects, ''])}
                className="self-start inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--brand-text)] hover:underline cursor-pointer mt-0.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Subject Variation
              </button>
            )}

            {/* Gemini Subject Assistant */}
            <div className="mt-1 p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)] flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" />
                  Gemini Subject Assistant
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoSuggestEnabled}
                      onChange={(e) => onAutoSuggestEnabledChange(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-[var(--border-strong)] cursor-pointer"
                    />
                    Auto-suggest
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={isGeneratingSuggestions}
                    disabled={!body.trim()}
                    onClick={onGenerateSubjectSuggestions}
                    icon={<Sparkles className="w-3.5 h-3.5" />}
                  >
                    Suggest 5 Subjects
                  </Button>
                </div>
              </div>

              {!body.trim() && (
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Write an email body to generate tailored subject line suggestions.
                </p>
              )}

              {suggestionsError && (
                <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--danger-soft)] border border-[var(--danger-border)] text-[12px] text-[var(--danger-text)] flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {suggestionsError}
                </div>
              )}

              {suggestedSubjects.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {suggestedSubjects.map((suggested, sIdx) => {
                    const alreadyAdded = subjects.includes(suggested);
                    return (
                      <button
                        key={sIdx}
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => onAddSuggestedSubject(suggested)}
                        className={`w-full text-left px-3 py-2 rounded-[var(--radius-sm)] border text-[12.5px] flex items-center justify-between gap-2 transition-colors ${
                          alreadyAdded
                            ? 'bg-[var(--success-soft)] border-[var(--success-border)] text-[var(--success-text)] cursor-not-allowed'
                            : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--brand-border)] text-[var(--text-primary)] cursor-pointer'
                        }`}
                      >
                        <span className="truncate">{suggested}</span>
                        <span className="text-[11px] font-semibold shrink-0">
                          {alreadyAdded ? 'Added' : '+ Add'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Email Body + Clickable Variable Chips */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label
                htmlFor="studio-email-body"
                className="text-[13px] font-semibold text-[var(--text-primary)]"
              >
                Email Body
              </label>
              <span className="text-[11.5px] font-mono tabular-nums text-[var(--text-secondary)]">
                {body.trim() ? body.trim().split(/\s+/).length : 0} words
              </span>
            </div>

            {insertableTokens.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                <span className="text-[var(--text-secondary)] font-medium mr-1">
                  Insert variable:
                </span>
                {insertableTokens.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => insertTokenAtCursor(tok)}
                    className="px-2 py-0.5 rounded bg-[var(--surface-muted)] hover:bg-[var(--brand-soft)] border border-[var(--border)] hover:border-[var(--brand-border)] text-[var(--text-primary)] hover:text-[var(--brand-text)] font-mono text-[11px] cursor-pointer transition-colors"
                  >
                    {`{{${tok}}}`}
                  </button>
                ))}
              </div>
            )}

            <textarea
              id="studio-email-body"
              ref={bodyTextareaRef}
              rows={11}
              placeholder={'Hi {{name}},\n\nI noticed at {{company}}...'}
              value={body}
              onChange={(e) => onBodyChange(e.target.value)}
              className="w-full px-3.5 py-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] leading-relaxed resize-y focus-ring"
            />

            <PlaceholderValidator
              body={body}
              contacts={contacts}
              globalVariables={globalVariables}
              onAddGlobalVariable={(key, value) =>
                onGlobalVariablesChange([...globalVariables, { key, value }])
              }
              addToast={addToast}
            />
          </div>

          {/* Collapsible Global Variables */}
          <details className="group border border-[var(--border)] rounded-[var(--radius-md)] bg-[var(--surface-subtle)] p-4">
            <summary className="flex items-center justify-between cursor-pointer list-none text-[13.5px] font-semibold text-[var(--text-primary)]">
              <span>Global Variables ({globalVariables.filter((g) => g.key.trim()).length})</span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] transition-transform group-open:rotate-90" />
            </summary>
            <div className="mt-3 pt-3 border-t border-[var(--border)] flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Fallback or shared values applied across every recipient.
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onGlobalVariablesChange([...globalVariables, { key: '', value: '' }])}
                  icon={<Plus className="w-3.5 h-3.5" />}
                >
                  Add Variable
                </Button>
              </div>
              {globalVariables.map((gVar, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <div className="flex items-center flex-1 bg-[var(--surface)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] overflow-hidden">
                    <span className="px-2 text-[11px] font-mono text-[var(--text-muted)] bg-[var(--surface-muted)] border-r border-[var(--border)]">
                      {`{{`}
                    </span>
                    <input
                      type="text"
                      placeholder="key"
                      value={gVar.key}
                      onChange={(e) => {
                        const next = [...globalVariables];
                        next[idx] = { ...next[idx], key: e.target.value };
                        onGlobalVariablesChange(next);
                      }}
                      className="w-1/3 px-2 py-1.5 text-[12.5px] font-mono bg-transparent text-[var(--text-primary)] focus:outline-none"
                    />
                    <span className="px-2 text-[11px] font-mono text-[var(--text-muted)] bg-[var(--surface-muted)] border-x border-[var(--border)]">
                      {`}}`}
                    </span>
                    <input
                      type="text"
                      placeholder="value"
                      value={gVar.value}
                      onChange={(e) => {
                        const next = [...globalVariables];
                        next[idx] = { ...next[idx], value: e.target.value };
                        onGlobalVariablesChange(next);
                      }}
                      className="flex-1 px-2 py-1.5 text-[12.5px] bg-transparent text-[var(--text-primary)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Remove variable"
                    onClick={() =>
                      onGlobalVariablesChange(globalVariables.filter((_, i) => i !== idx))
                    }
                    className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </details>

          {/* Collapsible BCC & Attachments */}
          <details className="group border border-[var(--border)] rounded-[var(--radius-md)] bg-[var(--surface-subtle)] p-4">
            <summary className="flex items-center justify-between cursor-pointer list-none text-[13.5px] font-semibold text-[var(--text-primary)]">
              <span>
                Additional Settings (BCC &amp; Attachments
                {attachments.length > 0 ? ` · ${attachments.length}` : ''})
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] transition-transform group-open:rotate-90" />
            </summary>
            <div className="mt-3 pt-3 border-t border-[var(--border)] flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="studio-bcc"
                  className="text-[12.5px] font-medium text-[var(--text-primary)]"
                >
                  BCC (Optional)
                </label>
                <input
                  id="studio-bcc"
                  type="email"
                  placeholder="e.g. archive@yourcompany.com"
                  value={bcc}
                  onChange={(e) => onBccChange(e.target.value)}
                  className="h-9 px-3 bg-[var(--surface)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13px] text-[var(--text-primary)] focus-ring"
                />
              </div>

              <div className="flex flex-col gap-2">
                <input
                  type="file"
                  multiple
                  className="hidden"
                  ref={attachmentInputRef}
                  onChange={onAttachmentUpload}
                />
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => attachmentInputRef.current?.click()}
                    icon={<Plus className="w-3.5 h-3.5" />}
                  >
                    Add Attachment
                  </Button>
                </div>
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {attachments.map((att, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-1.5 bg-[var(--surface)] border border-[var(--border)] px-2.5 py-1 rounded text-[12px] text-[var(--text-primary)]"
                      >
                        <span className="truncate max-w-[160px]">{att.name}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveAttachment(idx)}
                          aria-label={`Remove ${att.name}`}
                          className="text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </details>
        </Card>

        {/* RIGHT COLUMN: STICKY LIVE PREVIEW & PRE-FLIGHT QA (5 cols) */}
        <div id="studio-qa" className="lg:col-span-5 flex flex-col gap-5 lg:sticky lg:top-20">
          {/* Live Preview */}
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
                <Eye className="w-4 h-4 text-[var(--brand)]" />
                Live Recipient Preview
              </div>
              {filteredContacts.length > 0 && (
                <div className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                  <button
                    type="button"
                    onClick={() => onPreviewIndexChange((p) => Math.max(0, p - 1))}
                    disabled={previewIndex === 0}
                    aria-label="Previous contact preview"
                    className="p-1 rounded hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span>
                    {Math.min(previewIndex + 1, filteredContacts.length)} / {filteredContacts.length}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewIndexChange((p) => Math.min(filteredContacts.length - 1, p + 1))
                    }
                    disabled={previewIndex >= filteredContacts.length - 1}
                    aria-label="Next contact preview"
                    className="p-1 rounded hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {filteredContacts.length === 0 && (
              <div className="px-5 py-2.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[12px] text-[var(--text-secondary)]">
                No contacts loaded — preview displays raw template tokens until a CSV is imported.
              </div>
            )}

            <div className="p-5 flex flex-col gap-3 min-h-[240px] max-h-[380px] overflow-y-auto">
              {!subjects[0] && !body ? (
                <div className="flex-1 flex items-center justify-center text-[13px] text-[var(--text-muted)] py-12 text-center">
                  Start composing on the left to inspect the exact rendered message.
                </div>
              ) : (
                <>
                  <div className="pb-3 border-b border-[var(--border)]">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                      Subject
                      {isAbTesting && subjects.length > 1 && (
                        <span className="text-[var(--brand-text)]">
                          · {subjects.length} A/B variants
                        </span>
                      )}
                    </div>
                    <div className="text-[14px] font-semibold text-[var(--text-primary)] mt-1">
                      {renderPreview(subjects[0]) || (
                        <span className="text-[var(--text-muted)]">No subject</span>
                      )}
                    </div>
                  </div>

                  <div className="text-[13.5px] text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                    {renderPreview(body) || (
                      <span className="text-[var(--text-muted)]">No body content</span>
                    )}
                    {includeUnsubscribe && (
                      <div className="mt-6 pt-3 border-t border-[var(--border)] text-[12px] text-[var(--text-secondary)]">
                        To unsubscribe from these emails,{' '}
                        <span className="underline text-[var(--brand-text)]">
                          [Signed one-click unsubscribe link]
                        </span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </Card>

          {/* 3. Pre-Flight QA Gate & Compliance Options */}
          <Card className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                3. Pre-Flight QA Gate
              </h3>
              <StatusBadge
                kind={
                  qaStatus === 'ready'
                    ? 'connected'
                    : qaStatus === 'attention'
                    ? 'uncertain'
                    : 'failed'
                }
                label={
                  qaStatus === 'ready'
                    ? 'Ready'
                    : qaStatus === 'attention'
                    ? 'Needs attention'
                    : 'Blocked'
                }
              />
            </div>

            <div className="flex flex-col gap-2 text-[12.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                  {filteredContacts.length > 0 ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[var(--danger)]" />
                  )}
                  Eligible audience loaded
                </span>
                <span className="font-mono tabular-nums font-medium">
                  {filteredContacts.length}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                  {hasDraftContent ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[var(--danger)]" />
                  )}
                  Subject &amp; body populated
                </span>
                <span className="font-medium">{hasDraftContent ? 'Pass' : 'Missing'}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                  {missingPlaceholderKeys.length === 0 ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[var(--danger)]" />
                  )}
                  All template tokens resolved
                </span>
                <span className="font-mono tabular-nums font-medium">
                  {missingPlaceholderKeys.length === 0
                    ? 'Pass'
                    : `${missingPlaceholderKeys.length} unresolved`}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--border)] flex flex-col gap-2.5 text-[13px]">
              <label className="flex items-center gap-2.5 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={trackClicks}
                  onChange={(e) => onTrackClicksChange(e.target.checked)}
                  className="w-4 h-4 rounded border-[var(--border-strong)] cursor-pointer"
                />
                Track Opens &amp; Link Redirects
              </label>
              <label className="flex items-center gap-2.5 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={requestReadReceipt}
                  onChange={(e) => onRequestReadReceiptChange(e.target.checked)}
                  className="w-4 h-4 rounded border-[var(--border-strong)] cursor-pointer"
                />
                Request Read Receipt
              </label>
              <label className="flex items-center gap-2.5 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeUnsubscribe}
                  onChange={(e) => onIncludeUnsubscribeChange(e.target.checked)}
                  className="w-4 h-4 rounded border-[var(--border-strong)] cursor-pointer"
                />
                Include Signed One-Click Unsubscribe
              </label>
            </div>

            <SpamScoreEstimator
              subjects={subjects}
              body={body}
              hasUnsubscribe={includeUnsubscribe}
              missingPlaceholders={missingPlaceholderKeys}
            />

            <SpamPlacementTester
              subject={subjects[0] || ''}
              body={body}
              addToast={addToast}
            />
          </Card>
        </div>
      </div>

      {/* STEP 4: SCHEDULE, PRE-SEND REVIEW & DISPATCH */}
      <Card id="studio-send" className="flex flex-col gap-5">
        <CardHeader
          title="4. Schedule & Send"
          description="Configure sending cadence, review final dispatch details, and launch."
        />

        {/* Collapsible Pacing & Schedule Controls */}
        <details className="group border border-[var(--border)] rounded-[var(--radius-md)] bg-[var(--surface-subtle)] p-4">
          <summary className="flex items-center justify-between cursor-pointer list-none text-[13.5px] font-semibold text-[var(--text-primary)]">
            <span>
              Scheduling, Pacing &amp; Circuit Breaker Settings (Delay: {delaySeconds}s
              {warmupMode ? ' · Warmup spacing' : ''}
              {enableCircuitBreaker ? ` · Auto-pause @ ${bounceThresholdPercent}%` : ''})
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] transition-transform group-open:rotate-90" />
          </summary>

          <div className="mt-4 pt-4 border-t border-[var(--border)] flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Server-Side Scheduled Dispatch (SMTP)
                </div>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Queues the campaign on the backend scheduler for unattended SMTP execution, even after closing this tab.
                </p>
              </div>
              <input
                type="datetime-local"
                value={scheduledDate}
                onChange={(e) => onScheduledDateChange(e.target.value)}
                className="h-9 px-3 bg-[var(--surface)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13px] text-[var(--text-primary)] focus-ring"
              />
            </div>

            <SmartSendTime
              openEvents={openEvents}
              onSelectTime={(formattedDateStr) => onScheduledDateChange(formattedDateStr)}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                    Delay Between Sends
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Seconds between sequential SMTP requests.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={delaySeconds}
                    onChange={(e) =>
                      onDelaySecondsChange(Math.max(0, parseInt(e.target.value, 10) || 0))
                    }
                    className="w-20 h-9 px-2 text-center font-mono tabular-nums bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13px] text-[var(--text-primary)]"
                  />
                  <span className="text-[12px] text-[var(--text-secondary)]">sec</span>
                </div>
              </div>

              <div className="p-3.5 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] flex items-start gap-2.5">
                <input
                  id="studio-warmup"
                  type="checkbox"
                  checked={warmupMode}
                  onChange={(e) => onWarmupModeChange(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded border-[var(--border-strong)] cursor-pointer"
                />
                <label htmlFor="studio-warmup" className="cursor-pointer">
                  <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                    Warmup Pacing (Delay Randomization)
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Applies randomized delay spacing between sends to moderate sending rate.
                  </p>
                </label>
              </div>
            </div>

            <div className="p-3.5 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableCircuitBreaker}
                  onChange={(e) => onEnableCircuitBreakerChange(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded border-[var(--border-strong)] cursor-pointer"
                />
                <div>
                  <div className="text-[13px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-[var(--warning)]" />
                    Bounce Rate Circuit Breaker
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Auto-pauses campaign after 5+ processed attempts if failure rate hits threshold.
                  </p>
                </div>
              </label>

              {enableCircuitBreaker && (
                <select
                  value={bounceThresholdPercent}
                  onChange={(e) => onBounceThresholdPercentChange(Number(e.target.value))}
                  className="h-9 px-2.5 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[12.5px] font-medium text-[var(--text-primary)]"
                >
                  <option value={10}>10% Bounce Threshold</option>
                  <option value={15}>15% Bounce Threshold (Default)</option>
                  <option value={20}>20% Bounce Threshold</option>
                  <option value={25}>25% Bounce Threshold</option>
                </select>
              )}
            </div>
          </div>
        </details>

        {/* Final Pre-Send Review Box */}
        <div className="p-4 sm:p-5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1 text-[12.5px]">
            <div>
              <div className="text-[var(--text-muted)] font-medium">Recipients</div>
              <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5">
                {filteredContacts.length} eligible
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)] font-medium">Suppressed Excluded</div>
              <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5">
                {blacklistedCount}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)] font-medium">Authorization</div>
              <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                {isAuthReady ? 'Google Signed In' : 'Sign-in Required'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)] font-medium">Dispatch Mode</div>
              <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                {isScheduledFuture ? 'Server-Scheduled (SMTP)' : 'Immediate Sequential'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            {!isAuthReady && (
              <GoogleSignInButton
                onClick={onGoogleSignIn}
                loading={isSigningIn}
                label="Sign in to Send"
              />
            )}
            <Button
              variant="primary"
              size="lg"
              disabled={!canLaunch}
              loading={sending || waitingToStart}
              onClick={() => setShowSendConfirm(true)}
              icon={<Send className="w-4 h-4" />}
            >
              {waitingToStart
                ? 'Scheduled...'
                : sending
                ? 'Sending...'
                : `${isScheduledFuture ? 'Schedule' : 'Send'} ${filteredContacts.length} Email${
                    filteredContacts.length === 1 ? '' : 's'
                  }`}
            </Button>
          </div>
        </div>

        {missingPlaceholderKeys.length > 0 && (
          <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--danger-soft)] border border-[var(--danger-border)] text-[12.5px] text-[var(--danger-text)]">
            Blocked: Resolve unresolved placeholders (
            <span className="font-mono">{missingPlaceholderKeys.map((k) => `{{${k}}}`).join(', ')}</span>
            ) before dispatching.
          </div>
        )}

        {waitingToStart && scheduledAtMs && (
          <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--info-soft)] border border-[var(--info-border)] text-[12.5px] text-[var(--info-text)] flex items-center justify-between gap-3 flex-wrap">
            <span className="font-mono tabular-nums">
              Server-side SMTP schedule queued for {new Date(scheduledAtMs).toLocaleString()} (manage in Inbox &amp; Follow-ups queue).
            </span>
            <Button variant="outline" size="sm" onClick={() => onNavigate('inbox')}>
              View Server Queue
            </Button>
          </div>
        )}

        {/* Active Dispatch Progress */}
        {campaignActive && campaignContacts.length > 0 && (
          <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] flex flex-col gap-3">
            {circuitBreakerTriggered && (
              <div className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--danger-soft)] border border-[var(--danger-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-[12.5px] text-[var(--danger-text)]">
                  <strong>Bounce Circuit Breaker Triggered:</strong> Failure rate reached{' '}
                  <span className="font-mono font-semibold">
                    {circuitBreakerDetails?.bounceRate}%
                  </span>{' '}
                  ({circuitBreakerDetails?.failedCount}/{circuitBreakerDetails?.processedCount}).
                </div>
                <Button variant="danger" size="sm" onClick={onOverrideCircuitBreaker}>
                  Override &amp; Resume
                </Button>
              </div>
            )}

            <div className="flex items-center justify-between text-[13px]">
              <span className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                {campaignPaused ? (
                  <StatusBadge kind="uncertain" label="Paused" />
                ) : (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--brand)]" />
                    Sending sequentially...
                  </>
                )}
              </span>
              <span className="font-mono tabular-nums font-semibold text-[var(--brand-text)]">
                {Math.round(((results?.length || 0) / campaignContacts.length) * 100)}%
              </span>
            </div>

            <div className="w-full bg-[var(--surface-muted)] rounded h-2 overflow-hidden border border-[var(--border)]">
              <div
                className={`h-2 transition-all duration-300 ${
                  campaignPaused ? 'bg-[var(--warning)]' : 'bg-[var(--brand)]'
                }`}
                style={{
                  width: `${((results?.length || 0) / campaignContacts.length) * 100}%`,
                }}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-[var(--text-secondary)]">
              <span className="font-mono tabular-nums">
                {results?.length || 0} of {campaignContacts.length} recipients processed
              </span>
              <div className="flex items-center gap-2">
                {campaignPaused ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={onResumeCampaign}
                    icon={<Play className="w-3.5 h-3.5" />}
                  >
                    Resume
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onPauseCampaign}
                    icon={<Pause className="w-3.5 h-3.5" />}
                  >
                    Pause
                  </Button>
                )}
                <Button
                  variant="danger"
                  size="sm"
                  onClick={onCancelCampaign}
                  icon={<XCircle className="w-3.5 h-3.5" />}
                >
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-[var(--radius-md)] bg-[var(--danger-soft)] border border-[var(--danger-border)] text-[13px] text-[var(--danger-text)] flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Configuration / Dispatch Error</div>
              <p className="mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {/* Post-Dispatch Separated Outcome Breakdown */}
        {results && results.length > 0 && (
          <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap text-[12.5px]">
              <span className="font-semibold text-[var(--text-primary)] mr-1">
                Session Outcome:
              </span>
              <StatusBadge kind="accepted" label={`${acceptedCount} SMTP Accepted`} />
              <StatusBadge kind="failed" label={`${failedCount} Failed`} />
              <StatusBadge kind="suppressed" label={`${skippedCount} Suppressed / Skipped`} />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate('analytics')}
              icon={<ArrowRight className="w-3.5 h-3.5" />}
            >
              Inspect in Analytics
            </Button>
          </div>
        )}
      </Card>

      {/* Mobile / Tablet Sticky Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-20 lg:hidden bg-[var(--surface)]/95 backdrop-blur-xs border-t border-[var(--border)] px-4 py-3 flex items-center justify-between gap-3 shadow-[var(--shadow-md)]">
        <div className="min-w-0">
          <div className="text-[12.5px] font-semibold text-[var(--text-primary)] font-mono tabular-nums truncate">
            {filteredContacts.length} eligible ·{' '}
            {qaStatus === 'ready'
              ? 'QA Ready'
              : qaStatus === 'attention'
              ? 'QA Attention'
              : 'QA Blocked'}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] truncate">
            {isScheduledFuture ? 'Server-side scheduled SMTP' : 'Sequential SMTP dispatch'}
          </div>
        </div>
        <Button
          variant="primary"
          size="md"
          disabled={!canLaunch}
          onClick={() => (canLaunch ? setShowSendConfirm(true) : scrollToSection('studio-send'))}
          icon={<Send className="w-4 h-4" />}
        >
          Review &amp; send
        </Button>
      </div>

      {/* Mandatory Pre-Send Confirmation Dialog */}
      <ConfirmDialog
        isOpen={showSendConfirm}
        tone="brand"
        title={isScheduledFuture ? 'Confirm Server-Scheduled Dispatch?' : 'Confirm Campaign Dispatch?'}
        description={
          isScheduledFuture
            ? 'This campaign will be saved to the server-side dispatch queue and executed automatically via SMTP at the scheduled time without keeping this tab open.'
            : 'Emails will be dispatched sequentially via your configured SMTP server to each eligible recipient.'
        }
        details={[
          { label: 'Eligible recipients', value: filteredContacts.length },
          { label: 'Excluded / suppressed', value: blacklistedCount },
          { label: 'Subject line', value: subjects[0] || '—' },
          { label: 'Send delay', value: `${delaySeconds}s${warmupMode ? ' + warmup' : ''}` },
          { label: 'Signed unsubscribe', value: includeUnsubscribe ? 'Enabled' : 'Disabled' },
        ]}
        confirmLabel={
          isScheduledFuture
            ? `Schedule ${filteredContacts.length} Emails`
            : `Send ${filteredContacts.length} Emails`
        }
        onCancel={() => setShowSendConfirm(false)}
        onConfirm={() => {
          setShowSendConfirm(false);
          onConfirmSend();
        }}
      />
    </div>
  );
};
