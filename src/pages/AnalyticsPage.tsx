import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Download,
  Mail,
  MousePointerClick,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { CampaignHistoryItem, Contact, SendResult } from '../types';
import { EngagementStatsSnapshot, selectCampaignMetrics } from '../lib/analyticsMetrics';
import { CampaignOverviewDashboard } from '../components/CampaignOverviewDashboard';
import { EngagementHeatmap } from '../components/EngagementHeatmap';
import { RevenueROICalculator } from '../components/RevenueROICalculator';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardHeader } from '../components/ui/Card';
import { MetricCard } from '../components/ui/MetricCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface AnalyticsPageProps {
  contacts: Contact[];
  filteredContactsCount: number;
  results: SendResult[] | null;
  activeTab: 'results' | 'engagement';
  onSetActiveTab: (tab: 'results' | 'engagement') => void;
  engagementStats: EngagementStatsSnapshot | null;
  engagementLoading: boolean;
  engagementError: string | null;
  engagementUpdatedAt: number | null;
  onRefreshEngagement: () => void;
  isAuthReady: boolean;
  campaignHistory: CampaignHistoryItem[];
  campaignStartTime: number | null;
  campaignEndTime: number | null;
  nowTick: number;
  onExportResults: () => void;
  onDownloadCampaignHistory: () => void;
  onClearHistory: () => void;
  onSuppressOptOut: (email: string, source: string) => void;
  onNavigateStudio: () => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  contacts,
  filteredContactsCount,
  results,
  activeTab,
  onSetActiveTab,
  engagementStats,
  engagementLoading,
  engagementError,
  engagementUpdatedAt,
  onRefreshEngagement,
  isAuthReady,
  campaignHistory,
  campaignStartTime,
  campaignEndTime,
  nowTick,
  onExportResults,
  onDownloadCampaignHistory,
  onClearHistory,
  onSuppressOptOut,
  onNavigateStudio,
  addToast,
}) => {
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'high' | 'low'>('all');
  const [showClearHistoryConfirm, setShowClearHistoryConfirm] = useState(false);

  const metrics = selectCampaignMetrics(results, engagementStats, campaignHistory);

  const filteredHistory = useMemo(() => {
    return campaignHistory.filter((item) => {
      const matchesSearch =
        !historySearch.trim() ||
        item.subject.toLowerCase().includes(historySearch.toLowerCase());
      const matchesStatus =
        historyFilter === 'all' ||
        (historyFilter === 'high' && item.successPercentage >= 90) ||
        (historyFilter === 'low' && item.successPercentage < 90);
      return matchesSearch && matchesStatus;
    });
  }, [campaignHistory, historySearch, historyFilter]);

  const chartData = [
    { name: 'SMTP Accepted', value: metrics.providerAcceptedSession },
    { name: 'Failed', value: metrics.failedSession },
  ];
  const COLORS = ['#16845B', '#C2413A'];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Analytics"
        description="Separated dispatch acceptance, tracked engagement events, campaign logs, and server-synced CRM ROI attribution."
        status={
          engagementUpdatedAt ? (
            <StatusBadge
              kind="updated"
              label={`Updated ${new Date(engagementUpdatedAt).toLocaleTimeString()}`}
            />
          ) : (
            <StatusBadge kind="nodata" label="No sync yet" />
          )
        }
        secondaryActions={
          campaignHistory.length > 0 ? (
            <Button
              variant="outline"
              size="md"
              onClick={onDownloadCampaignHistory}
              icon={<Download className="w-4 h-4" />}
            >
              Download Logs
            </Button>
          ) : undefined
        }
        primaryAction={
          isAuthReady ? (
            <Button
              variant="primary"
              size="md"
              loading={engagementLoading}
              onClick={onRefreshEngagement}
              icon={<RefreshCw className="w-4 h-4" />}
            >
              Refresh Engagement
            </Button>
          ) : undefined
        }
      />

      {engagementError && (
        <ErrorState
          message={engagementError}
          onRetry={onRefreshEngagement}
          lastUpdatedAt={engagementUpdatedAt}
        />
      )}

      {/* Separated Metric Taxonomy Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Dispatch Acceptance (History)"
          value={metrics.historyAcceptanceRateDisplay}
          detail={`${metrics.historyTotalAccepted} accepted / ${metrics.historyTotalAttempted} attempted`}
          icon={<Send className="w-4 h-4" />}
          status={<StatusBadge kind="accepted" label="SMTP Handoff" />}
        />
        <MetricCard
          label="Tracked Opens"
          value={metrics.hasTrackedDenominator ? metrics.trackedOpens : '—'}
          detail={
            metrics.hasTrackedDenominator
              ? `${metrics.openRateDisplay} · ${metrics.uniqueOpenRecipients} unique recipients`
              : 'No tracked dispatches recorded'
          }
          icon={<Mail className="w-4 h-4" />}
        />
        <MetricCard
          label="Tracked Clicks"
          value={metrics.hasTrackedDenominator ? metrics.trackedClicks : '—'}
          detail={
            metrics.hasTrackedDenominator
              ? `${metrics.clickRateDisplay} · ${metrics.uniqueClickRecipients} unique clickers`
              : 'No tracked redirects recorded'
          }
          icon={<MousePointerClick className="w-4 h-4" />}
        />
        <MetricCard
          label="Session Outcomes"
          value={
            results && results.length > 0
              ? `${metrics.providerAcceptedSession} / ${results.length}`
              : '—'
          }
          detail={
            results && results.length > 0
              ? `${metrics.failedSession} failed · ${metrics.skippedSession} suppressed`
              : 'No active session sends'
          }
          icon={<Award className="w-4 h-4" />}
        />
      </div>

      {/* Session Delivery Results & Tracked Engagement */}
      <Card>
        <CardHeader
          title="Delivery Results & Tracked Engagement"
          description="Per-recipient SMTP server responses and backend pixel/click telemetry."
          action={
            <div className="flex items-center gap-1 bg-[var(--surface-muted)] p-1 rounded-[var(--radius-sm)] border border-[var(--border)]">
              <button
                type="button"
                onClick={() => onSetActiveTab('results')}
                className={`px-3 py-1.5 rounded text-[12px] font-semibold cursor-pointer transition-colors ${
                  activeTab === 'results'
                    ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Delivery Results
              </button>
              <button
                type="button"
                onClick={() => onSetActiveTab('engagement')}
                className={`px-3 py-1.5 rounded text-[12px] font-semibold cursor-pointer transition-colors ${
                  activeTab === 'engagement'
                    ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Engagement {engagementStats?.sent ? `(${engagementStats.sent})` : ''}
              </button>
            </div>
          }
        />

        {activeTab === 'results' ? (
          results && results.length > 0 ? (
            <div className="flex flex-col gap-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(() => {
                  const totalSent = results.length;
                  const totalRemaining = Math.max(0, filteredContactsCount - totalSent);
                  const elapsedMs = campaignStartTime
                    ? (campaignEndTime || nowTick) - campaignStartTime
                    : 0;
                  const elapsedMinutes = elapsedMs / 60000;
                  const rate =
                    elapsedMinutes > 0 ? (totalSent / elapsedMinutes).toFixed(1) : '—';

                  return (
                    <>
                      <MetricCard
                        label="Total Processed"
                        value={totalSent}
                        detail="Current browser session"
                      />
                      <MetricCard
                        label="Remaining in Queue"
                        value={totalRemaining}
                        detail="Eligible filtered recipients"
                      />
                      <MetricCard
                        label="Session Throughput"
                        value={rate === '—' ? '—' : `${rate}/min`}
                        detail="Observed dispatch cadence"
                      />
                    </>
                  );
                })()}
              </div>

              {(metrics.providerAcceptedSession > 0 || metrics.failedSession > 0) && (
                <div className="border border-[var(--border)] rounded-[var(--radius-md)] p-5 flex flex-col items-center">
                  <h4 className="text-[14px] font-semibold text-[var(--text-primary)] mb-2">
                    Session SMTP Acceptance Breakdown
                  </h4>
                  <div className="h-60 w-full max-w-md">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={chartData}
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={78}
                          paddingAngle={4}
                          dataKey="value"
                        >
                          {chartData.map((_, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value: number) => [`${value} emails`, '']} />
                        <Legend verticalAlign="bottom" height={32} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="border border-[var(--border)] rounded-[var(--radius-md)] overflow-hidden">
                <div className="bg-[var(--surface-subtle)] px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                    SMTP Server Acceptance Results ({results.length})
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onExportResults}
                    icon={<Download className="w-3.5 h-3.5" />}
                  >
                    Export CSV
                  </Button>
                </div>
                <ul className="max-h-72 overflow-y-auto divide-y divide-[var(--border)]">
                  {results.map((result, idx) => (
                    <li
                      key={idx}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-[13px]"
                    >
                      <span className="font-mono text-[12.5px] text-[var(--text-primary)] truncate">
                        {result.email}
                      </span>
                      {result.status === 'success' ? (
                        <StatusBadge kind="accepted" label="SMTP Accepted" />
                      ) : result.status === 'skipped' ? (
                        <StatusBadge
                          kind="suppressed"
                          label="Skipped (Suppressed)"
                          title={result.error}
                        />
                      ) : (
                        <StatusBadge
                          kind="failed"
                          label={
                            result.errorType === 'hard_bounce'
                              ? 'Hard Bounce'
                              : result.errorType === 'config_or_auth'
                              ? 'Config / Auth Error'
                              : 'Soft Bounce / Retryable'
                          }
                          title={result.error}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <EmptyState
              title="No session delivery results yet"
              description="Run a campaign from Ivoragraphica Studio to inspect per-recipient SMTP responses, or switch to the Engagement tab for tracked opens and clicks."
              primaryAction={
                <Button variant="primary" size="md" onClick={onNavigateStudio}>
                  Open Ivoragraphica Studio
                </Button>
              }
            />
          )
        ) : engagementLoading && !engagementStats ? (
          <LoadingState rows={4} label="Fetching engagement statistics..." />
        ) : engagementStats ? (
          <div className="flex flex-col gap-6">
            <EngagementHeatmap
              openEvents={engagementStats.openEvents || []}
              clickEvents={engagementStats.clickEvents || []}
              totalSent={engagementStats.sent || 0}
            />

            <div className="border border-[var(--border)] rounded-[var(--radius-md)] overflow-hidden">
              <div className="bg-[var(--surface-subtle)] px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  Individual Recipient Activity
                </span>
                <div className="flex items-center gap-4 text-[12px] font-mono tabular-nums text-[var(--text-secondary)]">
                  <span>Total Opens: {engagementStats.opens}</span>
                  <span>Total Clicks: {engagementStats.clicks}</span>
                </div>
              </div>

              <ul className="max-h-80 overflow-y-auto divide-y divide-[var(--border)]">
                {(Object.entries(engagementStats.emails) as [
                  string,
                  { email: string; subject: string; opens: number; clicks: number }
                ][]).map(([id, stats]) => (
                  <li
                    key={id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                        {stats.email}
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)] truncate max-w-md">
                        {stats.subject}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <StatusBadge kind="accepted" label={`${stats.opens} Opens`} />
                      <StatusBadge kind="preview" label={`${stats.clicks} Clicks`} />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          onSuppressOptOut(
                            stats.email,
                            `Opt-Out via Recipient Activity (${stats.subject || 'Campaign'})`
                          )
                        }
                      >
                        Opt-Out
                      </Button>
                    </div>
                  </li>
                ))}
                {Object.keys(engagementStats.emails).length === 0 && (
                  <li className="p-6 text-center text-[13px] text-[var(--text-secondary)]">
                    No tracked recipient activity recorded yet.
                  </li>
                )}
              </ul>
            </div>
          </div>
        ) : (
          <EmptyState
            title="Sign in to view tracked engagement"
            description="Authenticate with Google to retrieve server-side open and click tracking data for your campaigns."
          />
        )}
      </Card>

      {/* Campaign Overview & Searchable History */}
      <Card className="flex flex-col gap-5">
        <CardHeader
          title="Campaign History & Acceptance Trends"
          description="Cumulative SMTP handoff acceptance across completed batch runs."
          action={
            campaignHistory.length > 0 ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onDownloadCampaignHistory}
                  icon={<Download className="w-3.5 h-3.5" />}
                >
                  Download Logs
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setShowClearHistoryConfirm(true)}
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                >
                  Clear History
                </Button>
              </div>
            ) : undefined
          }
        />

        <CampaignOverviewDashboard history={campaignHistory} />

        {campaignHistory.length > 0 && (
          <div className="flex flex-col gap-4 pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter history by subject..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13px] text-[var(--text-primary)] focus-ring"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant={historyFilter === 'all' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setHistoryFilter('all')}
                >
                  All ({campaignHistory.length})
                </Button>
                <Button
                  variant={historyFilter === 'high' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setHistoryFilter('high')}
                >
                  90%+ Accepted
                </Button>
                <Button
                  variant={historyFilter === 'low' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setHistoryFilter('low')}
                >
                  Below 90%
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto border border-[var(--border)] rounded-[var(--radius-md)]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-4 py-3">Completed At</th>
                    <th className="px-4 py-3">Subject Line</th>
                    <th className="px-4 py-3 text-right">Attempted</th>
                    <th className="px-4 py-3 text-right">SMTP Acceptance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-[13px]">
                  {filteredHistory.map((item) => (
                    <tr key={item.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {new Date(item.completedAt).toLocaleDateString()}{' '}
                        {new Date(item.completedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)] max-w-md truncate">
                        {item.subject}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        {item.totalSent}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2.5 justify-end">
                          <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                            {item.successPercentage}%
                          </span>
                          <div className="w-16 h-1.5 rounded bg-[var(--surface-muted)] overflow-hidden hidden sm:block">
                            <div
                              className={`h-1.5 ${
                                item.successPercentage >= 90
                                  ? 'bg-[var(--success)]'
                                  : item.successPercentage < 50
                                  ? 'bg-[var(--danger)]'
                                  : 'bg-[var(--brand)]'
                              }`}
                              style={{ width: `${item.successPercentage}%` }}
                            />
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredHistory.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-8 text-center text-[13px] text-[var(--text-secondary)]"
                      >
                        No campaign history rows match your filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      {/* Server-Synced Revenue Attribution & CRM Integration */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap px-1">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Revenue Attribution &amp; CRM Sync
          </span>
          <StatusBadge
            kind="connected"
            label="Server-persisted · Outbound thread verified"
          />
        </div>
        <RevenueROICalculator contacts={contacts} addToast={addToast} />
      </div>

      <ConfirmDialog
        isOpen={showClearHistoryConfirm}
        tone="danger"
        title="Clear Campaign History?"
        description="This permanently removes all saved campaign dispatch summaries from your browser."
        details={[{ label: 'History entries to remove', value: campaignHistory.length }]}
        confirmLabel="Clear History"
        onCancel={() => setShowClearHistoryConfirm(false)}
        onConfirm={() => {
          onClearHistory();
          setShowClearHistoryConfirm(false);
        }}
      />
    </div>
  );
};
