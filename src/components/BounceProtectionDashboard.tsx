import React, { useMemo, useState } from 'react';
import { 
  AlertTriangle, 
  Trash2, 
  ShieldAlert, 
  RefreshCw, 
  Check, 
  X, 
  AlertCircle, 
  Mail, 
  Database,
  CheckCircle2
} from 'lucide-react';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface ValidationResult {
  _id?: string;
  email: string;
  syntaxValid: boolean;
  domainValid: boolean;
  isDisposable?: boolean;
  isRole?: boolean;
  typoSuggestion?: string;
  spamRisk?: 'high' | 'medium' | 'low';
  reason?: string;
}

interface BounceProtectionDashboardProps {
  integrityReport: {
    validCount: number;
    invalidCount: number;
    checkedAt: number;
    results: ValidationResult[];
  } | null;
  onPurgeContacts: (emailsToPurge: string[]) => void;
  onUpdateContactEmails: (corrections: { original: string; corrected: string }[]) => void;
  onClearReport: () => void;
  isChecking: boolean;
  onRunCheck: () => void;
  contactsCount: number;
  duplicateCount?: number;
  onPurgeDuplicates?: () => void;
  addToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export const BounceProtectionDashboard: React.FC<BounceProtectionDashboardProps> = ({
  integrityReport,
  onPurgeContacts,
  onUpdateContactEmails,
  onClearReport,
  isChecking,
  onRunCheck,
  contactsCount,
  duplicateCount = 0,
  onPurgeDuplicates,
  addToast,
}) => {
  const [confirmPurgeKind, setConfirmPurgeKind] = useState<'highRisk' | 'role' | null>(null);
  const analytics = useMemo(() => {
    if (!integrityReport || !integrityReport.results || integrityReport.results.length === 0) {
      return null;
    }

    const results = integrityReport.results;
    const total = results.length;

    let syntaxInvalidCount = 0;
    let deadDomainCount = 0;
    let disposableCount = 0;
    let roleCount = 0;
    const typoContacts: { email: string; originalDomain: string; correctedDomain: string; correctedEmail: string }[] = [];

    const highRiskEmails: string[] = [];
    const disposableEmails: string[] = [];
    const deadDomainEmails: string[] = [];

    results.forEach((r) => {
      const emailLower = r.email.trim().toLowerCase();
      if (!r.syntaxValid) {
        syntaxInvalidCount++;
        highRiskEmails.push(emailLower);
      } else if (r.isDisposable) {
        disposableCount++;
        highRiskEmails.push(emailLower);
        disposableEmails.push(emailLower);
      } else if (!r.domainValid) {
        deadDomainCount++;
        highRiskEmails.push(emailLower);
        deadDomainEmails.push(emailLower);
      } else if (r.typoSuggestion) {
        const parts = r.email.split('@');
        const local = parts[0];
        const corrected = `${local}@${r.typoSuggestion}`;
        typoContacts.push({
          email: r.email,
          originalDomain: parts[1],
          correctedDomain: r.typoSuggestion,
          correctedEmail: corrected
        });
      }

      if (r.isRole && r.syntaxValid && r.domainValid && !r.isDisposable) {
        roleCount++;
      }
    });

    // Syntax + Domain MX Pass Rate (0 - 100)
    const highRiskCount = highRiskEmails.length;
    const deliverabilityScore = Math.max(0, Math.round(((total - highRiskCount) / total) * 100));

    let healthStatus = 'Syntax & MX Passed';
    let healthColor = 'text-emerald-700 dark:text-emerald-300';
    let progressColor = 'bg-emerald-500';
    let healthDescription = 'Syntax, disposable domain checks, and domain MX records passed. Individual mailbox existence is not SMTP-probed.';

    if (deliverabilityScore < 60) {
      healthStatus = 'High Risk';
      healthColor = 'text-red-700 dark:text-red-400';
      progressColor = 'bg-red-500';
      healthDescription = 'Many addresses failed syntax, disposable-domain, or DNS MX checks and are likely to bounce.';
    } else if (deliverabilityScore < 85) {
      healthStatus = 'Review Recommended';
      healthColor = 'text-amber-700 dark:text-amber-400';
      progressColor = 'bg-amber-500';
      healthDescription = 'Dead MX domains or disposable addresses detected. Purge failing entries before sending.';
    }

    return {
      total,
      syntaxInvalidCount,
      deadDomainCount,
      disposableCount,
      roleCount,
      typoContacts,
      highRiskCount,
      deliverabilityScore,
      healthStatus,
      healthColor,
      progressColor,
      healthDescription,
      highRiskEmails,
      disposableEmails,
      deadDomainEmails
    };
  }, [integrityReport]);

  const handleFixAllTypos = () => {
    if (!analytics || analytics.typoContacts.length === 0) return;
    
    const corrections = analytics.typoContacts.map(tc => ({
      original: tc.email,
      corrected: tc.correctedEmail
    }));

    onUpdateContactEmails(corrections);
    addToast(`Successfully corrected ${corrections.length} email domain typo${corrections.length > 1 ? 's' : ''}!`, 'success');
  };

  const handlePurgeHighRisk = () => {
    if (!analytics || analytics.highRiskEmails.length === 0) return;
    setConfirmPurgeKind('highRisk');
  };

  const roleEmails = useMemo(() => {
    if (!integrityReport || !integrityReport.results) return [];
    return integrityReport.results
      .filter(r => r.isRole)
      .map(r => r.email.trim().toLowerCase());
  }, [integrityReport]);

  const handlePurgeRoleEmails = () => {
    if (roleEmails.length === 0) return;
    setConfirmPurgeKind('role');
  };

  const executeConfirmedPurge = () => {
    if (confirmPurgeKind === 'highRisk' && analytics && analytics.highRiskEmails.length > 0) {
      const count = analytics.highRiskEmails.length;
      onPurgeContacts(analytics.highRiskEmails);
      addToast(`Purged ${count} high-risk address${count > 1 ? 'es' : ''} (dead domains & temporary mailboxes) from list.`, 'success');
    } else if (confirmPurgeKind === 'role' && roleEmails.length > 0) {
      onPurgeContacts(roleEmails);
      addToast(`Purged ${roleEmails.length} role-based / generic team inbox address${roleEmails.length > 1 ? 'es' : ''}.`, 'success');
    }
    setConfirmPurgeKind(null);
  };

  return (
    <div id="bounce-protection-suite" className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="bg-slate-50 dark:bg-slate-800/60 border-b border-gray-200 dark:border-slate-800 px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl border border-indigo-100 dark:border-indigo-900">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-gray-900 dark:text-white text-sm">
              List Hygiene &amp; Domain DNS Check{' '}
              <span className="font-medium text-xs text-indigo-700 dark:text-indigo-400">
                · Syntax + MX Only
              </span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 max-w-2xl">
              Validates RFC syntax, disposable domains, shared role prefixes, and live domain MX records. Confirms domain mail server reachability—not individual mailbox existence.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRunCheck}
            disabled={isChecking || contactsCount === 0}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            {isChecking ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Checking Syntax &amp; MX...
              </>
            ) : (
              <>
                <Database className="w-3.5 h-3.5" />
                Run Syntax &amp; MX Check
              </>
            )}
          </button>
          
