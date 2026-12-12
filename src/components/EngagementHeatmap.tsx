import React, { useState, useMemo } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { Flame, Clock, Calendar, Activity, Info } from 'lucide-react';

interface EngagementEvent {
  timestamp: number;
  email: string;
}

interface EngagementHeatmapProps {
  openEvents: EngagementEvent[];
  clickEvents: EngagementEvent[];
  totalSent: number;
}

const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

// Deterministic simulated pattern used strictly when user toggles Demo Preview
const generateBaselineData = () => {
  const grid: number[][] = Array(7).fill(0).map(() => Array(24).fill(0));
  const clickGrid: number[][] = Array(7).fill(0).map(() => Array(24).fill(0));
  const dayWeights = [0.25, 0.9, 1.4, 1.5, 1.3, 1.0, 0.3];

  for (let day = 0; day < 7; day++) {
    const dayW = dayWeights[day];
    for (let hour = 0; hour < 24; hour++) {
      let hourW = 0.05;
      if (hour >= 8 && hour <= 12) {
        hourW = 0.8 + Math.sin(((hour - 8) * Math.PI) / 4) * 0.7;
      } else if (hour >= 13 && hour <= 17) {
        hourW = 0.6 + Math.sin(((hour - 13) * Math.PI) / 4) * 0.6;
      } else if (hour >= 18 && hour <= 22) {
        hourW = 0.2 + (22 - hour) * 0.08;
      }

      const deterministicDelta = ((day * 7 + hour) % 5) * 0.03;
      const opens = Math.round(Math.max(0, hourW * dayW * 15 + deterministicDelta * 5));
      const clicks = Math.round(Math.max(0, opens * (0.16 + ((day + hour) % 3) * 0.03)));

      grid[day][hour] = opens;
      clickGrid[day][hour] = clicks;
    }
  }

  return { opens: grid, clicks: clickGrid };
};

