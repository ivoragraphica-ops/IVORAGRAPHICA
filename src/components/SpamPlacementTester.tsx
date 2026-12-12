import React, { useState } from 'react';
import { ShieldCheck, AlertTriangle, RefreshCw, CheckCircle2, ShieldAlert, Sparkles, FileCheck, Globe } from 'lucide-react';
import { getAuthBearerToken } from '../lib/gmailAuth';
import { parseApiJsonOrThrow } from '../lib/apiResponse';

interface PreFlightCheck {
  label: string;
  status: 'Pass' | 'Warn' | 'Fail';
  detail: string;
}

interface PreFlightReport {
  analysisScope: string;
  overallScore: number;
  riskLevel: string;
  checks: PreFlightCheck[];
  dnsAuth?: {
    checked: boolean;
    domain?: string;
    mxFound?: boolean;
    spfFound?: boolean;
    dmarcFound?: boolean;
  };
  recommendations: string[];
  testedAt: number;
}

interface Props {
  subject: string;
  body: string;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const SpamPlacementTester: React.FC<Props> = ({ subject, body, addToast }) => {
  const [senderDomain, setSenderDomain] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [report, setReport] = useState<PreFlightReport | null>(null);

  const handleRunPreFlightCheck = async () => {
    if (!subject.trim() || !body.trim()) {
      addToast('Enter a subject line and body text before running the pre-flight check.', 'warning');
      return;
    }

    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to run pre-flight copy & DNS inspection.', 'warning');
      return;
    }

    setIsTesting(true);
    try {
      const response = await fetch('/api/seed-spam-test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ subject, body, senderDomain: senderDomain.trim() }),
      });

      const data = await parseApiJsonOrThrow(response, 'Pre-flight analysis failed.');

      setReport(data);
      addToast(`Pre-flight score: ${data.overallScore}/100 (${data.riskLevel})`, 'info');
    } catch (err: any) {
      addToast(err?.message || 'Unable to run pre-flight deliverability check.', 'error');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-6 flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900 rounded-xl text-emerald-600 dark:text-emerald-400 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              Pre-Flight Copy &amp; Domain DNS Inspector{' '}
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                · Heuristic Copy + Live MX/SPF/DMARC
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
              Scans draft copy for spam triggers and link density, and queries live DNS MX/SPF/DMARC records for your sending domain (does not test inbox folder placement).
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Globe className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={senderDomain}
            onChange={(e) => setSenderDomain(e.target.value)}
            placeholder="Optional sending domain for live MX/SPF/DMARC lookup (e.g. yourstudio.com)"
            className="w-full pl-9 pr-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-300 dark:border-slate-700 rounded-xl text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <button
          type="button"
          onClick={handleRunPreFlightCheck}
          disabled={isTesting || !subject.trim() || !body.trim()}
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
          {isTesting ? 'Analyzing Copy & DNS...' : 'Run Pre-Flight Check'}
        </button>
      </div>

      {report && (
        <div className="flex flex-col gap-4">
          <div className="bg-slate-900 text-white p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-slate-800">
            <div>
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Copy Hygiene Score (Heuristic)</div>
              <div className="text-3xl font-black text-emerald-400 font-mono tabular-nums mt-0.5">
                {report.overallScore}/100 <span className="text-sm font-bold text-slate-300">({report.riskLevel})</span>
              </div>
            </div>

            {report.dnsAuth?.checked ? (
              <div className="text-left sm:text-right text-xs space-y-0.5">
                <div className="font-bold text-slate-200">Live DNS Records ({report.dnsAuth.domain})</div>
                <div className="flex sm:justify-end gap-2 font-mono text-[11px]">
                  <span className={report.dnsAuth.mxFound ? 'text-emerald-400' : 'text-red-400'}>
                    MX: {report.dnsAuth.mxFound ? 'Found' : 'Missing'}
                  </span>
                  <span className={report.dnsAuth.spfFound ? 'text-emerald-400' : 'text-amber-400'}>
                    SPF: {report.dnsAuth.spfFound ? 'Found' : 'Missing'}
                  </span>
                  <span className={report.dnsAuth.dmarcFound ? 'text-emerald-400' : 'text-amber-400'}>
                    DMARC: {report.dnsAuth.dmarcFound ? 'Found' : 'Missing'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-400">
                Enter a sending domain above to inspect live MX, SPF &amp; DMARC DNS records.
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {report.checks.map((chk) => {
              const isPass = chk.status === 'Pass';
              const isWarn = chk.status === 'Warn';
              return (
                <div
                  key={chk.label}
                  className={`border rounded-xl p-3.5 flex flex-col gap-1.5 ${
                    isPass
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/20 dark:bg-emerald-950/20'
                      : isWarn
                        ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/20 dark:bg-amber-950/20'
                        : 'border-red-200 dark:border-red-900/60 bg-red-50/20 dark:bg-red-950/20'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-900 dark:text-white">{chk.label}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-gray-800 dark:text-slate-200">
                      {isPass ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : isWarn ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                      )}
                      {chk.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-600 dark:text-slate-300">{chk.detail}</p>
                </div>
              );
            })}
          </div>

          {report.recommendations.length > 0 && (
            <div className="bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 rounded-xl p-4 flex flex-col gap-2">
              <h4 className="text-xs font-extrabold text-indigo-950 dark:text-indigo-200 uppercase tracking-wider">
                Pre-Flight Recommendations
              </h4>
              <ul className="text-xs text-indigo-900 dark:text-indigo-200 flex flex-col gap-1 pl-4 list-disc">
                {report.recommendations.map((rec, idx) => (
                  <li key={idx} className="font-medium">{rec}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
