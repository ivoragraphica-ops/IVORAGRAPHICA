import React, { useState, useMemo } from 'react';
import {
  ShieldAlert,
  UserX,
  AlertOctagon,
  Search,
  Plus,
  Trash2,
  Download,
  RotateCcw,
  CheckCircle2,
  ShieldCheck,
  Filter,
  Lock,
  History,
  X,
} from 'lucide-react';
import Papa from 'papaparse';
import { SuppressedContact, SuppressionAuditEntry } from '../types';

interface ReConsentConfirmation {
  confirmedReConsent: boolean;
  reConsentNote: string;
}

interface Props {
  suppressionList: SuppressedContact[];
  auditLog?: SuppressionAuditEntry[];
  onAddSuppressed: (email: string, reason: 'bounced' | 'unsubscribed' | 'manual_blacklist', source?: string) => void;
  onRemoveSuppressed: (
    email: string,
    reConsent?: ReConsentConfirmation
  ) => Promise<boolean> | boolean | void;
  onClearSuppressedByReason: (reason: 'bounced' | 'manual_blacklist') => void;
  addToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export const CrossCampaignSuppressionMemory: React.FC<Props> = ({
  suppressionList,
  auditLog = [],
  onAddSuppressed,
  onRemoveSuppressed,
  onClearSuppressedByReason,
  addToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [reasonFilter, setReasonFilter] = useState<'all' | 'bounced' | 'unsubscribed' | 'manual_blacklist'>('all');
  const [newEmail, setNewEmail] = useState('');
  const [newReason, setNewReason] = useState<'bounced' | 'unsubscribed' | 'manual_blacklist'>('unsubscribed');
  const [newSource, setNewSource] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  // Re-Consent Modal State for Opt-Out Reinstatement
  const [reConsentTarget, setReConsentTarget] = useState<SuppressedContact | null>(null);
  const [reConsentConfirmed, setReConsentConfirmed] = useState(false);
  const [reConsentNote, setReConsentNote] = useState('');
  const [isReinstating, setIsReinstating] = useState(false);

  const stats = useMemo(() => {
    const total = suppressionList.length;
    const bounced = suppressionList.filter(s => s.reason === 'bounced').length;
    const unsubscribed = suppressionList.filter(s => s.reason === 'unsubscribed').length;
    const manual = suppressionList.filter(s => s.reason === 'manual_blacklist').length;
    return { total, bounced, unsubscribed, manual };
  }, [suppressionList]);

  const filteredList = useMemo(() => {
    return suppressionList.filter(item => {
      const matchesSearch =
        item.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.source.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesReason = reasonFilter === 'all' || item.reason === reasonFilter;
      return matchesSearch && matchesReason;
    });
  }, [suppressionList, searchQuery, reasonFilter]);

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    const cleanEmail = newEmail.trim().toLowerCase();

    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      addToast('Please enter a valid email address or domain.', 'warning');
      return;
    }

    onAddSuppressed(cleanEmail, newReason, newSource.trim() || 'Manual Entry');
    setNewEmail('');
    setNewSource('');
    setShowAddForm(false);
    addToast(`Added ${cleanEmail} to cross-campaign suppression memory.`, 'success');
  };

  const handleOpenReConsentModal = (item: SuppressedContact) => {
    setReConsentTarget(item);
    setReConsentConfirmed(false);
    setReConsentNote('');
  };