          {integrityReport && (
            <button
              type="button"
              onClick={onClearReport}
              className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              title="Clear DNS report"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {!integrityReport && (
        <div className="px-5 py-8 flex flex-col items-center text-center max-w-md mx-auto">
          <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg text-indigo-500 dark:text-indigo-400 mb-3.5">
            <Mail className="w-6 h-6" />
          </div>
          <h4 className="font-bold text-gray-800 dark:text-white text-sm">Domain MX &amp; Syntax Check Pending</h4>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Checks address syntax, known disposable providers, shared role prefixes, and domain MX records. Does not probe individual recipient mailboxes.
          </p>
          <button
            type="button"
            onClick={onRunCheck}
            disabled={isChecking || contactsCount === 0}
            className="mt-4 px-4 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            Check {contactsCount} Recipient Domains
          </button>
        </div>
      )}

      {integrityReport && analytics && (
        <div className="p-5 flex flex-col gap-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-slate-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-bold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Syntax &amp; MX Pass Rate</span>
                <div className="flex items-baseline gap-2.5 mt-1 flex-wrap">
                  <span className="text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight font-mono tabular-nums">{analytics.deliverabilityScore}%</span>
                  <span className={`text-xs font-bold ${analytics.healthColor}`}>
                    {analytics.healthStatus}
                  </span>
                </div>
              </div>
              
              <div className="mt-4">
                <div className="w-full bg-gray-200 dark:bg-slate-700 rounded-full h-2">
                  <div 
                    className={`h-2 rounded-full transition-all duration-500 ${analytics.progressColor}`} 
                    style={{ width: `${analytics.deliverabilityScore}%` }}
                  />
                </div>
                <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-2 font-medium leading-normal">
                  {analytics.healthDescription}
                </p>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-2 gap-3.5">
              <div>
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Syntax + MX Active</span>
                <p className="text-lg font-bold text-gray-900 dark:text-white mt-0.5 font-mono tabular-nums">
                  {analytics.total - analytics.highRiskCount - analytics.roleCount}
                </p>
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-0.5 mt-0.5">
                  <Check className="w-3 h-3 shrink-0" /> Mailbox unprobed
                </span>
              </div>

              <div>
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Dead MX / Disposable</span>
                <p className="text-lg font-bold text-red-600 dark:text-red-400 mt-0.5 font-mono tabular-nums">
                  {analytics.highRiskCount}
                </p>
                <span className="text-[10px] text-red-600 dark:text-red-400 font-semibold flex items-center gap-0.5 mt-0.5">
                  <AlertCircle className="w-3 h-3 shrink-0" /> High bounce risk
                </span>
              </div>

              <div className="border-t border-gray-200 dark:border-slate-700 pt-2.5">
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Role Prefixes</span>
                <p className="text-lg font-bold text-gray-900 dark:text-white mt-0.5 font-mono tabular-nums">
                  {analytics.roleCount}
                </p>
                <span className="text-[10px] text-gray-500 dark:text-slate-400 font-medium block mt-0.5">
                  Shared team addresses
                </span>
              </div>

              <div className="border-t border-gray-200 dark:border-slate-700 pt-2.5">
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Domain Typos</span>
                <p className="text-lg font-bold text-amber-600 dark:text-amber-400 mt-0.5 font-mono tabular-nums">
                  {analytics.typoContacts.length}
                </p>
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-0.5 mt-0.5">
                  Suggested fixes
                </span>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
              <div>
                <h4 className="text-xs font-bold text-gray-800 dark:text-white">Recommended List Cleanup</h4>
                <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-1 leading-normal">
                  {analytics.highRiskCount > 0 
                    ? `Detected ${analytics.highRiskCount} address(es) failing syntax, disposable-domain, or MX checks. Purge before dispatch.` 
                    : 'All checked addresses pass syntax and domain MX checks (individual mailboxes remain unprobed until sent).'}
                </p>
              </div>

              <div className="flex flex-col gap-2 mt-4">
                {analytics.highRiskCount > 0 && (
                  <button
                    type="button"
                    onClick={handlePurgeHighRisk}
                    className="w-full px-3 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Purge Failing Domains ({analytics.highRiskCount})
                  </button>
                )}
                {analytics.typoContacts.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFixAllTypos}
                    className="w-full px-3 py-2 bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold rounded-lg text-xs transition-colors border border-amber-300 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    Auto-Repair Typos ({analytics.typoContacts.length})
                  </button>
                )}
                {analytics.roleCount > 0 && (
                  <button
                    type="button"
                    onClick={handlePurgeRoleEmails}
                    className="w-full px-3 py-2 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-900 dark:text-amber-300 font-bold rounded-lg text-xs border border-amber-200 dark:border-amber-800 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    Purge Flagged Role Inboxes ({analytics.roleCount})
                  </button>
                )}
                {duplicateCount > 0 && onPurgeDuplicates && (
                  <button
                    type="button"
                    onClick={onPurgeDuplicates}
                    className="w-full px-3 py-2 bg-indigo-50 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-indigo-900 dark:text-indigo-300 font-bold rounded-lg text-xs border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    Purge Duplicate Emails ({duplicateCount})
                  </button>
                )}
                {analytics.highRiskCount === 0 && analytics.typoContacts.length === 0 && analytics.roleCount === 0 && duplicateCount === 0 && (
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900 text-xs font-bold justify-center">
                    <CheckCircle2 className="w-4 h-4 shrink-0" /> No Syntax or MX Blockers Found
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {analytics.typoContacts.length > 0 && (
              <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="bg-amber-50/60 dark:bg-amber-950/30 border-b border-gray-200 dark:border-slate-800 px-4 py-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    Domain Typo Suggestions
                  </span>
                  <button
                    type="button"
                    onClick={handleFixAllTypos}
                    className="text-[10px] font-bold text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-800 hover:bg-amber-100 px-2 py-1 rounded border border-amber-200 dark:border-amber-700 transition-colors cursor-pointer"
                  >
                    Fix All Typos
                  </button>
                </div>
                <div className="p-3 divide-y divide-gray-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                  {analytics.typoContacts.map((tc, idx) => (
                    <div key={idx} className="py-2 flex items-center justify-between text-xs gap-3">
                      <div className="truncate font-mono">
                        <span className="text-gray-400">{tc.email.split('@')[0]}@</span>
                        <span className="text-red-500 line-through">{tc.originalDomain}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-gray-400 text-[10px]">to</span>
                        <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-bold font-mono px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                          {tc.correctedDomain}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {analytics.highRiskCount > 0 && (
              <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="bg-red-50/60 dark:bg-red-950/30 border-b border-gray-200 dark:border-slate-800 px-4 py-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-red-900 dark:text-red-300 flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-red-500" />
                    Failing Syntax / MX Addresses
                  </span>
                  <button
                    type="button"
                    onClick={handlePurgeHighRisk}
                    className="text-[10px] font-bold text-white bg-red-600 hover:bg-red-700 px-2 py-1 rounded transition-colors cursor-pointer"
                  >
                    Purge All
                  </button>
                </div>
                <div className="p-3 divide-y divide-gray-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                  {integrityReport.results
                    .filter(r => r.spamRisk === 'high' || !r.syntaxValid || !r.domainValid || r.isDisposable)
                    .map((r, idx) => (
                      <div key={idx} className="py-2 flex items-center justify-between text-xs gap-3">
                        <span className="font-mono text-gray-700 dark:text-slate-300 truncate">{r.email}</span>
                        <span className="shrink-0 text-[10px] font-bold text-red-700 dark:text-red-400">
                          {r.reason || 'Invalid / Dead MX'}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {analytics.roleCount > 0 && (
              <div className="border border-amber-200 dark:border-amber-800 rounded-xl overflow-hidden bg-amber-50/20 dark:bg-amber-950/10 col-span-1 lg:col-span-2">
                <div className="bg-amber-100/70 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-4 py-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    Flagged Role / Shared Inboxes ({analytics.roleCount})
                  </span>
                  <button
                    type="button"
                    onClick={handlePurgeRoleEmails}
                    className="text-[10px] font-bold text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-800 hover:bg-amber-50 px-2.5 py-1 rounded border border-amber-300 dark:border-amber-700 transition-colors cursor-pointer"
                  >
                    Purge All Role Inboxes
                  </button>
                </div>
                <div className="p-3">
                  <p className="text-[11px] text-amber-900 dark:text-amber-200 mb-2 leading-relaxed">
                    <strong>Shared Role Prefixes:</strong> Addresses like <code className="bg-amber-100/80 dark:bg-amber-900/40 px-1 py-0.5 rounded font-mono font-bold">info@</code>, <code className="bg-amber-100/80 dark:bg-amber-900/40 px-1 py-0.5 rounded font-mono font-bold">support@</code>, <code className="bg-amber-100/80 dark:bg-amber-900/40 px-1 py-0.5 rounded font-mono font-bold">hello@</code>, and <code className="bg-amber-100/80 dark:bg-amber-900/40 px-1 py-0.5 rounded font-mono font-bold">press@</code> route to group inboxes. Prefer individual contacts when available.
                  </p>
                  <div className="divide-y divide-amber-200/50 dark:divide-amber-800/50 max-h-44 overflow-y-auto bg-white/80 dark:bg-slate-900 rounded-lg p-2 border border-amber-200/60 dark:border-amber-800">
                    {integrityReport.results
                      .filter(r => r.isRole)
                      .map((r, idx) => (
                        <div key={idx} className="py-1.5 flex items-center justify-between text-xs">
                          <span className="font-mono text-gray-800 dark:text-slate-200 font-semibold truncate">{r.email}</span>
                          <span className="text-[10px] text-amber-800 dark:text-amber-300 font-bold shrink-0">
                            Shared Role Prefix
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmPurgeKind !== null}
        tone="danger"
        title={
          confirmPurgeKind === 'highRisk'
            ? 'Purge Failing Domain & Syntax Contacts?'
            : 'Purge Role / Shared Inbox Contacts?'
        }
        description={
          confirmPurgeKind === 'highRisk'
            ? 'Contacts with invalid syntax, disposable domains, or missing DNS MX records will be removed from your active contact list.'
            : 'Addresses with shared team prefixes (such as info@, support@, hello@) will be removed from your active contact list.'
        }
        details={[
          {
            label: 'Contacts affected',
            value:
              confirmPurgeKind === 'highRisk'
                ? analytics?.highRiskEmails.length ?? 0
                : roleEmails.length,
          },
        ]}
        confirmLabel="Purge Contacts"
        onCancel={() => setConfirmPurgeKind(null)}
        onConfirm={executeConfirmedPurge}
      />
    </div>
  );
};
