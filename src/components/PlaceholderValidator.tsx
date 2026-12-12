import React, { useMemo, useEffect, useRef } from 'react';
import { AlertTriangle, Check, Plus, Variable } from 'lucide-react';
import { Contact } from '../types';

export interface PlaceholderValidationSummary {
  missingMap: Record<string, string[]>;
  hasMissing: boolean;
  placeholders: { key: string; fallback?: string; rawMatch: string }[];
  totalContacts: number;
}

export function analyzeBodyPlaceholders(
  body: string,
  contacts: Contact[],
  globalVariables: { key: string; value: string }[]
): PlaceholderValidationSummary {
  if (!body) {
    return { missingMap: {}, hasMissing: false, placeholders: [], totalContacts: contacts.length };
  }

  const regex = /{{\s*([a-zA-Z0-9_.-]+)(?:\s*\|\s*(?:"([^"]*)"|'([^']*)'|([a-zA-Z0-9_.-]+)))?\s*}}/g;
  const placeholders: { key: string; fallback?: string; rawMatch: string }[] = [];
  let match;
  while ((match = regex.exec(body)) !== null) {
    const varName = match[1].trim();
    const fallback = match[2] ?? match[3] ?? match[4];
    if (!placeholders.some(p => p.key.toLowerCase() === varName.toLowerCase())) {
      placeholders.push({ key: varName, fallback, rawMatch: match[0] });
    }
  }

  if (placeholders.length === 0) {
    return { missingMap: {}, hasMissing: false, placeholders: [], totalContacts: contacts.length };
  }

  const activeGlobalKeys = globalVariables
    .filter((g) => g.key && g.key.trim())
    .map((g) => g.key.trim().toLowerCase());

  const missingMap: Record<string, string[]> = {};
  let hasMissing = false;

  placeholders.forEach(({ key, fallback }) => {
    const lowerPlaceholder = key.toLowerCase();

    if (fallback !== undefined || activeGlobalKeys.includes(lowerPlaceholder)) {
      return;
    }

    if (contacts.length > 0) {
      contacts.forEach((contact) => {
        const contactKeys = Object.keys(contact);
        const matchingKey = contactKeys.find((k) => k.toLowerCase() === lowerPlaceholder);
        const value = matchingKey ? contact[matchingKey] : undefined;
        const isMissing = value === undefined || value === null || String(value).trim() === '';

        if (isMissing) {
          if (!missingMap[key]) {
            missingMap[key] = [];
          }
          missingMap[key].push(contact.email || 'Unknown Contact');
          hasMissing = true;
        }
      });
    }
  });

  return {
    missingMap,
    hasMissing,
    placeholders,
    totalContacts: contacts.length,
  };
}

interface PlaceholderValidatorProps {
  body: string;
  contacts: Contact[];
  globalVariables: { key: string; value: string }[];
  onAddGlobalVariable: (key: string, value: string) => void;
  addToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export const PlaceholderValidator: React.FC<PlaceholderValidatorProps> = ({
  body,
  contacts,
  globalVariables,
  onAddGlobalVariable,
  addToast,
}) => {
  const validation = useMemo(
    () => analyzeBodyPlaceholders(body, contacts, globalVariables),
    [body, contacts, globalVariables]
  );

  const warnedPlaceholdersRef = useRef<string[]>([]);

  useEffect(() => {
    if (!validation.hasMissing) {
      warnedPlaceholdersRef.current = [];
      return;
    }

    const currentlyMissing = Object.keys(validation.missingMap);
    const newMissing = currentlyMissing.filter((p) => !warnedPlaceholdersRef.current.includes(p));

    if (newMissing.length > 0) {
      const missingListStr = newMissing.map((p) => `{{${p}}}`).join(', ');
      addToast(
        `Variable Warning: Some contacts are missing values for ${missingListStr}. Add fallback values in Global Variables or update your contact list.`,
        'warning'
      );
      warnedPlaceholdersRef.current = currentlyMissing;
    }
  }, [validation.hasMissing, validation.missingMap, addToast]);

  if (validation.placeholders.length === 0) {
    return null;
  }

  return (
    <div id="placeholder-validator-panel" className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-3 mt-3">
      <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-lg">
            <Variable className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-bold text-gray-900 dark:text-white text-xs">
              Personalization Variable Scan{' '}
              <span className="font-normal text-gray-500 dark:text-slate-400 font-mono tabular-nums">
                · {validation.placeholders.length} detected
              </span>
            </h4>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">
              Deterministic check against loaded contacts and global fallbacks.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {validation.placeholders.map((item) => {
          const missingContacts = validation.missingMap[item.key] || [];
          const isMissing = missingContacts.length > 0;
          const hasFallback = !!item.fallback;

          return (
            <div
              key={item.key}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                isMissing
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  : hasFallback
                    ? 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {isMissing ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              ) : (
                <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              )}
              <span className="font-mono">{item.rawMatch}</span>
              <span className="text-[10px] font-mono tabular-nums opacity-80">
                · {isMissing ? `Missing: ${missingContacts.length}` : hasFallback ? `Fallback: "${item.fallback}"` : 'Mapped'}
              </span>
            </div>
          );
        })}
      </div>

      <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-[11px] text-slate-700 dark:text-slate-300">
        <strong>Fallback Syntax:</strong> Write <code>{'{{firstName | "there"}}'}</code> to render <em>&quot;Hi there,&quot;</em> whenever a recipient&apos;s value is blank.
      </div>

      {validation.hasMissing && (
        <div className="flex flex-col gap-2.5 mt-1">
          {(Object.entries(validation.missingMap) as [string, string[]][]).map(([placeholder, emails]) => {
            const displayEmails = emails.slice(0, 3);
            const remainingCount = emails.length - displayEmails.length;

            return (
              <div
                key={placeholder}
                className="bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 flex flex-col gap-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>Missing data for {"{{"}{placeholder}{"}}"}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddGlobalVariable(placeholder, '');
                      addToast(`Added global variable fallback for {{${placeholder}}}. Set its value above.`, 'success');
                    }}
                    className="flex items-center gap-1 bg-white dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 border border-amber-200 dark:border-amber-700 text-amber-950 dark:text-amber-200 px-2 py-1 rounded text-[10px] font-bold cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3 text-amber-600 dark:text-amber-400" /> Create Global Fallback
                  </button>
                </div>

                <p className="text-[11px] text-amber-800 dark:text-amber-200/90 leading-normal">
                  Contacts missing this field will render a blank string unless a global variable or inline pipe fallback is defined.
                </p>

                <div className="border-t border-amber-200/50 dark:border-amber-800/50 pt-2 flex flex-col gap-1 text-[10px] text-amber-950 dark:text-amber-200 font-medium">
                  <span className="text-amber-900 dark:text-amber-300 font-bold uppercase tracking-wider text-[9px]">Affected Contacts:</span>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {displayEmails.map((email) => (
                      <span key={email} className="bg-white/80 dark:bg-slate-900 border border-amber-200 dark:border-amber-800 px-1.5 py-0.5 rounded font-mono">
                        {email}
                      </span>
                    ))}
                    {remainingCount > 0 && (
                      <span className="bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 px-1.5 py-0.5 rounded font-bold font-mono tabular-nums">
                        +{remainingCount} more
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
