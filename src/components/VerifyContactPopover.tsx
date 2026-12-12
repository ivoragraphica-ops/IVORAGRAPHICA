import React, { useState, useRef, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Loader2,
  Info,
  RefreshCw,
} from 'lucide-react';
import { Contact } from '../types';

export interface ValidationResult {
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

interface VerifyContactPopoverProps {
  contact: Contact;
  isVerifying: boolean;
  onVerify: () => void;
  onFixTypo?: (originalEmail: string, correctedEmail: string) => void;
  result?: ValidationResult;
}

export const VerifyContactPopover: React.FC<VerifyContactPopoverProps> = ({
  contact,
  isVerifying,
  onVerify,
  onFixTypo,
  result,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Determine status color and concise badge label if result exists
  const isOk = result ? result.domainValid && result.syntaxValid && !result.isDisposable : false;
  const isHighRisk = result ? result.spamRisk === 'high' || !result.domainValid || !result.syntaxValid || result.isDisposable : false;
  const isMediumRisk = result ? result.spamRisk === 'medium' || result.isRole || !!result.typoSuggestion : false;

  let badgeColorClass =
    'bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
  let badgeLabel = 'Check MX';
  let StatusIcon = ShieldCheck;

  if (result) {
    if (isOk && !isMediumRisk) {
      badgeColorClass = 'bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
      badgeLabel = 'Syntax + MX OK';
      StatusIcon = CheckCircle2;
    } else if (isHighRisk) {
      badgeColorClass = 'bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800';
      badgeLabel = result.reason?.includes('MX') 
        ? 'Invalid MX' 
        : result.isDisposable 
        ? 'Disposable' 
        : !result.syntaxValid 
        ? 'Syntax Error' 
        : 'High Risk';
      StatusIcon = ShieldAlert;
    } else if (isMediumRisk) {
      badgeColorClass = 'bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      badgeLabel = result.isRole ? 'Role Prefix' : result.typoSuggestion ? 'Typo Detected' : 'Medium Risk';
      StatusIcon = AlertTriangle;
    }
  }

  return (
    <div className="relative inline-block text-left" ref={popoverRef}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            if (!result) {
              onVerify();
            } else {
              setIsOpen((prev) => !prev);
            }
          }}
          onMouseEnter={() => setIsOpen(true)}
          disabled={isVerifying}
          className={`px-2.5 py-1 text-xs font-bold rounded-md border transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 disabled:opacity-50 ${badgeColorClass}`}
          title={result ? 'Inspect DNS MX & syntax result' : 'Run syntax + domain MX check'}
        >
          {isVerifying ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
          ) : (
            <StatusIcon className="w-3.5 h-3.5" />
          )}
          <span>{isVerifying ? 'Checking...' : badgeLabel}</span>
        </button>

