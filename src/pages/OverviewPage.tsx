import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Mail,
  MousePointerClick,
  MessageSquare,
  Pause,
  Play,
  Send,
  Upload,
  Users,
  XCircle,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { WorkspaceId } from '../app/workspaces';
import { CampaignHistoryItem, Contact, SendResult } from '../types';
import { EngagementStatsSnapshot, selectCampaignMetrics } from '../lib/analyticsMetrics';
import { CampaignPulse } from '../components/CampaignPulse';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardHeader } from '../components/ui/Card';
import { MetricCard } from '../components/ui/MetricCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorState } from '../components/ui/StateViews';

interface OverviewPageProps {
  onNavigate: (id: WorkspaceId) => void;
  isAuthReady: boolean;
  hasGmailToken: boolean;
  authUserEmail: string | null;
  isSigningIn: boolean;
  onGoogleSignIn: () => void;
  contacts: Contact[];
  suppressionCount: number;
  protectedOptOutCount: number;
  campaignHistory: CampaignHistoryItem[];
  results: SendResult[] | null;
  engagementStats: EngagementStatsSnapshot | null;
  engagementLoading: boolean;
  engagementError: string | null;
  engagementUpdatedAt: number | null;
  onRefreshEngagement: () => void;
  campaignActive: boolean;
  campaignPaused: boolean;
  campaignContacts: Contact[];
  waitingToStart: boolean;
  scheduledAtMs: number | null;
  onPauseCampaign: () => void;
  onResumeCampaign: () => void;
  onCancelCampaign: () => void;
  isDraftComplete: boolean;
  hasDraftContent: boolean;
  missingPlaceholderCount: number;
  matchedReplyCount: number;
  oauthConnectedEmail?: string | null;
  serverScheduledJobsCount?: number;
  activeWorkspaceName?: string | null;
  activeWorkspaceRole?: string | null;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  onNavigate,
  isAuthReady,
  hasGmailToken,
  authUserEmail,
  isSigningIn,
  onGoogleSignIn,
  contacts,
  suppressionCount,
  protectedOptOutCount,
  campaignHistory,
  results,
  engagementStats,
  engagementLoading,
  engagementError,
  engagementUpdatedAt,
  onRefreshEngagement,
  campaignActive,
  campaignPaused,
  campaignContacts,
  waitingToStart,
  scheduledAtMs,
  onPauseCampaign,
  onResumeCampaign,
  onCancelCampaign,
  isDraftComplete,
  hasDraftContent,
  missingPlaceholderCount,
  matchedReplyCount,
  oauthConnectedEmail,
  serverScheduledJobsCount = 0,
  activeWorkspaceName,
  activeWorkspaceRole,
}) => {
  const metrics = selectCampaignMetrics(results, engagementStats, campaignHistory);
  const showEmptyOnboarding =
    contacts.length === 0 &&
    campaignHistory.length === 0 &&
    !metrics.hasTrackedDenominator &&
    !campaignActive &&
    !waitingToStart;

  const acceptedDisplay =
    metrics.historyTotalAttempted > 0
      ? metrics.historyTotalAccepted
      : metrics.providerAcceptedSession > 0
      ? metrics.providerAcceptedSession
      : '—';

  const acceptedDetail =
    metrics.historyTotalAttempted > 0
      ? `${metrics.historyAcceptanceRateDisplay} across ${campaignHistory.length} completed run${
          campaignHistory.length === 1 ? '' : 's'
        }`
      : metrics.providerAcceptedSession > 0
      ? `${metrics.providerAcceptedSession} SMTP accepted in active session`
      : 'No SMTP dispatches recorded';

  const replyDisplay =
    matchedReplyCount > 0
      ? matchedReplyCount
      : metrics.hasTrackedDenominator || campaignHistory.length > 0
      ? 0
      : '—';

  const nextActions: {
    id: string;
    title: string;
    detail: string;
    actionLabel: string;
    target: WorkspaceId;
    tone: 'ready' | 'attention';
  }[] = [];

  if (contacts.length === 0) {
    nextActions.push({
      id: 'import',
      title: 'Import your recipient list',
      detail: 'Upload a CSV with an email column and optional personalization fields.',
      actionLabel: 'Import CSV',
      target: 'contacts',
      tone: 'attention',
    });
  }
  if (!isAuthReady) {
    nextActions.push({
      id: 'auth',
      title: 'Sign in with Google',
      detail: 'Required to authorize SMTP dispatch, AI generation, and suppression sync.',
      actionLabel: 'Manage Auth',
      target: 'settings',
      tone: 'attention',
    });
  }
  if (!hasDraftContent || missingPlaceholderCount > 0) {
    nextActions.push({
      id: 'draft',
      title:
        missingPlaceholderCount > 0
          ? `Resolve ${missingPlaceholderCount} missing template variable${
              missingPlaceholderCount === 1 ? '' : 's'
            }`
          : 'Compose your campaign email',
      detail:
        missingPlaceholderCount > 0
          ? 'Define Global Variables or fallbacks in Ivoragraphica Studio before sending.'
          : 'Write your subject and body or generate a tailored draft in Ivoragraphica Studio.',
      actionLabel: 'Open Studio',
      target: 'studio',
      tone: 'attention',
    });
  }
  if (matchedReplyCount > 0) {
    nextActions.push({
      id: 'replies',
      title: `${matchedReplyCount} matched repl${matchedReplyCount === 1 ? 'y' : 'ies'} detected`,
      detail: 'Replied contacts are automatically excluded from follow-up stages.',
      actionLabel: 'View Inbox',
      target: 'inbox',
      tone: 'ready',
    });
  }
  if (nextActions.length === 0) {
    nextActions.push({
      id: 'launch',
      title: 'Ready for pre-flight review & dispatch',
      detail: `${contacts.length} eligible contacts and a validated draft are staged in Studio.`,
      actionLabel: 'Review & Send',
      target: 'studio',
      tone: 'ready',
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Overview"
        description="Operational readiness, verified tracking events, and active campaign status."
        status={
          campaignActive ? (
            <StatusBadge
              kind={campaignPaused ? 'uncertain' : 'accepted'}
              label={campaignPaused ? 'Campaign Paused' : 'Campaign Sending'}
            />
          ) : waitingToStart || serverScheduledJobsCount > 0 ? (
            <StatusBadge
              kind="checking"
              label={`Server-Scheduled (${serverScheduledJobsCount || 1})`}
            />
          ) : isDraftComplete && contacts.length > 0 ? (
            <StatusBadge kind="connected" label="Pre-Flight Ready" />
          ) : (
            <StatusBadge kind="nodata" label="Setup Incomplete" />
          )
        }
        secondaryActions={
          <Button
            variant="outline"
            size="md"
            onClick={() => onNavigate('contacts')}
            icon={<Upload className="w-4 h-4" />}
          >
            {contacts.length > 0 ? 'Manage Contacts' : 'Import Contacts'}
          </Button>
        }
        primaryAction={
          <Button
            variant="primary"
            size="md"
            onClick={() => onNavigate('studio')}
            icon={<Send className="w-4 h-4" />}
          >
            Open Studio
          </Button>
        }
      />

      {/* Connection & Sync Status Strip */}
      <Card padding="sm">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 divide-y md:divide-y-0 md:divide-x divide-[var(--border)]">
          <div className="flex items-center justify-between gap-3 pt-1 md:pt-0 md:pr-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Google Account{activeWorkspaceRole ? ` · ${activeWorkspaceRole}` : ''}
              </div>
              <div className="text-[13px] font-medium text-[var(--text-primary)] truncate mt-0.5">
                {isAuthReady ? authUserEmail || 'Signed in' : 'Not signed in'}
              </div>
              {isAuthReady && activeWorkspaceName && (
                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                  {activeWorkspaceName}
                </div>
              )}
            </div>
            {isAuthReady ? (
              <StatusBadge kind="connected" label="Signed In" />
            ) : (
              <Button variant="outline" size="sm" loading={isSigningIn} onClick={onGoogleSignIn}>
                Sign in
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 md:pt-0 md:px-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Gmail Integration &amp; SMTP
              </div>
              <div className="text-[13px] font-medium text-[var(--text-primary)] truncate mt-0.5">
                {hasGmailToken
                  ? 'Gmail OAuth & reply sync active'
                  : isAuthReady
                  ? oauthConnectedEmail
                    ? `Linked (${oauthConnectedEmail}) · SMTP ready`
                    : 'Session persisted · SMTP ready'
                  : 'Requires Google sign-in'}
              </div>
            </div>
            <StatusBadge
              kind={hasGmailToken ? 'connected' : isAuthReady ? 'updated' : 'disconnected'}
              label={hasGmailToken ? 'Connected' : isAuthReady ? 'Session Ready' : 'Disconnected'}
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 md:pt-0 md:pl-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Tracking Backend Sync
              </div>
              <div className="text-[13px] font-medium text-[var(--text-primary)] truncate mt-0.5 font-mono tabular-nums">
                {engagementLoading
                  ? 'Refreshing...'
                  : engagementUpdatedAt
                  ? `Updated at ${new Date(engagementUpdatedAt).toLocaleTimeString()}`
                  : isAuthReady
                  ? 'Awaiting first sync'
                  : 'Sign in to sync'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <StatusBadge
                kind={
                  engagementLoading
                    ? 'checking'
                    : engagementError
                    ? 'failed'
                    : engagementUpdatedAt
                    ? 'updated'
                    : 'nodata'
                }
                label={
                  engagementLoading
                    ? 'Checking'
                    : engagementError
                    ? 'Sync Error'
                    : engagementUpdatedAt
                    ? 'Synced'
                    : 'Not Checked'
                }
              />
              {isAuthReady && (
                <button
                  type="button"
                  onClick={onRefreshEngagement}
                  disabled={engagementLoading}
                  aria-label="Refresh engagement stats"
                  className="p-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer focus-ring disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${engagementLoading ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>
        </div>
      </Card>

      {engagementError && (
        <ErrorState
          message={engagementError}
          onRetry={onRefreshEngagement}
          lastUpdatedAt={engagementUpdatedAt}
        />
      )}

      {/* Active / Scheduled / Paused Campaign Banner */}
      {(campaignActive || waitingToStart) && (
        <Card className="border-[var(--brand-border)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <StatusBadge
                  kind={waitingToStart ? 'checking' : campaignPaused ? 'uncertain' : 'accepted'}
                  label={
                    waitingToStart
                      ? 'Scheduled (Server SMTP)'
                      : campaignPaused
                      ? 'Campaign Paused'
                      : 'Dispatch Active'
                  }
                />
                <span className="text-[12px] text-[var(--text-secondary)]">
                  {waitingToStart
                    ? 'Queued on backend scheduler — executes automatically even if you close this tab'
                    : 'Keep this session open while immediate sequential sending runs'}
                </span>
              </div>
              <div className="text-[15px] font-semibold text-[var(--text-primary)] mt-2 font-mono tabular-nums">
                {waitingToStart && scheduledAtMs
                  ? `Starts at ${new Date(scheduledAtMs).toLocaleString()}`
                  : `${results?.length || 0} of ${campaignContacts.length} recipients processed`}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {campaignActive &&
                (campaignPaused ? (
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
                ))}
              <Button
                variant="outline"
                size="sm"
                onClick={onCancelCampaign}
                icon={<XCircle className="w-3.5 h-3.5 text-[var(--danger)]" />}
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('studio')}
                icon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                Open Studio
              </Button>
            </div>
          </div>
        </Card>
      )}

      {showEmptyOnboarding ? (
        <EmptyState
          icon={<Send className="w-6 h-6" />}
          title="Your workspace is ready."
          description="Import your prospect CSV, compose and validate personalized emails in Ivoragraphica Studio, and monitor SMTP acceptance and tracked replies here."
          steps={['Import contacts', 'Compose & check', 'Send campaign']}
          primaryAction={
            <Button
              variant="primary"
              size="lg"
              onClick={() => onNavigate('contacts')}
              icon={<Upload className="w-4 h-4" />}
            >
              Import contacts
            </Button>
          }
          secondaryAction={
            <Button
              variant="outline"
              size="lg"
              onClick={() => onNavigate('studio')}
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Create a draft
            </Button>
          }
        />
      ) : (
        <>
          {/* Max 4 Honest KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              label="Provider-Accepted"
              value={acceptedDisplay}
              detail={acceptedDetail}
              icon={<Send className="w-4 h-4" />}
              tone={acceptedDisplay !== '—' ? 'info' : 'default'}
              status={acceptedDisplay !== '—' ? <StatusBadge kind="accepted" label="SMTP" /> : undefined}
            />
            <MetricCard
              label="Tracked Opens"
              value={metrics.hasTrackedDenominator ? metrics.trackedOpens : '—'}
              detail={
                metrics.hasTrackedDenominator
                  ? `${metrics.openRateDisplay} rate across ${metrics.trackedDispatches} tracked`
                  : 'No tracked dispatches yet'
              }
              icon={<Mail className="w-4 h-4" />}
            />
            <MetricCard
              label="Tracked Clicks"
              value={metrics.hasTrackedDenominator ? metrics.trackedClicks : '—'}
              detail={
                metrics.hasTrackedDenominator
                  ? `${metrics.clickRateDisplay} rate · ${metrics.uniqueClickRecipients} unique`
                  : 'No tracked links clicked yet'
              }
              icon={<MousePointerClick className="w-4 h-4" />}
            />
            <MetricCard
              label="Matched Replies"
              value={replyDisplay}
              detail={`${contacts.length} eligible · ${suppressionCount} suppressed (${protectedOptOutCount} opt-outs)`}
              icon={<MessageSquare className="w-4 h-4" />}
              tone={matchedReplyCount > 0 ? 'success' : 'default'}
            />
          </div>

          {/* Rolling 24h Engagement Monitor */}
          <CampaignPulse
            openEvents={engagementStats?.openEvents || []}
            clickEvents={engagementStats?.clickEvents || []}
            totalSent={engagementStats?.sent || 0}
            campaignActive={campaignActive}
            lastUpdatedAt={engagementUpdatedAt}
          />

          {/* Next Actions + Recent Campaign History */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-5">
              <CardHeader
                title="Next Actions"
                description="Recommended checks based on current workspace state."
              />
              <div className="flex flex-col gap-3">
                {nextActions.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)] flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {item.tone === 'ready' ? (
                        <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                          {item.title}
                        </div>
                        <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate(item.target)}
                    >
                      {item.actionLabel}
                    </Button>
                  </div>
                ))}

                <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> Audience pool
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                    {contacts.length} eligible / {suppressionCount} suppressed
                  </span>
                </div>
              </div>
            </Card>

            <Card className="lg:col-span-7">
              <CardHeader
                title="Recent Campaign Activity"
                description="Completed SMTP campaign runs saved in your browser."
                action={
                  campaignHistory.length > 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onNavigate('analytics')}
                      icon={<ArrowRight className="w-3.5 h-3.5" />}
                    >
                      View Analytics
                    </Button>
                  ) : undefined
                }
              />
              {campaignHistory.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    No completed SMTP campaigns recorded yet.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => onNavigate('studio')}
                  >
                    Prepare first campaign
                  </Button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        <th className="py-2.5 pr-3">Completed</th>
                        <th className="py-2.5 px-3">Subject</th>
                        <th className="py-2.5 px-3 text-right">Attempted</th>
                        <th className="py-2.5 pl-3 text-right">SMTP Accepted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)] text-[13px]">
                      {campaignHistory.slice(0, 5).map((item) => (
                        <tr key={item.id} className="hover:bg-[var(--surface-subtle)]">
                          <td className="py-3 pr-3 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                            {new Date(item.completedAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-3 font-medium text-[var(--text-primary)] max-w-[240px] truncate">
                            {item.subject}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                            {item.totalSent}
                          </td>
                          <td className="py-3 pl-3 text-right font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                            {item.successPercentage}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
