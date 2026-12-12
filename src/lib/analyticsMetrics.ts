import { CampaignHistoryItem, SendResult } from '../types';

export interface EngagementEvent {
  timestamp: number;
  email: string;
}

export interface EngagementStatsSnapshot {
  sent: number;
  opens: number;
  clicks: number;
  emails: Record<string, { email: string; subject: string; opens: number; clicks: number }>;
  openEvents?: EngagementEvent[];
  clickEvents?: EngagementEvent[];
}

export interface DerivedAnalyticsMetrics {
  providerAcceptedSession: number;
  failedSession: number;
  skippedSession: number;
  trackedDispatches: number;
  trackedOpens: number;
  trackedClicks: number;
  uniqueOpenRecipients: number;
  uniqueClickRecipients: number;
  openRateDisplay: string;
  clickRateDisplay: string;
  hasTrackedDenominator: boolean;
  historyTotalAttempted: number;
  historyTotalAccepted: number;
  historyAcceptanceRateDisplay: string;
}

/**
 * Single typed aggregation selector for Overview and Analytics metrics.
 * Guarantees zero-denominator ratios render "—" instead of misleading 0.0%.
 */
export function selectCampaignMetrics(
  results: SendResult[] | null,
  engagementStats: EngagementStatsSnapshot | null,
  history: CampaignHistoryItem[]
): DerivedAnalyticsMetrics {
  const providerAcceptedSession = results?.filter((r) => r.status === 'success').length ?? 0;
  const failedSession = results?.filter((r) => r.status === 'error').length ?? 0;
  const skippedSession = results?.filter((r) => r.status === 'skipped').length ?? 0;

  const trackedDispatches = engagementStats?.sent ?? 0;
  const trackedOpens = engagementStats?.opens ?? 0;
  const trackedClicks = engagementStats?.clicks ?? 0;

  const emailEntries = engagementStats?.emails ? Object.values(engagementStats.emails) : [];
  const uniqueOpenRecipients = emailEntries.filter((e) => (e?.opens ?? 0) > 0).length;
  const uniqueClickRecipients = emailEntries.filter((e) => (e?.clicks ?? 0) > 0).length;

  const hasTrackedDenominator = trackedDispatches > 0;
  const openRateDisplay = hasTrackedDenominator
    ? `${((trackedOpens / trackedDispatches) * 100).toFixed(1)}%`
    : '—';
  const clickRateDisplay = hasTrackedDenominator
    ? `${((trackedClicks / trackedDispatches) * 100).toFixed(1)}%`
    : '—';

  const historyTotalAttempted = history.reduce((sum, item) => sum + item.totalSent, 0);
  const historyTotalAccepted = history.reduce((sum, item) => sum + item.successCount, 0);
  const historyAcceptanceRateDisplay =
    historyTotalAttempted > 0
      ? `${((historyTotalAccepted / historyTotalAttempted) * 100).toFixed(1)}%`
      : '—';

  return {
    providerAcceptedSession,
    failedSession,
    skippedSession,
    trackedDispatches,
    trackedOpens,
    trackedClicks,
    uniqueOpenRecipients,
    uniqueClickRecipients,
    openRateDisplay,
    clickRateDisplay,
    hasTrackedDenominator,
    historyTotalAttempted,
    historyTotalAccepted,
    historyAcceptanceRateDisplay,
  };
}