        {result && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onVerify();
            }}
            disabled={isVerifying}
            className="p-1 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
            title="Re-run syntax & domain MX check"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute right-0 bottom-full mb-2 z-50 w-76 bg-slate-900 text-white rounded-xl shadow-xl border border-slate-700 p-3.5 text-xs">
          <div className="absolute -bottom-1.5 right-4 w-3 h-3 bg-slate-900 border-r border-b border-slate-700 rotate-45" />

          <div className="flex items-start justify-between border-b border-slate-800 pb-2 mb-2 gap-2">
            <div className="flex items-center gap-2">
              {result ? (
                isOk ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : isHighRisk ? (
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                )
              ) : (
                <Info className="w-4 h-4 text-indigo-400 shrink-0" />
              )}
              <div>
                <div className="font-bold text-slate-100 truncate max-w-[175px]" title={contact.email}>
                  {contact.email}
                </div>
                <div className="text-[10px] text-slate-400">Syntax &amp; Domain DNS Check</div>
              </div>
            </div>

            {result?.spamRisk && (
              <span
                className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                  result.spamRisk === 'high'
                    ? 'text-red-400'
                    : result.spamRisk === 'medium'
                    ? 'text-amber-300'
                    : 'text-emerald-400'
                }`}
              >
                {result.spamRisk} Risk
              </span>
            )}
          </div>

          {result ? (
            <div className="space-y-2">
              <div className="bg-slate-800/80 p-2 rounded-lg border border-slate-700/80">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-0.5">
                  Check Summary
                </div>
                <div className="text-xs font-semibold text-indigo-300 leading-snug">
                  {result.reason || (isOk ? 'Syntax valid and domain MX active (individual mailbox not probed)' : 'Domain or syntax issue detected')}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px] pt-1">
                <div className="flex items-center justify-between bg-slate-800/40 px-2 py-1 rounded">
                  <span className="text-slate-400">Syntax:</span>
                  <span className={result.syntaxValid ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                    {result.syntaxValid ? 'Valid' : 'Invalid'}
                  </span>
                </div>

                <div className="flex items-center justify-between bg-slate-800/40 px-2 py-1 rounded">
                  <span className="text-slate-400">Domain MX:</span>
                  <span className={result.domainValid ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                    {result.domainValid ? 'Active' : 'Missing'}
                  </span>
                </div>

                <div className="flex items-center justify-between bg-slate-800/40 px-2 py-1 rounded">
                  <span className="text-slate-400">Disposable:</span>
                  <span className={result.isDisposable ? 'text-red-400 font-bold' : 'text-slate-300'}>
                    {result.isDisposable ? 'Yes' : 'No'}
                  </span>
                </div>

                <div className="flex items-center justify-between bg-slate-800/40 px-2 py-1 rounded">
                  <span className="text-slate-400">Mailbox Probe:</span>
                  <span className="text-amber-300 font-semibold">Not Probed</span>
                </div>

                <div className="flex items-center justify-between bg-slate-800/40 px-2 py-1 rounded col-span-2">
                  <span className="text-slate-400">Address Prefix:</span>
                  <span className={result.isRole ? 'text-amber-300 font-bold' : 'text-slate-300'}>
                    {result.isRole ? 'Role / Shared Prefix' : 'Personal Prefix (Mailbox Unverified)'}
                  </span>
                </div>
              </div>

              {result.isRole && (
                <div className="text-[10px] text-amber-200 bg-amber-500/10 border border-amber-500/20 p-2 rounded-lg leading-tight">
                  <strong>Role/Generic Prefix:</strong> Shared inbox (<code className="font-mono text-amber-300 font-bold">info@</code>, <code className="font-mono text-amber-300 font-bold">support@</code>, <code className="font-mono text-amber-300 font-bold">hello@</code>, <code className="font-mono text-amber-300 font-bold">press@</code>). Prefer an individual contact when available.
                </div>
              )}

              {result.typoSuggestion && (
                <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 p-2 rounded-lg flex items-center justify-between gap-2">
                  <div>
                    <strong>Typo Hint:</strong> Did you mean <span className="underline font-bold">{result.typoSuggestion}</span>?
                  </div>
                  {onFixTypo && (
                    <button
                      type="button"
                      onClick={() => {
                        const parts = contact.email.split('@');
                        const corrected = `${parts[0]}@${result.typoSuggestion}`;
                        onFixTypo(contact.email, corrected);
                        setIsOpen(false);
                      }}
                      className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-amber-950 font-bold rounded text-[10px] shrink-0 cursor-pointer transition-colors"
                    >
                      Auto-Fix
                    </button>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                <span className="text-[10px] text-slate-400">DNS MX + Syntax Only</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onVerify();
                  }}
                  disabled={isVerifying}
                  className="px-2 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isVerifying ? 'animate-spin' : ''}`} />
                  <span>Re-check</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2 py-1">
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Run a syntax and DNS MX lookup for this contact. Individual mailbox existence is not probed via SMTP.
              </p>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onVerify();
                }}
                disabled={isVerifying}
                className="w-full py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isVerifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Check Syntax &amp; Domain MX</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