  const handleSubmitReConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reConsentTarget) return;
    const cleanNote = reConsentNote.trim();
    if (!reConsentConfirmed) {
      addToast('Confirm explicit opt-in re-consent before reinstating an unsubscribed address.', 'warning');
      return;
    }
    if (cleanNote.length < 8) {
      addToast('Provide a documented re-consent reference (at least 8 characters).', 'warning');
      return;
    }

    setIsReinstating(true);
    try {
      const ok = await onRemoveSuppressed(reConsentTarget.email, {
        confirmedReConsent: true,
        reConsentNote: cleanNote,
      });
      if (ok !== false) {
        addToast(
          `Reinstated ${reConsentTarget.email} with documented re-consent recorded in the audit trail.`,
          'info'
        );
        setReConsentTarget(null);
        setReConsentConfirmed(false);
        setReConsentNote('');
      }
    } finally {
      setIsReinstating(false);
    }
  };

  const handleExportCSV = () => {
    if (suppressionList.length === 0) {
      addToast('Suppression memory list is empty.', 'info');
      return;
    }

    const exportData = suppressionList.map(item => ({
      'Email Address': item.email,
      'Reason': item.reason.toUpperCase(),
      'Source / Campaign': item.source,
      'Suppressed At': new Date(item.addedAt).toISOString(),
    }));

    const csv = Papa.unparse(exportData);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `cross_campaign_suppression_memory_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast('Exported cross-campaign suppression list to CSV.', 'success');
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-6 shadow-sm flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-900 rounded-xl text-indigo-600 dark:text-indigo-400 shrink-0">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
              Cross-Campaign Memory &amp; Suppression
              <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <Lock className="w-3 h-3" /> Opt-Outs Compliance-Locked · Live Backend
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
              Permanently remembers opt-outs and hard bounces across campaigns. Unsubscribes cannot be bulk-deleted and require documented re-consent to reinstate.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowAddForm(prev => !prev)}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Suppress Email
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-1.5 bg-gray-50 dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 border border-gray-200 dark:border-slate-700 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-gray-600 dark:text-slate-400" /> Export CSV
          </button>
        </div>
      </div>

      {/* Quick Add Form */}
      {showAddForm && (
        <form onSubmit={handleManualAdd} className="bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 p-4 rounded-xl flex flex-col sm:flex-row items-end gap-3">
          <div className="flex-1 w-full flex flex-col gap-1">
            <label className="text-xs font-bold text-indigo-950 dark:text-indigo-200">Email or Domain to Suppress</label>
            <input
              type="text"
              placeholder="e.g. user@domain.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              required
            />
          </div>

          <div className="w-full sm:w-44 flex flex-col gap-1">
            <label className="text-xs font-bold text-indigo-950 dark:text-indigo-200">Suppression Reason</label>
            <select
              value={newReason}
              onChange={(e) => setNewReason(e.target.value as any)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-lg text-xs font-bold text-gray-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="unsubscribed">Unsubscribed (Protected)</option>
              <option value="bounced">Bounced (Hard)</option>
              <option value="manual_blacklist">Manual Blacklist</option>
            </select>
          </div>

          <div className="flex-1 w-full flex flex-col gap-1">
            <label className="text-xs font-bold text-indigo-950 dark:text-indigo-200">Origin / Campaign Source</label>
            <input
              type="text"
              placeholder="e.g. Campaign #1 Outreach"
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <button
            type="submit"
            className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg shadow-2xs transition-colors shrink-0 cursor-pointer h-[34px]"
          >
            Save
          </button>
        </form>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-gray-50/80 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-800 p-3.5 rounded-xl flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" /> Total Suppressed
          </span>
          <span className="text-2xl font-black text-gray-900 dark:text-white font-mono tabular-nums">{stats.total}</span>
          <span className="text-[10px] text-gray-500 dark:text-slate-400">Auto-excluded across all lists</span>
        </div>

        <div className="bg-red-50/50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/50 p-3.5 rounded-xl flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400 flex items-center gap-1.5">
            <AlertOctagon className="w-3.5 h-3.5 text-red-600" /> Hard Bounces
          </span>
          <span className="text-2xl font-black text-red-900 dark:text-red-200 font-mono tabular-nums">{stats.bounced}</span>
          <span className="text-[10px] text-red-700/80 dark:text-red-300/80">Permanent delivery failures</span>
        </div>

        <div className="bg-amber-50/50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/50 p-3.5 rounded-xl flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
            <UserX className="w-3.5 h-3.5 text-amber-600" /> Protected Opt-Outs
          </span>
          <span className="text-2xl font-black text-amber-950 dark:text-amber-200 font-mono tabular-nums">{stats.unsubscribed}</span>
          <span className="text-[10px] text-amber-800/80 dark:text-amber-300/80">Re-consent required to clear</span>
        </div>

        <div className="bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/50 p-3.5 rounded-xl flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600" /> Manual Blacklist
          </span>
          <span className="text-2xl font-black text-indigo-950 dark:text-indigo-200 font-mono tabular-nums">{stats.manual}</span>
          <span className="text-[10px] text-indigo-800/80 dark:text-indigo-300/80">Custom blocked addresses</span>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gray-50 dark:bg-slate-800/50 p-3 rounded-xl border border-gray-200 dark:border-slate-800">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search suppressed emails or sources..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
          <Filter className="w-3.5 h-3.5 text-gray-500 shrink-0" />
          <span className="text-xs font-bold text-gray-600 dark:text-slate-300 shrink-0">Filter:</span>
          {(['all', 'unsubscribed', 'bounced', 'manual_blacklist'] as const).map(filterKey => (
            <button
              key={filterKey}
              type="button"
              onClick={() => setReasonFilter(filterKey)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 capitalize ${
                reasonFilter === filterKey
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-white dark:bg-slate-900 text-gray-600 dark:text-slate-300 border border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-800'
              }`}
            >
              {filterKey === 'all' ? 'All' : filterKey.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Suppression Table */}
      <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-2xs">
        {filteredList.length === 0 ? (
          <div className="p-8 text-center flex flex-col items-center justify-center gap-2 text-gray-500 dark:text-slate-400">
            <ShieldCheck className="w-8 h-8 text-indigo-400 opacity-60" />
            <p className="text-xs font-semibold text-gray-700 dark:text-slate-300">No suppressed contacts found matching filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50/80 dark:bg-slate-800/60 border-b border-gray-200 dark:border-slate-800 text-[11px] font-bold text-gray-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="px-4 py-2.5">Suppressed Email / Pattern</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Source / Origin</th>
                  <th className="px-4 py-2.5">Date Suppressed</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-800 text-xs">
                {filteredList.map((item) => {
                  const isBounced = item.reason === 'bounced';
                  const isUnsubscribed = item.reason === 'unsubscribed';

                  return (
                    <tr key={item.email} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3 font-bold text-gray-900 dark:text-white font-mono">
                        {item.email}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wider ${
                            isBounced
                              ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800'
                              : isUnsubscribed
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                          }`}
                        >
                          {isBounced && <AlertOctagon className="w-3 h-3 text-red-600" />}
                          {isUnsubscribed && <UserX className="w-3 h-3 text-amber-600" />}
                          {item.reason.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-600 dark:text-slate-300">
                        {item.source}
                      </td>
                      <td className="px-4 py-3 text-gray-500 dark:text-slate-400 font-mono text-[11px] tabular-nums">
                        {new Date(item.addedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isUnsubscribed ? (
                          <button
                            type="button"
                            onClick={() => handleOpenReConsentModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 rounded-md transition-colors cursor-pointer"
                            title="Requires explicit opt-in re-consent verification and audit note"
                          >
                            <Lock className="w-3 h-3" /> Reinstate (Re-Consent)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await onRemoveSuppressed(item.email);
                              if (ok !== false) {
                                addToast(`Removed ${item.email} from suppression memory.`, 'info');
                              }
                            }}
                            className="px-2 py-1 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded transition-colors cursor-pointer"
                            title="Remove bounce or blacklist entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Footer Utility Actions (Notice: NO bulk "Clear Unsubscribes" — opt-outs cannot be bulk wiped) */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs border-t border-gray-100 dark:border-slate-800 pt-3">
        <span className="text-gray-500 dark:text-slate-400">
          Showing <strong>{filteredList.length}</strong> of <strong>{suppressionList.length}</strong> suppressed addresses.
          <span className="ml-2 text-amber-700 dark:text-amber-400 font-medium">
            Opt-outs are compliance-locked against bulk deletion.
          </span>
        </span>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => onClearSuppressedByReason('bounced')}
            className="text-red-600 dark:text-red-400 hover:text-red-800 font-semibold underline cursor-pointer"
          >
            Clear Bounces
          </button>
          <button
            type="button"
            onClick={() => onClearSuppressedByReason('manual_blacklist')}
            className="text-slate-600 dark:text-slate-300 hover:text-slate-900 font-semibold underline cursor-pointer"
          >
            Clear Manual Blacklist
          </button>
        </div>
      </div>

      {/* Opt-Out Reinstatement Audit Trail */}
      <div className="border border-gray-200 dark:border-slate-800 rounded-xl bg-gray-50/70 dark:bg-slate-800/40 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-300 flex items-center gap-1.5">
            <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Opt-Out Reinstatement Audit Trail ({auditLog.length})
          </h3>
          <span className="text-[11px] text-gray-500 dark:text-slate-400">Append-only compliance record</span>
        </div>

        {auditLog.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-slate-400 italic">
            No opt-outs have been reinstated. All unsubscribes remain locked unless reinstated individually with documented re-consent.
          </p>
        ) : (
          <div className="divide-y divide-gray-200 dark:divide-slate-700 max-h-48 overflow-y-auto bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-lg">
            {auditLog.map((entry) => (
              <div key={entry.id} className="px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-gray-900 dark:text-white">{entry.email}</span>
                    <span className="text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                      Reinstated from {entry.previousReason}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-600 dark:text-slate-300 truncate" title={entry.reConsentNote}>
                    Re-consent evidence: {entry.reConsentNote}
                  </p>
                </div>
                <div className="text-[11px] text-gray-500 dark:text-slate-400 shrink-0 sm:text-right font-mono tabular-nums">
                  <div>By: {entry.confirmedBy}</div>
                  <div>{new Date(entry.reinstatedAt).toLocaleString()}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Re-Consent Confirmation Modal */}
      {reConsentTarget && (
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reconsent-modal-title"
        >
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600" />
                <h3 id="reconsent-modal-title" className="text-sm font-bold text-gray-900 dark:text-white">
                  Confirm Documented Opt-In Re-Consent
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReConsentTarget(null)}
                className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white rounded cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitReConsent} className="p-5 flex flex-col gap-4 text-xs">
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-amber-900 dark:text-amber-200 leading-relaxed">
                <strong>{reConsentTarget.email}</strong> previously opted out ({reConsentTarget.source}). Sending commercial outreach without explicit new consent violates CAN-SPAM / GDPR rules.
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={reConsentConfirmed}
                  onChange={(e) => setReConsentConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-gray-300"
                />
                <span className="text-gray-700 dark:text-slate-200 font-medium leading-snug">
                  I attest this recipient provided explicit documented opt-in re-consent to resume email outreach.
                </span>
              </label>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="reconsent-note" className="font-bold text-gray-800 dark:text-slate-200">
                  Documented Re-Consent Reference <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="reconsent-note"
                  rows={3}
                  value={reConsentNote}
                  onChange={(e) => setReConsentNote(e.target.value)}
                  placeholder="e.g. Written reply from prospect on 2026-12-08 requesting studio lookbook updates (Ticket #412)"
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-300 dark:border-slate-700 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  required
                />
                <span className="text-[11px] text-gray-500 dark:text-slate-400">
                  Minimum 8 characters. Saved permanently to the reinstatement audit trail.
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setReConsentTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 font-semibold hover:bg-gray-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReinstating || !reConsentConfirmed || reConsentNote.trim().length < 8}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {isReinstating ? 'Recording Audit Entry...' : 'Confirm & Reinstate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
