import React, { useState } from 'react';
import { Building2, Search, UserPlus, CheckCircle2, ShieldCheck, Linkedin, ExternalLink, Sparkles, Loader2, Users, Mail, Globe } from 'lucide-react';
import { Contact } from '../types';
import { getAuthBearerToken } from '../lib/gmailAuth';
import { parseApiJsonOrThrow } from '../lib/apiResponse';

export interface EnrichedProspect {
  name: string;
  title: string;
  email: string;
  linkedinUrl: string;
  confidence: number;
  companyName: string;
  domain: string;
  techStack: string[];
  companySize: string;
  selected?: boolean;
}

interface Props {
  onImportContacts: (newContacts: Contact[]) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const CompanyEnrichmentModule: React.FC<Props> = ({ onImportContacts, addToast }) => {
  const [companyInput, setCompanyInput] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [enrichedData, setEnrichedData] = useState<{
    companyName: string;
    domain: string;
    industry: string;
    employeeCount: string;
    location: string;
    prospects: EnrichedProspect[];
  } | null>(null);

  const [selectedProspectEmails, setSelectedProspectEmails] = useState<Set<string>>(new Set());
  const [searchError, setSearchError] = useState<string | null>(null);

  const handleSearchCompany = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!companyInput.trim()) {
      addToast('Please enter a company name or website domain.', 'warning');
      return;
    }

    const token = await getAuthBearerToken();
    if (!token) {
      const msg = 'Sign in with Google first to run AI company pattern research.';
      setSearchError(msg);
      addToast(msg, 'warning');
      return;
    }

    setIsSearching(true);
    setEnrichedData(null);
    setSearchError(null);

    try {
      const response = await fetch('/api/enrich-company', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ company: companyInput.trim() }),
      });

      const data = await parseApiJsonOrThrow(response, 'Failed to enrich company.');

      setEnrichedData(data);
      const allEmails = new Set<string>((data.prospects || []).map((p: EnrichedProspect) => p.email));
      setSelectedProspectEmails(allEmails);
      addToast(
        `Generated ${data.prospects?.length || 0} AI role pattern(s) for ${data.companyName}. Domain MX checks confirm server reachability only — individual mailboxes are not SMTP-verified.`,
        'info'
      );
    } catch (err: any) {
      const msg = err?.message || 'Unable to reach AI enrichment service.';
      setSearchError(msg);
      addToast(msg, 'error');
    } finally {
      setIsSearching(false);
    }
  };

  const toggleSelectProspect = (email: string) => {
    setSelectedProspectEmails(prev => {
      const next = new Set(prev);
      if (next.has(email)) {
        next.delete(email);
      } else {
        next.add(email);
      }
      return next;
    });
  };

  const handleImportSelected = () => {
    if (!enrichedData || selectedProspectEmails.size === 0) {
      addToast('Please select at least one prospect to import.', 'warning');
      return;
    }

    const selectedList = enrichedData.prospects.filter(p => selectedProspectEmails.has(p.email));
    const newContacts: Contact[] = selectedList.map(p => ({
      email: p.email,
      name: p.name,
      company: p.companyName,
      title: p.title,
    }));

    onImportContacts(newContacts);
    addToast(`Imported ${newContacts.length} suggested contact pattern(s) into campaign list.`, 'success');
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-6 flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 rounded-xl text-blue-600 dark:text-blue-400 shrink-0">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              Company &amp; Role Pattern Prospector{' '}
              <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                · AI Pattern + Domain MX Only
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
              Proposes role email patterns via Gemini and checks domain MX DNS reachability. Individual mailbox existence is not SMTP-verified.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSearchCompany} className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Building2 className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={companyInput}
            onChange={(e) => setCompanyInput(e.target.value)}
            placeholder="e.g. Supabase, Stripe, linear.app, Vercel..."
            className="w-full pl-10 pr-4 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-300 dark:border-slate-700 rounded-xl text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <button
          type="submit"
          disabled={isSearching}
          className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          {isSearching ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Researching Company...
            </>
          ) : (
            <>
              <Search className="w-4 h-4" /> Suggest Role Patterns
            </>
          )}
        </button>
      </form>

      {searchError && (
        <div className="p-3.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-800 dark:text-red-300 font-medium">
          {searchError}
        </div>
      )}

      {enrichedData && (
        <div className="border border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/20 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-blue-200/70 dark:border-blue-900/50 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-extrabold text-gray-900 dark:text-white">{enrichedData.companyName}</h3>
                <span className="text-xs font-mono text-blue-700 dark:text-blue-300 flex items-center gap-1">
                  <Globe className="w-3 h-3" /> {enrichedData.domain}
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
                {enrichedData.industry} · {enrichedData.employeeCount} · {enrichedData.location}
              </p>
            </div>

            <button
              type="button"
              onClick={handleImportSelected}
              disabled={selectedProspectEmails.size === 0}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <UserPlus className="w-4 h-4" /> Import Selected ({selectedProspectEmails.size})
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {enrichedData.prospects.map((prospect) => {
              const isSelected = selectedProspectEmails.has(prospect.email);
              return (
                <div
                  key={prospect.email}
                  onClick={() => toggleSelectProspect(prospect.email)}
                  className={`bg-white dark:bg-slate-900 border rounded-xl p-4 cursor-pointer transition-colors flex flex-col justify-between gap-3 ${
                    isSelected ? 'border-blue-500 ring-1 ring-blue-500/30' : 'border-gray-200 dark:border-slate-800 hover:border-gray-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-gray-900 dark:text-white">
                          {prospect.name}
                        </div>
                        <div className="text-[11px] font-medium text-blue-700 dark:text-blue-400">{prospect.title}</div>
                      </div>

                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500 mt-0.5"
                      />
                    </div>

                    <div className="flex items-center gap-1 text-[11px] font-mono text-gray-600 dark:text-slate-300 bg-gray-50 dark:bg-slate-800 p-2 rounded border border-gray-200 dark:border-slate-700">
                      <Mail className="w-3 h-3 text-gray-400 shrink-0" />
                      <span className="truncate">{prospect.email}</span>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-gray-500 dark:text-slate-400 pt-1">
                      <a
                        href={prospect.linkedinUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-bold"
                      >
                        <Linkedin className="w-3 h-3" /> Search Profile <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                      <span className="font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                        Pattern · {prospect.confidence}% Est.
                      </span>
                    </div>
                  </div>

                  {prospect.techStack && prospect.techStack.length > 0 && (
                    <div className="flex flex-wrap gap-1 border-t border-gray-100 dark:border-slate-800 pt-2">
                      {prospect.techStack.slice(0, 3).map((tech) => (
                        <span key={tech} className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1.5 py-0.5 rounded font-mono">
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