export const EngagementHeatmap: React.FC<EngagementHeatmapProps> = ({
  openEvents = [],
  clickEvents = [],
}) => {
  const [dataSource, setDataSource] = useState<'live' | 'baseline'>('live');
  const [metricFilter, setMetricFilter] = useState<'all' | 'opens' | 'clicks'>('all');
  const [hoveredCell, setHoveredCell] = useState<{ day: number; hour: number; opens: number; clicks: number } | null>(null);

  const baseline = useMemo(() => generateBaselineData(), []);

  const liveGrid = useMemo(() => {
    const oGrid: number[][] = Array(7).fill(0).map(() => Array(24).fill(0));
    const cGrid: number[][] = Array(7).fill(0).map(() => Array(24).fill(0));

    openEvents.forEach((evt) => {
      const date = new Date(evt.timestamp);
      oGrid[date.getDay()][date.getHours()] += 1;
    });

    clickEvents.forEach((evt) => {
      const date = new Date(evt.timestamp);
      cGrid[date.getDay()][date.getHours()] += 1;
    });

    return { opens: oGrid, clicks: cGrid };
  }, [openEvents, clickEvents]);

  const activeGrid = useMemo(() => {
    return dataSource === 'live' ? liveGrid : baseline;
  }, [dataSource, liveGrid, baseline]);

  const hourlyChartData = useMemo(() => {
    return HOURS.map((hour) => {
      let opens = 0;
      let clicks = 0;

      for (let day = 0; day < 7; day++) {
        opens += activeGrid.opens[day][hour];
        clicks += activeGrid.clicks[day][hour];
      }

      return {
        hourStr: `${String(hour).padStart(2, '0')}:00`,
        hour,
        Opens: opens,
        Clicks: clicks,
        Engagement: opens + clicks,
      };
    });
  }, [activeGrid]);

  const maxVal = useMemo(() => {
    let max = 1;
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        const o = activeGrid.opens[day][hour];
        const c = activeGrid.clicks[day][hour];
        const sum = metricFilter === 'all' ? o + c : metricFilter === 'opens' ? o : c;
        if (sum > max) max = sum;
      }
    }
    return max;
  }, [activeGrid, metricFilter]);

  const getCellBgClass = (val: number) => {
    if (val === 0) return 'bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 border-white dark:border-slate-900';

    const ratio = val / maxVal;
    if (ratio < 0.2) return 'bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 border-white dark:border-slate-900 text-indigo-900';
    if (ratio < 0.4) return 'bg-indigo-100 dark:bg-indigo-900/60 hover:bg-indigo-200 border-white dark:border-slate-900 text-indigo-900';
    if (ratio < 0.6) return 'bg-indigo-200 dark:bg-indigo-800/70 hover:bg-indigo-300 border-white dark:border-slate-900 text-indigo-950';
    if (ratio < 0.8) return 'bg-indigo-400 dark:bg-indigo-600 hover:bg-indigo-500 border-white dark:border-slate-900 text-white';
    if (ratio < 0.95) return 'bg-indigo-600 dark:bg-indigo-500 hover:bg-indigo-700 border-indigo-100 dark:border-slate-900 text-white';
    return 'bg-indigo-700 dark:bg-indigo-400 hover:bg-indigo-800 border-indigo-200 dark:border-slate-900 text-white font-bold';
  };

  const hasLiveEvents = openEvents.length > 0 || clickEvents.length > 0;

  return (
    <div className="flex flex-col gap-6 p-6 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl">
      {/* Upper Control Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Flame className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-bold text-gray-900 dark:text-white text-base">
              Tracked Engagement Heatmap
            </h3>
            <span className="text-[11px] font-medium text-gray-500 dark:text-slate-400">
              · {dataSource === 'live' ? 'Live Tracking Pixels & Redirects' : 'Simulated Preview'}
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
            Hour-by-hour and day-of-week pixel opens and tracked link clicks (subject to client image-prefetching).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Data Source Toggle */}
          <div className="flex bg-gray-100 dark:bg-slate-800 p-1 rounded-lg border border-gray-200 dark:border-slate-700 text-xs">
            <button
              type="button"
              onClick={() => setDataSource('live')}
              className={`px-3 py-1 font-semibold rounded-md transition-colors cursor-pointer ${
                dataSource === 'live'
                  ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-white shadow-2xs'
                  : 'text-gray-500 dark:text-slate-400 hover:text-gray-800 dark:hover:text-white'
              }`}
            >
              Live Campaign Events
            </button>
            <button
              type="button"
              onClick={() => setDataSource('baseline')}
              className={`px-3 py-1 font-semibold rounded-md transition-colors cursor-pointer ${
                dataSource === 'baseline'
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 shadow-2xs'
                  : 'text-gray-500 dark:text-slate-400 hover:text-gray-800 dark:hover:text-white'
              }`}
            >
              Demo Preview (Simulated)
            </button>
          </div>

          {/* Metric Selector */}
          <div className="flex bg-gray-100 dark:bg-slate-800 p-1 rounded-lg border border-gray-200 dark:border-slate-700 text-xs">
            <button
              type="button"
              onClick={() => setMetricFilter('all')}
              className={`px-2.5 py-1 font-semibold rounded-md transition-colors cursor-pointer ${
                metricFilter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                  : 'text-gray-500 dark:text-slate-400'
              }`}
            >
              All Tracked
            </button>
            <button
              type="button"
              onClick={() => setMetricFilter('opens')}
              className={`px-2.5 py-1 font-semibold rounded-md transition-colors cursor-pointer ${
                metricFilter === 'opens'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                  : 'text-gray-500 dark:text-slate-400'
              }`}
            >
              Opens Only
            </button>
            <button
              type="button"
              onClick={() => setMetricFilter('clicks')}
              className={`px-2.5 py-1 font-semibold rounded-md transition-colors cursor-pointer ${
                metricFilter === 'clicks'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                  : 'text-gray-500 dark:text-slate-400'
              }`}
            >
              Clicks Only
            </button>
          </div>
        </div>
      </div>

      {dataSource === 'live' && !hasLiveEvents && (
        <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-4 text-xs text-slate-700 dark:text-slate-300">
          <Info className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
          <div>
            <span className="font-semibold">No live open or click tracking events recorded yet.</span> Cells stay at 0 until recipients load tracked pixels or click tracked links, or you can inspect the{' '}
            <button
              type="button"
              onClick={() => setDataSource('baseline')}
              className="font-bold underline cursor-pointer text-indigo-700 dark:text-indigo-400 hover:text-indigo-950"
            >
              Demo Preview (Simulated)
            </button>
            .
          </div>
        </div>
      )}

      {dataSource === 'baseline' && (
        <div className="flex items-center gap-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 text-xs text-amber-900 dark:text-amber-200">
          <Info className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <span className="font-bold uppercase">Demo Data (Simulated Sample):</span> This view renders deterministic placeholder patterns to preview heatmap shading—not live campaign telemetry.
          </div>
        </div>
      )}

      {/* Grid Heatmap Visualization Section */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between text-xs text-gray-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
          <span className="flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-gray-500 dark:text-slate-400" /> Day / Hour Tracking Grid
          </span>
          <span className="text-right">Darker = More Tracked Events</span>
        </div>

        <div className="overflow-x-auto border border-gray-200 dark:border-slate-800 rounded-xl p-4 bg-gray-50/50 dark:bg-slate-800/30">
          <div className="min-w-[800px] select-none">
            <div className="flex items-center mb-1">
              <div className="w-16 shrink-0 text-[10px] text-gray-400 dark:text-slate-500 font-semibold text-center uppercase">
                Day
              </div>
              <div className="flex-1 flex justify-between">
                {HOURS.map((hour) => (
                  <div key={hour} className="flex-1 text-center text-[10px] text-gray-400 dark:text-slate-500 font-mono tabular-nums font-semibold">
                    {String(hour).padStart(2, '0')}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              {DAYS_OF_WEEK.map((dayName, dayIndex) => (
                <div key={dayName} className="flex items-center">
                  <div className="w-16 shrink-0 text-xs font-semibold text-gray-600 dark:text-slate-300 pr-2">
                    {SHORT_DAYS[dayIndex]}
                  </div>

                  <div className="flex-1 flex gap-[2px]">
                    {HOURS.map((hour) => {
                      const opens = activeGrid.opens[dayIndex][hour];
                      const clicks = activeGrid.clicks[dayIndex][hour];
                      const sumVal = metricFilter === 'all' ? opens + clicks : metricFilter === 'opens' ? opens : clicks;

                      return (
                        <div
                          key={hour}
                          onMouseEnter={() => setHoveredCell({ day: dayIndex, hour, opens, clicks })}
                          onMouseLeave={() => setHoveredCell(null)}
                          className={`flex-1 aspect-square rounded-sm border cursor-pointer transition-colors duration-150 ${getCellBgClass(sumVal)}`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center mt-2 pl-16 text-[9px] text-gray-400 dark:text-slate-500 font-medium">
              <div className="w-1/4 text-left">12:00 AM</div>
              <div className="w-1/4 text-center">6:00 AM</div>
              <div className="w-1/4 text-center">12:00 PM</div>
              <div className="w-1/4 text-right">11:00 PM</div>
            </div>
          </div>
        </div>

        {/* Dynamic Tooltip Info Display */}
        <div className="h-10 flex items-center justify-center bg-gray-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 rounded-lg text-xs font-medium text-gray-700 dark:text-slate-200 px-4">
          {hoveredCell ? (
            <div className="flex items-center gap-4 font-mono tabular-nums">
              <span className="text-gray-900 dark:text-white font-sans font-bold flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-gray-500" /> {DAYS_OF_WEEK[hoveredCell.day]}
              </span>
              <span className="text-gray-900 dark:text-white font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-gray-500" /> {String(hoveredCell.hour).padStart(2, '0')}:00 – {String((hoveredCell.hour + 1) % 24).padStart(2, '0')}:00
              </span>
              <span className="text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 rounded border border-blue-100 dark:border-blue-900">
                {hoveredCell.opens} Opens
              </span>
              <span className="text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded border border-indigo-100 dark:border-indigo-900">
                {hoveredCell.clicks} Clicks
              </span>
            </div>
          ) : (
            <span className="text-gray-400 dark:text-slate-500 italic">
              Hover over any grid cell to inspect tracked open and click counts.
            </span>
          )}
        </div>
      </div>

      {/* Hourly Peaks Area Chart */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between text-xs text-gray-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
          <span className="flex items-center gap-1">
            <Activity className="w-3.5 h-3.5 text-gray-500 dark:text-slate-400" /> Hourly Tracked Events
          </span>
          <span>Aggregated opens & redirects</span>
        </div>

        <div className="h-64 border border-gray-200 dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={hourlyChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="colorOpens" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorClicks" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b8" strokeOpacity={0.2} />
              <XAxis
                dataKey="hourStr"
                tickLine={false}
                axisLine={false}
                tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 500 }}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 500 }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  color: '#f8fafc',
                }}
                labelStyle={{ fontWeight: 'bold', color: '#cbd5e1', fontSize: '11px' }}
                itemStyle={{ fontSize: '11px' }}
              />
              <Legend verticalAlign="top" height={36} iconType="circle" iconSize={8} />
              <Area type="monotone" dataKey="Opens" stroke="#3b82f6" strokeWidth={2} fillOpacity={1} fill="url(#colorOpens)" />
              <Area type="monotone" dataKey="Clicks" stroke="#6366f1" strokeWidth={2} fillOpacity={1} fill="url(#colorClicks)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
