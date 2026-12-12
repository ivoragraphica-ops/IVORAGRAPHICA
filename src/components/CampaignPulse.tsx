import React, { useMemo } from 'react';
import { ResponsiveContainer, AreaChart, Area } from 'recharts';
import { Activity, Clock, AlertCircle } from 'lucide-react';

interface EngagementEvent {
  timestamp: number;
  email: string;
}

interface CampaignPulseProps {
  openEvents: EngagementEvent[];
  clickEvents: EngagementEvent[];
  totalSent: number;
  campaignActive: boolean;
  lastUpdatedAt?: number | null;
}

export const CampaignPulse: React.FC<CampaignPulseProps> = ({
  openEvents = [],
  clickEvents = [],
  totalSent = 0,
  campaignActive = false,
  lastUpdatedAt = null,
}) => {
  const last24HoursData = useMemo(() => {
    const now = Date.now();
    const oneHour = 60 * 60 * 1000;

    const hourlyBuckets = Array.from({ length: 24 }, (_, i) => {
      const targetTime = now - (23 - i) * oneHour;
      return {
        timestampStart: targetTime - oneHour / 2,
        timestampEnd: targetTime + oneHour / 2,
        hourLabel: new Date(targetTime).toLocaleTimeString('en-US', { hour: 'numeric', hour12: true }),
        opens: 0,
        clicks: 0,
      };
    });

    openEvents.forEach((evt) => {
      const time = evt.timestamp;
      hourlyBuckets.forEach((bucket) => {
        if (time >= bucket.timestampStart && time < bucket.timestampEnd) {
          bucket.opens += 1;
        }
      });
    });

    clickEvents.forEach((evt) => {
      const time = evt.timestamp;
      hourlyBuckets.forEach((bucket) => {
        if (time >= bucket.timestampStart && time < bucket.timestampEnd) {
          bucket.clicks += 1;
        }
      });
    });

    return hourlyBuckets.map((bucket) => {
      const rate = totalSent > 0 ? parseFloat(((bucket.opens / totalSent) * 100).toFixed(1)) : 0;
      return {
        hourLabel: bucket.hourLabel,
        opens: bucket.opens,
        clicks: bucket.clicks,
        rate: Math.min(100, rate),
      };
    });
  }, [openEvents, clickEvents, totalSent]);

  const pulseMetrics = useMemo(() => {
    let totalOpens = 0;
    let totalClicks = 0;
    let maxHourOpens = 0;
    let peakHourStr = 'N/A';

    last24HoursData.forEach((item) => {
      totalOpens += item.opens;
      totalClicks += item.clicks;
      if (item.opens > maxHourOpens) {
        maxHourOpens = item.opens;
        peakHourStr = item.hourLabel;
      }
    });

    const openRateNum = totalSent > 0 ? (totalOpens / totalSent) * 100 : null;
    const clickRateNum = totalSent > 0 ? (totalClicks / totalSent) * 100 : null;
    const openRateDisplay = openRateNum !== null ? `${openRateNum.toFixed(1)}%` : '—';
    const clickRateDisplay = clickRateNum !== null ? `${clickRateNum.toFixed(1)}%` : '—';
    const hasLiveEvents = totalSent > 0 || openEvents.length > 0 || clickEvents.length > 0;

    let statusLabel = 'Awaiting Tracked Sends';
    let statusClass =
      'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

    if (totalSent > 0 && openEvents.length === 0) {
      statusLabel = 'Pixel & Link Tracking Active';
      statusClass =
        'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800';
    } else if (openRateNum !== null && openRateNum >= 30) {
      statusLabel = 'Elevated Tracked Activity';
      statusClass =
        'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800';
    } else if (totalSent > 0 && openRateNum !== null && openRateNum >= 5) {
      statusLabel = 'Tracked Opens Recorded';
      statusClass =
        'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800';
    } else if (totalSent > 0) {
      statusLabel = 'Low Tracked Open Rate';
      statusClass =
        'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800';
    }

    return {
      totalOpens,
      totalClicks,
      openRateDisplay,
      clickRateDisplay,
      peakHourStr,
      statusLabel,
      statusClass,
      hasLiveEvents,
    };
  }, [last24HoursData, totalSent, openEvents.length, clickEvents.length]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-5 bg-white dark:bg-slate-900 rounded-xl p-6 border border-gray-200 dark:border-slate-800">
      {/* Grid Item 1: Monitor Description & Tracking Disclaimer */}
      <div className="flex flex-col justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] uppercase font-bold text-gray-500 dark:text-slate-400 tracking-wider font-mono tabular-nums">
                Tracking Monitor {campaignActive ? '· Active Dispatch' : '· Polling Every 10s'}
                {lastUpdatedAt ? ` · ${new Date(lastUpdatedAt).toLocaleTimeString()}` : ''}
              </div>
              <h3 className="text-base font-bold text-gray-900 dark:text-white tracking-tight">
                Engagement Monitor
              </h3>
            </div>
          </div>

          <p className="text-xs text-gray-600 dark:text-slate-400 mt-2.5 leading-relaxed">
            Reports rolling 24-hour pixel opens and tracked link redirects only. Subject to client image-prefetching; does not verify inbox placement or SMTP bounces.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${pulseMetrics.statusClass}`}>
            {pulseMetrics.statusLabel}
          </span>
          {!pulseMetrics.hasLiveEvents && (
            <span className="text-[11px] text-gray-500 dark:text-slate-400 font-medium flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 text-gray-400" /> No tracked activity yet
            </span>
          )}
        </div>
      </div>

      {/* Grid Item 2: Core Tracking Metrics */}
      <div className="grid grid-cols-2 gap-4 border-y md:border-y-0 md:border-x border-gray-100 dark:border-slate-800 py-4 md:py-0 md:px-5">
        <div className="flex flex-col justify-center">
          <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-slate-400 tracking-wider">
            Tracked Opens (24h)
          </span>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-3xl font-black text-gray-900 dark:text-white tracking-tight font-mono tabular-nums">
              {pulseMetrics.openRateDisplay}
            </span>
          </div>
          <span className="text-[11px] text-gray-500 dark:text-slate-400 mt-1 block font-medium font-mono tabular-nums">
            {totalSent > 0 ? `${pulseMetrics.totalOpens} opens / ${totalSent} tracked` : 'No tracked dispatches'}
          </span>
        </div>

        <div className="flex flex-col justify-center">
          <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-slate-400 tracking-wider">
            Tracked Link Clicks
          </span>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-3xl font-black text-gray-900 dark:text-white tracking-tight font-mono tabular-nums">
              {pulseMetrics.clickRateDisplay}
            </span>
          </div>
          <span className="text-[11px] text-gray-500 dark:text-slate-400 mt-1 block font-medium font-mono tabular-nums">
            {totalSent > 0 ? `${pulseMetrics.totalClicks} clicks / ${totalSent} tracked` : 'No tracked dispatches'}
          </span>
        </div>
      </div>

      {/* Grid Item 3: Mini-Sparkline Area Chart */}
      <div className="flex flex-col justify-between gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-slate-400 tracking-wider">
            24h Open Curve
          </span>
          <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded-md border border-indigo-100 dark:border-indigo-900 flex items-center gap-1 font-mono tabular-nums">
            <Clock className="w-3 h-3" /> Peak: {pulseMetrics.peakHourStr}
          </span>
        </div>

        <div className="h-20 w-full mt-1">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={last24HoursData} margin={{ top: 2, right: 2, left: 2, bottom: 2 }}>
              <defs>
                <linearGradient id="colorPulseOpens" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="rate"
                stroke="#6366f1"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorPulseOpens)"
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="flex justify-between items-center text-[10px] text-gray-400 dark:text-slate-500 font-semibold mt-1 uppercase tracking-wider">
          <span>24h Ago</span>
          <span>Tracking Timeline</span>
          <span>Now</span>
        </div>
      </div>
    </div>
  );
};
