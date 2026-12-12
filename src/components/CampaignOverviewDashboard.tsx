import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  TrendingUp,
  BarChart3,
  Layers,
  Award,
  Send,
  CheckCircle2,
  AlertTriangle,
  Filter,
} from 'lucide-react';
import { CampaignHistoryItem } from '../types';

interface CampaignOverviewDashboardProps {
  history: CampaignHistoryItem[];
}

export const CampaignOverviewDashboard: React.FC<CampaignOverviewDashboardProps> = ({
  history,
}) => {
  const [chartView, setChartView] = useState<'cumulative' | 'comparison' | 'volume'>('cumulative');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | 'all'>('all');

  const chartData = useMemo(() => {
    if (!history || history.length === 0) return [];

    const sorted = [...history].sort((a, b) => a.completedAt - b.completedAt);

    let cumulativeSent = 0;
    let cumulativeSuccess = 0;

    return sorted.map((item, index) => {
      cumulativeSent += item.totalSent;
      cumulativeSuccess += item.successCount;
      const cumulativeRate =
        cumulativeSent > 0 ? Math.round((cumulativeSuccess / cumulativeSent) * 1000) / 10 : 0;

      const dateObj = new Date(item.completedAt);
      const formattedDate = dateObj.toLocaleDateString([], { month: 'short', day: 'numeric' });
      const formattedTime = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const shortSubject = item.subject.length > 22 ? `${item.subject.slice(0, 22)}...` : item.subject;

      return {
        id: item.id,
        index: index + 1,
        campaignLabel: `#${index + 1} ${shortSubject}`,
        fullSubject: item.subject,
        dateLabel: `${formattedDate} ${formattedTime}`,
        rawDate: item.completedAt,
        totalSent: item.totalSent,
        successCount: item.successCount,
        failedCount: Math.max(0, item.totalSent - item.successCount),
        successRate: item.successPercentage,
        cumulativeSent,
        cumulativeSuccess,
        cumulativeRate,
      };
    });
  }, [history]);

  const filteredData = useMemo(() => {
    if (selectedCampaignId === 'all') return chartData;
    return chartData.filter((d) => d.id === selectedCampaignId);
  }, [chartData, selectedCampaignId]);

  const stats = useMemo(() => {
    if (!chartData || chartData.length === 0) {
      return {
        totalCampaigns: 0,
        totalSent: 0,
        totalSuccess: 0,
        cumulativeRate: 0,
        avgRate: 0,
        bestCampaign: null as (typeof chartData)[0] | null,
      };
    }

    const totalCampaigns = chartData.length;
    const lastItem = chartData[chartData.length - 1];
    const totalSent = lastItem.cumulativeSent;
    const totalSuccess = lastItem.cumulativeSuccess;
    const cumulativeRate = lastItem.cumulativeRate;

    const sumRates = chartData.reduce((acc, curr) => acc + curr.successRate, 0);
    const avgRate = Math.round((sumRates / totalCampaigns) * 10) / 10;

    const bestCampaign = [...chartData].sort((a, b) => b.successRate - a.successRate)[0];

    return {
      totalCampaigns,
      totalSent,
      totalSuccess,
      cumulativeRate,
      avgRate,
      bestCampaign,
    };
  }, [chartData]);

  if (!history || history.length === 0) {
    return (
      <div
        id="campaign-overview-empty"
        className="bg-slate-50/70 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700 rounded-xl p-8 flex flex-col items-center text-center gap-3"
      >
        <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl border border-indigo-100 dark:border-indigo-900">
          <TrendingUp className="w-7 h-7" />
        </div>
        <div className="max-w-md">
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            SMTP Campaign Acceptance History
          </h3>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 leading-relaxed">
            No completed SMTP campaign runs recorded yet. Launch an SMTP batch from Ivoragraphica Studio to inspect server handoff acceptance vs rejection rates here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      id="campaign-overview-dashboard"
      className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col gap-5 p-6"
    >
      {/* Dashboard Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-lg border border-indigo-100 dark:border-indigo-900">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              SMTP Acceptance & Trend Analytics
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400">
              Server handoff acceptance across completed SMTP batch runs (does not measure inbox folder placement or direct Gmail sends)
            </p>
          </div>
        </div>

        {/* View Switcher Controls */}
        <div className="flex items-center bg-gray-100 dark:bg-slate-800 p-1 rounded-lg border border-gray-200 dark:border-slate-700 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setChartView('cumulative')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              chartView === 'cumulative'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-300 shadow-2xs'
                : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            Cumulative Trend
          </button>
          <button
            type="button"
            onClick={() => setChartView('comparison')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              chartView === 'comparison'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-300 shadow-2xs'
                : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Acceptance Comparison
          </button>
          <button
            type="button"
            onClick={() => setChartView('volume')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              chartView === 'volume'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-300 shadow-2xs'
                : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Handoff Breakdown
          </button>
        </div>
      </div>

      {/* Overview Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <div className="bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 rounded-xl p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-gray-500 dark:text-slate-400">
            <span className="text-[10px] font-bold uppercase tracking-wider">Cumulative Acceptance</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-extrabold text-gray-900 dark:text-white font-mono tabular-nums">
              {stats.cumulativeRate}%
            </div>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-0.5 font-mono tabular-nums">
              {stats.totalSuccess} accepted / {stats.totalSent} attempted
            </p>
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 rounded-xl p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-gray-500 dark:text-slate-400">
            <span className="text-[10px] font-bold uppercase tracking-wider">Avg Acceptance Rate</span>
            <BarChart3 className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-extrabold text-gray-900 dark:text-white font-mono tabular-nums">
              {stats.avgRate}%
            </div>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 font-medium mt-0.5 font-mono tabular-nums">
              Across {stats.totalCampaigns} completed {stats.totalCampaigns === 1 ? 'campaign' : 'campaigns'}
            </p>
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 rounded-xl p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-gray-500 dark:text-slate-400">
            <span className="text-[10px] font-bold uppercase tracking-wider">Total Attempted</span>
            <Send className="w-4 h-4 text-blue-500" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-extrabold text-gray-900 dark:text-white font-mono tabular-nums">
              {stats.totalSent.toLocaleString()}
            </div>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 font-medium mt-0.5">
              SMTP attempts (suppressed excluded)
            </p>
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 rounded-xl p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-gray-500 dark:text-slate-400">
            <span className="text-[10px] font-bold uppercase tracking-wider">Highest Acceptance Run</span>
            <Award className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 truncate">
            <div className="text-base font-extrabold text-gray-900 dark:text-white truncate" title={stats.bestCampaign?.fullSubject}>
              {stats.bestCampaign?.fullSubject || 'N/A'}
            </div>
            <p className="text-[11px] text-amber-700 dark:text-amber-400 font-bold mt-0.5 font-mono tabular-nums">
              {stats.bestCampaign?.successRate}% accepted ({stats.bestCampaign?.totalSent} attempted)
            </p>
          </div>
        </div>
      </div>

      {/* Main Chart Visualization Panel */}
      <div className="bg-slate-50/60 dark:bg-slate-800/30 border border-gray-200 dark:border-slate-700 rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-gray-800 dark:text-slate-200 uppercase tracking-wide flex items-center gap-1.5">
              {chartView === 'cumulative' && 'Cumulative SMTP Provider Acceptance (%)'}
              {chartView === 'comparison' && 'Individual Campaign Acceptance Rates (%)'}
              {chartView === 'volume' && 'Dispatch Breakdown (Accepted by SMTP vs Failed/Rejected)'}
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">
              {chartView === 'cumulative' && 'Cumulative SMTP 250 OK handoff percentage across runs (does not verify inbox folder placement).'}
              {chartView === 'comparison' && 'Direct comparison of each completed SMTP batch acceptance rate.'}
              {chartView === 'volume' && 'Count of SMTP-accepted messages versus failed or rejected attempts per batch.'}
            </p>
          </div>

          {chartData.length > 3 && (
            <div className="flex items-center gap-1.5 shrink-0 text-xs">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-md text-xs py-1 px-2 text-gray-700 dark:text-slate-200 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="all">All Campaigns ({chartData.length})</option>
                {chartData.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.index}: {c.fullSubject.slice(0, 30)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="w-full h-72 pt-2">
          <ResponsiveContainer width="100%" height="100%">
            {chartView === 'cumulative' ? (
              <AreaChart data={filteredData} margin={{ top: 10, right: 20, left: 0, bottom: 25 }}>
                <defs>
                  <linearGradient id="cumulativeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="individualGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} vertical={false} />
                <XAxis
                  dataKey="campaignLabel"
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  angle={-15}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} unit="%" />
                <Tooltip content={<CustomTooltip />} />
                <Legend verticalAlign="top" align="right" wrapperStyle={{ fontSize: '11px', paddingBottom: '10px' }} />
                <ReferenceLine
                  y={90}
                  stroke="#10b981"
                  strokeDasharray="4 4"
                  label={{
                    value: '90% Target',
                    fill: '#10b981',
                    fontSize: 10,
                    position: 'insideTopRight',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeRate"
                  name="Cumulative Acceptance (%)"
                  stroke="#4f46e5"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#cumulativeGrad)"
                  activeDot={{ r: 6, stroke: '#312e81', strokeWidth: 2 }}
                />
                <Area
                  type="monotone"
                  dataKey="successRate"
                  name="Single Batch Acceptance (%)"
                  stroke="#10b981"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  fillOpacity={1}
                  fill="url(#individualGrad)"
                />
              </AreaChart>
            ) : chartView === 'comparison' ? (
              <BarChart data={filteredData} margin={{ top: 10, right: 20, left: 0, bottom: 25 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} vertical={false} />
                <XAxis
                  dataKey="campaignLabel"
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  angle={-15}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} unit="%" />
                <Tooltip content={<CustomTooltip />} />
                <Legend verticalAlign="top" align="right" wrapperStyle={{ fontSize: '11px', paddingBottom: '10px' }} />
                <ReferenceLine
                  y={85}
                  stroke="#f59e0b"
                  strokeDasharray="3 3"
                  label={{
                    value: '85% Target',
                    fill: '#f59e0b',
                    fontSize: 10,
                    position: 'insideTopLeft',
                  }}
                />
                <Bar
                  dataKey="successRate"
                  name="Batch Acceptance Rate (%)"
                  fill="#6366f1"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={45}
                />
              </BarChart>
            ) : (
              <BarChart data={filteredData} margin={{ top: 10, right: 20, left: 0, bottom: 25 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} vertical={false} />
                <XAxis
                  dataKey="campaignLabel"
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  angle={-15}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <Tooltip content={<CustomTooltip />} />
                <Legend verticalAlign="top" align="right" wrapperStyle={{ fontSize: '11px', paddingBottom: '10px' }} />
                <Bar dataKey="successCount" name="Accepted by SMTP" stackId="a" fill="#10b981" maxBarSize={45} />
                <Bar
                  dataKey="failedCount"
                  name="Failed / Rejected"
                  stackId="a"
                  fill="#ef4444"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={45}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      <ABTestStatisticalConfidenceCalculator />
    </div>
  );
};

const ABTestStatisticalConfidenceCalculator = () => {
  const [variantA, setVariantA] = useState({ name: 'Variant A Subject', sent: 100, opens: 30 });
  const [variantB, setVariantB] = useState({ name: 'Variant B Subject', sent: 100, opens: 45 });

  const stats = useMemo(() => {
    const nA = Math.max(1, variantA.sent);
    const nB = Math.max(1, variantB.sent);
    const pA = Math.min(1, Math.max(0, variantA.opens / nA));
    const pB = Math.min(1, Math.max(0, variantB.opens / nB));

    const rateA = Math.round(pA * 1000) / 10;
    const rateB = Math.round(pB * 1000) / 10;

    const pPool = (variantA.opens + variantB.opens) / (nA + nB);
    const se = Math.sqrt(Math.max(0, pPool * (1 - pPool) * (1 / nA + 1 / nB)));

    let zScore = 0;
    if (se > 0) {
      zScore = Math.abs(pA - pB) / se;
    }

    const normalCdf = (x: number) => {
      const t = 1 / (1 + 0.2316419 * Math.abs(x));
      const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
      const prob =
        d *
        t *
        (0.31938153 +
          t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
      return x >= 0 ? 1 - prob : prob;
    };
    const pValue = Math.max(0.0001, 2 * (1 - normalCdf(zScore)));
    const confidencePercent = Math.min(99.9, Math.round((1 - pValue) * 1000) / 10);
    const isSignificant = confidencePercent >= 95.0;

    let winner = 'Variant B';
    if (pA > pB) {
      winner = 'Variant A';
    }

    return {
      rateA,
      rateB,
      zScore: Math.round(zScore * 100) / 100,
      pValue: Math.round(pValue * 1000) / 1000,
      confidencePercent,
      isSignificant,
      winner,
      liftPercent: Math.round(Math.abs(rateA - rateB) * 10) / 10,
    };
  }, [variantA, variantB]);

  return (
    <div className="bg-slate-50/70 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between border-b border-gray-200/80 dark:border-slate-700 pb-2.5 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-900 dark:text-white">
              A/B Test Significance Calculator · Manual Input Tool
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-slate-400">
              Enter observed counts below to compute a two-proportion Z-test locally.
            </p>
          </div>
        </div>
        <span
          className={`text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-md border font-mono tabular-nums ${
            stats.isSignificant
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
          }`}
        >
          {stats.isSignificant ? `Significant (${stats.confidencePercent}%)` : 'Not Yet Significant'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-800 dark:text-slate-200">Variant A</span>
            <span className="text-xs font-extrabold text-indigo-700 dark:text-indigo-400 font-mono tabular-nums">
              {stats.rateA}% Observed Rate
            </span>
          </div>
          <input
            type="text"
            value={variantA.name}
            onChange={(e) => setVariantA({ ...variantA, name: e.target.value })}
            className="text-xs bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded px-2 py-1 font-medium text-gray-900 dark:text-white"
          />
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="text-[10px] font-semibold text-gray-500 dark:text-slate-400">Sent Volume</label>
              <input
                type="number"
                value={variantA.sent}
                onChange={(e) => setVariantA({ ...variantA, sent: Number(e.target.value) })}
                className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded px-2 py-1 font-mono tabular-nums font-bold text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-gray-500 dark:text-slate-400">Opens / Clicks</label>
              <input
                type="number"
                value={variantA.opens}
                onChange={(e) => setVariantA({ ...variantA, opens: Number(e.target.value) })}
                className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded px-2 py-1 font-mono tabular-nums font-bold text-gray-900 dark:text-white"
              />
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-800 dark:text-slate-200">Variant B</span>
            <span className="text-xs font-extrabold text-indigo-700 dark:text-indigo-400 font-mono tabular-nums">
              {stats.rateB}% Observed Rate
            </span>
          </div>
          <input
            type="text"
            value={variantB.name}
            onChange={(e) => setVariantB({ ...variantB, name: e.target.value })}
            className="text-xs bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded px-2 py-1 font-medium text-gray-900 dark:text-white"
          />
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="text-[10px] font-semibold text-gray-500 dark:text-slate-400">Sent Volume</label>
              <input
                type="number"
                value={variantB.sent}
                onChange={(e) => setVariantB({ ...variantB, sent: Number(e.target.value) })}
                className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded px-2 py-1 font-mono tabular-nums font-bold text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-gray-500 dark:text-slate-400">Opens / Clicks</label>
              <input
                type="number"
                value={variantB.opens}
                onChange={(e) => setVariantB({ ...variantB, opens: Number(e.target.value) })}
                className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded px-2 py-1 font-mono tabular-nums font-bold text-gray-900 dark:text-white"
              />
            </div>
          </div>
        </div>
      </div>

      <div
        className={`p-3 rounded-lg border text-xs flex flex-col gap-1 ${
          stats.isSignificant
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
            : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200'
        }`}
      >
        <div className="flex items-center justify-between font-bold flex-wrap gap-2">
          <span className="flex items-center gap-1.5">
            {stats.isSignificant ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            )}
            {stats.isSignificant
              ? `${stats.winner} wins with ${stats.confidencePercent}% confidence`
              : `Sample too small for 95% confidence (${stats.confidencePercent}% level)`}
          </span>
          <span className="font-mono tabular-nums">
            Z = {stats.zScore} | p = {stats.pValue}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed opacity-90">
          {stats.isSignificant
            ? `${stats.winner} shows a ${stats.liftPercent}% difference at the ${stats.confidencePercent}% confidence threshold.`
            : 'Collect more campaign observations before locking in a winning subject variation.'}
        </p>
      </div>
    </div>
  );
};

const CustomTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-slate-900 text-white p-3 rounded-xl shadow-lg border border-slate-700 max-w-xs text-xs">
        <div className="flex items-center justify-between border-b border-slate-700 pb-1.5 mb-2 gap-2">
          <span className="font-bold text-indigo-300 truncate">{data.fullSubject}</span>
          <span className="text-[10px] text-slate-400 shrink-0">{data.dateLabel}</span>
        </div>

        <div className="space-y-1 text-[11px] font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300 font-sans">SMTP Acceptance:</span>
            <span
              className={`font-bold ${
                data.successRate >= 90 ? 'text-emerald-400' : data.successRate < 70 ? 'text-red-400' : 'text-amber-300'
              }`}
            >
              {data.successRate}%
            </span>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300 font-sans">Cumulative Acceptance:</span>
            <span className="font-bold text-indigo-400">{data.cumulativeRate}%</span>
          </div>

          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800">
            <span className="text-slate-400 font-sans">Attempted:</span>
            <span className="text-slate-200">{data.totalSent} emails</span>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400 font-sans">Accepted / Rejected:</span>
            <span className="text-slate-200">
              <span className="text-emerald-400">{data.successCount}</span> /{' '}
              <span className="text-red-400">{data.failedCount}</span>
            </span>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
