import React, { useState, useEffect, useCallback } from 'react';
import Papa from 'papaparse';
import {
  DollarSign,
  UserCheck,
  Plus,
  Trash2,
  RefreshCw,
  Download,
  Link2,
  Save,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Contact } from '../types';
import { getApiAuthHeaders, getAuthBearerToken, subscribeGmailAuth } from '../lib/gmailAuth';
import { parseApiJson } from '../lib/apiResponse';

export interface PayingClientRecord {
  id: string;
  email: string;
  clientName: string;
  companyName: string;
  dealValue: number;
  stage: 'closed_won' | 'pipeline' | 'expanded';
  closedAt: number;
  campaignSource: string;
  attributionStatus: 'verified_outbound_match' | 'manual_unlinked';
  attributedThreadId?: string;
  crmSyncStatus: 'not_synced' | 'synced' | 'failed';
  crmSyncedAt?: number;
  notes?: string;
}

export interface RoiSettingsState {
  campaignCost: number;
  crmProvider: 'none' | 'hubspot' | 'pipedrive' | 'salesforce' | 'custom_webhook';
  crmWebhookUrl: string;
  autoSyncOnCreate: boolean;
  lastSyncedAt?: number;
  lastSyncStatus?: string;
}

interface Props {
  contacts: Contact[];
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const RevenueROICalculator: React.FC<Props> = ({ contacts, addToast }) => {
  const [deals, setDeals] = useState<PayingClientRecord[]>([]);
  const [settings, setSettings] = useState<RoiSettingsState>({
    campaignCost: 150,
    crmProvider: 'none',
    crmWebhookUrl: '',
    autoSyncOnCreate: false,
  });
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isAddingDeal, setIsAddingDeal] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isSyncingCrm, setIsSyncingCrm] = useState(false);

  const [newClientEmail, setNewClientEmail] = useState('');
  const [newDealValue, setNewDealValue] = useState('3500');
  const [newDealStage, setNewDealStage] = useState<'closed_won' | 'pipeline' | 'expanded'>('closed_won');

  useEffect(() => {
    const unsub = subscribeGmailAuth(({ user }) => {
      setIsSignedIn(Boolean(user));
    });
    return () => unsub();
  }, []);

  const loadRoiData = useCallback(async () => {
    const token = await getAuthBearerToken();
    if (!token) {
      setDeals([]);
      return;
    }
    setIsLoading(true);
    try {
      const headers = await getApiAuthHeaders();
      const res = await fetch('/api/roi', { headers });
      const parsed = await parseApiJson<{
        deals?: PayingClientRecord[];
        settings?: RoiSettingsState;
        error?: string;
      }>(res);
      if (parsed.ok && parsed.data) {
        if (Array.isArray(parsed.data.deals)) setDeals(parsed.data.deals);
        if (parsed.data.settings) setSettings(parsed.data.settings);
      }
    } catch {
      // Ignore background load error
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoiData();
  }, [loadRoiData, isSignedIn]);

  const closedDeals = deals.filter((d) => d.stage !== 'pipeline');
  const totalRevenue = closedDeals.reduce((acc, client) => acc + Number(client.dealValue || 0), 0);
  const pipelineRevenue = deals
    .filter((d) => d.stage === 'pipeline')
    .reduce((acc, client) => acc + Number(client.dealValue || 0), 0);
  const avgDealValue = closedDeals.length > 0 ? Math.round(totalRevenue / closedDeals.length) : 0;
  const roiMultiplier =
    totalRevenue > 0 && settings.campaignCost > 0
      ? `${(totalRevenue / settings.campaignCost).toFixed(1)}x`
      : '—';
  const verifiedMatchCount = deals.filter(
    (d) => d.attributionStatus === 'verified_outbound_match'
  ).length;

  const handleAddPayingClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      addToast('Sign in with Google to log ROI deals to the server.', 'warning');
      return;
    }
    if (!newClientEmail.trim() || !newClientEmail.includes('@')) {
      addToast('Please enter a valid client email address.', 'warning');
      return;
    }

    const val = Number(newDealValue);
    if (isNaN(val) || val <= 0) {
      addToast('Please enter a valid positive deal value.', 'warning');
      return;
    }

    const matchedContact = contacts.find(
      (c) => c.email.toLowerCase() === newClientEmail.trim().toLowerCase()
    );

    setIsAddingDeal(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/roi/deals', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: newClientEmail.trim(),
          clientName: matchedContact?.name || newClientEmail.split('@')[0],
          companyName: matchedContact?.company || 'Direct Account',
          dealValue: val,
          stage: newDealStage,
        }),
      });
      const parsed = await parseApiJson<{ deal?: PayingClientRecord; error?: string }>(
        res,
        'Failed to log deal.'
      );
      if (!parsed.ok || !parsed.data?.deal) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to log deal.', 'error');
        return;
      }

      const deal = parsed.data.deal;
      setDeals((prev) => [deal, ...prev]);
      setNewClientEmail('');
      setNewDealValue('3500');
      addToast(
        `Saved deal for ${deal.clientName} ($${val.toLocaleString()}) — ${
          deal.attributionStatus === 'verified_outbound_match'
            ? 'Verified Outbound Thread Match'
            : 'Manual Attribution'
        }.`,
        'success'
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to save deal.', 'error');
    } finally {
      setIsAddingDeal(false);
    }
  };

  const handleDeleteClient = async (id: string) => {
    try {
      const headers = await getApiAuthHeaders();
      const res = await fetch(`/api/roi/deals/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const parsed = await parseApiJson<{ error?: string }>(res, 'Failed to remove deal.');
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to remove deal.', 'error');
        return;
      }
      setDeals((prev) => prev.filter((c) => c.id !== id));
      addToast('Removed deal from server attribution log.', 'info');
    } catch (err: any) {
      addToast(err?.message || 'Failed to remove deal.', 'error');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      addToast('Sign in with Google first to save CRM & ROI settings.', 'warning');
      return;
    }
    setIsSavingSettings(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/roi/settings', {
        method: 'PUT',
        headers,
        body: JSON.stringify(settings),
      });
      const parsed = await parseApiJson<{ settings?: RoiSettingsState; error?: string }>(
        res,
        'Failed to save ROI & CRM settings.'
      );
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to save settings.', 'error');
        return;
      }
      if (parsed.data?.settings) setSettings(parsed.data.settings);
      addToast('Saved ROI & CRM integration settings to server.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to save settings.', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleSyncToCrm = async () => {
    if (!isSignedIn) {
      addToast('Sign in with Google first to sync deals to your CRM.', 'warning');
      return;
    }
    setIsSyncingCrm(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/roi/crm-sync', {
        method: 'POST',
        headers,
      });
      const parsed = await parseApiJson<{
        success?: boolean;
        message?: string;
        deals?: PayingClientRecord[];
        settings?: RoiSettingsState;
        error?: string;
      }>(res, 'CRM webhook sync failed.');

      if (parsed.data?.deals) setDeals(parsed.data.deals);
      if (parsed.data?.settings) setSettings(parsed.data.settings);

      if (!parsed.ok) {
        addToast(
          parsed.errorMessage || parsed.data?.message || parsed.data?.error || 'CRM sync failed.',
          'error'
        );
        return;
      }
      addToast(parsed.data?.message || 'Synced deals to configured CRM webhook.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'CRM sync failed.', 'error');
    } finally {
      setIsSyncingCrm(false);
    }
  };

  const handleExportCsv = () => {
    if (deals.length === 0) return;
    const csv = Papa.unparse(
      deals.map((d) => ({
        Deal_ID: d.id,
        Email: d.email,
        Client_Name: d.clientName,
        Company: d.companyName,
        Stage: d.stage,
        Deal_Value_USD: d.dealValue,
        Attribution_Status: d.attributionStatus,
        Campaign_Source: d.campaignSource,
        CRM_Sync_Status: d.crmSyncStatus,
        Logged_At: new Date(d.closedAt).toISOString(),
      }))
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'roi_crm_attribution.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900 rounded-xl text-emerald-600 dark:text-emerald-400 shrink-0">
            <DollarSign className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
              Revenue &amp; CRM Attribution
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                · Server-Persisted · Outbound Thread Verified · CRM Webhook Sync
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
              Persists deals on the backend, reconciles attribution against sent campaign threads, and pushes events to your configured HTTPS CRM webhook.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => loadRoiData()}
            disabled={isLoading || !isSignedIn}
            className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-slate-700 text-xs font-semibold text-gray-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={deals.length === 0}
            className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-slate-700 text-xs font-semibold text-gray-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleSyncToCrm}
            disabled={isSyncingCrm || !isSignedIn || !settings.crmWebhookUrl}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Link2 className="w-3.5 h-3.5" />
            {isSyncingCrm ? 'Syncing CRM...' : 'Sync Deals to CRM'}
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-4 rounded-xl flex flex-col justify-between gap-2">
          <span className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300 uppercase tracking-wider">
            Closed Revenue
          </span>
          <div className="text-3xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            ${totalRevenue.toLocaleString()}
          </div>
          <span className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 font-medium font-mono tabular-nums">
            {closedDeals.length} closed · ${pipelineRevenue.toLocaleString()} pipeline
          </span>
        </div>

        <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 p-4 rounded-xl flex flex-col justify-between gap-2">
          <span className="text-[11px] font-bold text-indigo-900 dark:text-indigo-300 uppercase tracking-wider">
            Campaign ROI Multiple
          </span>
          <div className="text-3xl font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
            {roiMultiplier}
          </div>
          <span className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80 font-medium font-mono tabular-nums">
            ${totalRevenue.toLocaleString()} vs ${settings.campaignCost} spend
          </span>
        </div>

        <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 p-4 rounded-xl flex flex-col justify-between gap-2">
          <span className="text-[11px] font-bold text-blue-900 dark:text-blue-300 uppercase tracking-wider">
            Avg Closed Deal Value
          </span>
          <div className="text-3xl font-black font-mono tabular-nums text-blue-700 dark:text-blue-400">
            ${avgDealValue.toLocaleString()}
          </div>
          <span className="text-[11px] text-blue-800/80 dark:text-blue-300/80 font-medium">
            {verifiedMatchCount} outbound-thread verified
          </span>
        </div>

        <div className="bg-gray-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 p-4 rounded-xl flex flex-col justify-between gap-2">
          <span className="text-[11px] font-bold text-gray-700 dark:text-slate-300 uppercase tracking-wider">
            CRM Sync State
          </span>
          <div className="text-sm font-bold text-gray-900 dark:text-white uppercase">
            {settings.crmProvider === 'none' ? 'Not Configured' : settings.crmProvider.replace('_', ' ')}
          </div>
          <span className="text-[11px] text-gray-500 dark:text-slate-400 truncate">
            {settings.lastSyncStatus || (settings.crmWebhookUrl ? 'Webhook configured' : 'Add HTTPS webhook below')}
          </span>
        </div>
      </div>

      {/* Add Deal Form */}
      <form
        onSubmit={handleAddPayingClient}
        className="bg-gray-50 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700 rounded-xl p-4 flex flex-col sm:flex-row items-end gap-3"
      >
        <div className="flex-1 flex flex-col gap-1 w-full">
          <label className="text-xs font-bold text-gray-700 dark:text-slate-200">Client Email</label>
          <input
            type="email"
            value={newClientEmail}
            onChange={(e) => setNewClientEmail(e.target.value)}
            placeholder="buyer@company.com"
            className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div className="w-full sm:w-36 flex flex-col gap-1">
          <label className="text-xs font-bold text-gray-700 dark:text-slate-200">Deal Stage</label>
          <select
            value={newDealStage}
            onChange={(e) => setNewDealStage(e.target.value as any)}
            className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-bold text-gray-900 dark:text-white"
          >
            <option value="closed_won">Closed Won</option>
            <option value="pipeline">Pipeline</option>
            <option value="expanded">Expanded</option>
          </select>
        </div>

        <div className="w-full sm:w-36 flex flex-col gap-1">
          <label className="text-xs font-bold text-gray-700 dark:text-slate-200">Deal Value ($)</label>
          <input
            type="number"
            value={newDealValue}
            onChange={(e) => setNewDealValue(e.target.value)}
            placeholder="3500"
            className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-bold font-mono tabular-nums text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <button
          type="submit"
          disabled={isAddingDeal || !isSignedIn}
          className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" /> {isAddingDeal ? 'Saving...' : 'Log Attribution Deal'}
        </button>
      </form>

      {/* CRM Webhook & Spend Settings */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-gray-50 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700 rounded-xl p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-200">
            CRM Webhook &amp; Campaign Cost Settings (Admin)
          </span>
          {settings.lastSyncedAt && (
            <span className="text-[11px] font-mono text-gray-500 dark:text-slate-400">
              Last sync: {new Date(settings.lastSyncedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-2 flex flex-col gap-1">
            <label className="text-xs font-bold text-gray-700 dark:text-slate-200">Campaign Spend ($)</label>
            <input
              type="number"
              min="0"
              value={settings.campaignCost}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, campaignCost: Math.max(0, Number(e.target.value)) }))
              }
              className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-bold font-mono text-gray-900 dark:text-white"
            />
          </div>

          <div className="md:col-span-3 flex flex-col gap-1">
            <label className="text-xs font-bold text-gray-700 dark:text-slate-200">CRM Provider</label>
            <select
              value={settings.crmProvider}
              onChange={(e) => setSettings((prev) => ({ ...prev, crmProvider: e.target.value as any }))}
              className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-bold text-gray-900 dark:text-white"
            >
              <option value="none">None</option>
              <option value="hubspot">HubSpot Webhook</option>
              <option value="pipedrive">Pipedrive Webhook</option>
              <option value="salesforce">Salesforce Webhook</option>
              <option value="custom_webhook">Custom HTTPS Webhook</option>
            </select>
          </div>

          <div className="md:col-span-5 flex flex-col gap-1">
            <label className="text-xs font-bold text-gray-700 dark:text-slate-200">HTTPS CRM Webhook URL</label>
            <input
              type="url"
              value={settings.crmWebhookUrl}
              onChange={(e) => setSettings((prev) => ({ ...prev, crmWebhookUrl: e.target.value }))}
              placeholder="https://crm.yourcompany.com/webhooks/bulkmail"
              className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-mono text-gray-900 dark:text-white"
            />
          </div>

          <div className="md:col-span-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={isSavingSettings || !isSignedIn}
              className="w-full px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {isSavingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.autoSyncOnCreate}
            onChange={(e) => setSettings((prev) => ({ ...prev, autoSyncOnCreate: e.target.checked }))}
            className="w-4 h-4 rounded border-gray-300"
          />
          Automatically push newly logged deals to the configured HTTPS CRM webhook
        </label>
      </form>

      {/* Deals Log Table */}
      <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="bg-gray-50 dark:bg-slate-800/60 px-4 py-2.5 border-b border-gray-200 dark:border-slate-800 text-xs font-extrabold uppercase text-gray-700 dark:text-slate-200 flex items-center justify-between">
          <span>Server-Persisted Deal Attribution ({deals.length})</span>
          <span>Value &amp; Sync</span>
        </div>

        <div className="divide-y divide-gray-100 dark:divide-slate-800 max-h-[280px] overflow-y-auto">
          {deals.length === 0 ? (
            <div className="p-6 text-center text-xs text-gray-500 dark:text-slate-400 italic">
              {isSignedIn
                ? 'No attribution deals logged yet. Add a converted or pipeline deal above.'
                : 'Sign in with Google to view and sync server-side attribution deals.'}
            </div>
          ) : (
            deals.map((client) => (
              <div
                key={client.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/80 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900 text-emerald-600 dark:text-emerald-400 rounded-lg shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
                      <span>
                        {client.clientName} ({client.companyName})
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                          client.attributionStatus === 'verified_outbound_match'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700'
                        }`}
                      >
                        {client.attributionStatus === 'verified_outbound_match'
                          ? 'Verified Outbound Match'
                          : 'Manual Unlinked'}
                      </span>
                      <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800">
                        {client.stage.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-slate-400 font-mono truncate mt-0.5">
                      {client.email} · {client.campaignSource}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border flex items-center gap-1 ${
                      client.crmSyncStatus === 'synced'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : client.crmSyncStatus === 'failed'
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                        : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700'
                    }`}
                  >
                    {client.crmSyncStatus === 'synced' ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : client.crmSyncStatus === 'failed' ? (
                      <AlertCircle className="w-3 h-3" />
                    ) : null}
                    {client.crmSyncStatus === 'synced'
                      ? 'CRM Synced'
                      : client.crmSyncStatus === 'failed'
                      ? 'Sync Failed'
                      : 'Not Synced'}
                  </span>
                  <span className="text-sm font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded border border-emerald-200 dark:border-emerald-800">
                    +${Number(client.dealValue || 0).toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteClient(client.id)}
                    className="p-1 text-gray-400 hover:text-red-600 transition-colors cursor-pointer"
                    title="Delete deal"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
