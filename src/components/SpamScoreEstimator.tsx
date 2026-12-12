import React, { useMemo } from 'react';
import { ShieldCheck, ShieldAlert, AlertTriangle, Check, ArrowRight, AlertCircle, Info } from 'lucide-react';

interface SpamScoreEstimatorProps {
  subjects: string[];
  body: string;
  hasUnsubscribe: boolean;
  missingPlaceholders?: string[];
}

interface SpamRule {
  id: string;
  category: 'urgency' | 'financial' | 'hype' | 'formatting' | 'compliance';
  name: string;
  description: string;
  test: (subjects: string[], body: string, hasUnsubscribe: boolean) => {
    triggered: boolean;
    severity: 'low' | 'medium' | 'high';
    matches?: string[];
    fixSuggestion: string;
  };
}

const SPAM_TRIGGER_WORDS = {
  urgency: [
    { word: 'act now', pattern: /\bact\s+now\b/i },
    { word: 'urgent', pattern: /\burgent\b/i },
    { word: 'limited time', pattern: /\blimited\s+time\b/i },
    { word: 'immediate', pattern: /\bimmediate\b/i },
    { word: 'once in a lifetime', pattern: /\bonce\s+in\s+a\s+lifetime\b/i },
    { word: 'expire', pattern: /\bexpires?\b/i },
    { word: 'hurry', pattern: /\bhurry\b/i },
    { word: 'instant access', pattern: /\binstant\s+access\b/i },
    { word: 'do it today', pattern: /\bdo\s+it\s+today\b/i },
  ],
  financial: [
    { word: 'free', pattern: /\bfree\b/i },
    { word: 'make money', pattern: /\bmake\s+money\b/i },
    { word: 'cash', pattern: /\bcash\b/i },
    { word: 'earn', pattern: /\bearn(ing)?\b/i },
    { word: 'income', pattern: /\bincome\b/i },
    { word: 'credit card', pattern: /\bcredit\s+card\b/i },
    { word: 'cheap', pattern: /\bcheap\b/i },
    { word: 'no cost', pattern: /\bno\s+cost\b/i },
    { word: 'pure profit', pattern: /\bpure\s+profit\b/i },
    { word: 'investment', pattern: /\binvestments?\b/i },
    { word: 'save big', pattern: /\bsave\s+big\b/i },
    { word: 'millions', pattern: /\bmillions?\b/i },
    { word: 'billions', pattern: /\bbillions?\b/i },
    { word: 'lowest price', pattern: /\blowest\s+price\b/i },
    { word: 'refinance', pattern: /\brefinance\b/i },
  ],
  hype: [
    { word: '100% satisfied', pattern: /\b100%\s+satisfied\b/i },
    { word: 'guarantee', pattern: /\bguarantees?\b/i },
    { word: 'miracle', pattern: /\bmiracles?\b/i },
    { word: 'risk free', pattern: /\brisk\s+free\b/i },
    { word: 'amazing', pattern: /\bamazing\b/i },
    { word: 'unbelievable', pattern: /\bunbelievable\b/i },
    { word: 'promise', pattern: /\bpromise\b/i },
    { word: 'winner', pattern: /\bwinners?\b/i },
    { word: 'selected', pattern: /\bselected\b/i },
    { word: 'congratulations', pattern: /\bcongratulations\b/i },
    { word: 'dear friend', pattern: /\bdear\s+friend\b/i },
    { word: 'no obligation', pattern: /\bno\s+obligation\b/i },
  ]
};

const SPAM_RULES: SpamRule[] = [
  {
    id: 'urgency_words',
    category: 'urgency',
    name: 'High-Urgency Pressure Words',
    description: 'Avoid excessive pressure tactics that trigger email client spam filters.',
    test: (subjects, body, _) => {
      const combinedText = `${subjects.join(' ')} ${body}`;
      const triggered: string[] = [];
      SPAM_TRIGGER_WORDS.urgency.forEach(item => {
        if (item.pattern.test(combinedText)) {
          triggered.push(item.word);
        }
      });
      return {
        triggered: triggered.length > 0,
        severity: triggered.length > 2 ? 'high' : 'medium',
        matches: triggered,
        fixSuggestion: `Remove aggressive scarcity words like: ${triggered.map(t => `'${t}'`).join(', ')}.`
      };
    }
  },
  {
    id: 'financial_words',
    category: 'financial',
    name: 'Aggressive Financial/Freebie Phrases',
    description: 'Filters are highly sensitive to words associated with cash, loans, or get-rich schemes.',
    test: (subjects, body, _) => {
      const combinedText = `${subjects.join(' ')} ${body}`;
      const triggered: string[] = [];
      SPAM_TRIGGER_WORDS.financial.forEach(item => {
        if (item.pattern.test(combinedText)) {
          triggered.push(item.word);
        }
      });
      return {
        triggered: triggered.length > 0,
        severity: triggered.length > 2 ? 'high' : 'medium',
        matches: triggered,
        fixSuggestion: `Tone down commercial promotions. Replace words like: ${triggered.map(t => `'${t}'`).join(', ')} with professional alternatives.`
      };
    }
  },
  {
    id: 'hype_words',
    category: 'hype',
    name: 'Over-promising or Hype Language',
    description: 'Words that sound like unrealistic guarantees, lottery winnings, or fake friendly greetings.',
    test: (subjects, body, _) => {
      const combinedText = `${subjects.join(' ')} ${body}`;
      const triggered: string[] = [];
      SPAM_TRIGGER_WORDS.hype.forEach(item => {
        if (item.pattern.test(combinedText)) {
          triggered.push(item.word);
        }
      });
      return {
        triggered: triggered.length > 0,
        severity: triggered.length > 1 ? 'medium' : 'low',
        matches: triggered,
        fixSuggestion: `Focus on informative, helpful tone. Swap out hype words like: ${triggered.map(t => `'${t}'`).join(', ')}.`
      };
    }
  },
  {
    id: 'all_caps_subject',
    category: 'formatting',
    name: 'Subject Line in ALL CAPS',
    description: 'ALL CAPS subjects look shouting, unprofessional, and trigger high spam ratings.',
    test: (subjects) => {
      const allCapsSubjects = subjects.filter(s => s.trim().length > 3 && s === s.toUpperCase() && /[A-Z]/.test(s));
      return {
        triggered: allCapsSubjects.length > 0,
        severity: 'high',
        fixSuggestion: 'Change subject lines to standard title case or sentence case instead of ALL CAPS.'
      };
    }
  },
  {
    id: 'exclamation_subject',
    category: 'formatting',
    name: 'Excessive Exclamations',
    description: 'Using multiple exclamation marks in the subject line or body screams spam to recipient servers.',
    test: (subjects, body) => {
      const subjectViolates = subjects.some(s => (s.match(/!/g) || []).length > 1);
      const bodyViolates = (body.match(/!!!/g) || []).length > 0 || (body.match(/!/g) || []).length > 6;
      
      return {
        triggered: subjectViolates || bodyViolates,
        severity: subjectViolates ? 'high' : 'medium',
        fixSuggestion: subjectViolates 
          ? 'Reduce or remove exclamation points in your subject line.' 
          : 'Limit consecutive exclamation marks (!!!) in the email body.'
      };
    },
  },
  {
    id: 'missing_unsubscribe',
    category: 'compliance',
    name: 'Missing Unsubscribe Option',
    description: 'CAN-SPAM and GDPR guidelines require standard unsubscribe links in all marketing/outreach campaigns.',
    test: (_, __, hasUnsubscribe) => {
      return {
        triggered: !hasUnsubscribe,
        severity: 'high',
        fixSuggestion: 'Check the "Append Unsubscribe Link" option below to satisfy major legal spam compliance frameworks.'
      };
    }
  },
  {
    id: 'missing_body_or_subject',
    category: 'compliance',
    name: 'Empty Content Validation',
    description: 'Sending emails with empty subjects or bodies will cause immediate SMTP blocks.',
    test: (subjects, body) => {
      const emptySubject = subjects.some(s => !s.trim());
      const emptyBody = !body.trim();
      return {
        triggered: emptySubject || emptyBody,
        severity: 'high',
        fixSuggestion: 'Make sure all subject line variations and the body content are filled out fully.'
      };
    }
  },
  {
    id: 'body_shortness',
    category: 'formatting',
    name: 'Extremely Short Body Content',
    description: 'Emails with less than 20 words look suspicious and may represent phishing patterns.',
    test: (_, body) => {
      const words = body.trim().split(/\s+/).filter(Boolean).length;
      const triggered = body.trim().length > 0 && words < 15;
      return {
        triggered,
        severity: 'low',
        fixSuggestion: 'Extend your email body to at least 15-20 words to offer valuable recipient context.'
      };
    }
  }
];

export const SpamScoreEstimator: React.FC<SpamScoreEstimatorProps> = ({
  subjects,
  body,
  hasUnsubscribe,
  missingPlaceholders = [],
}) => {
  const evaluations = useMemo(() => {
    const base = SPAM_RULES.map(({ test: runRule, ...meta }) => {
      const result = runRule(subjects, body, hasUnsubscribe);
      return {
        ...meta,
        ...result
      };
    }).filter(e => e.triggered);

    if (missingPlaceholders.length > 0) {
      base.unshift({
        id: 'unresolved_placeholders',
        category: 'compliance',
        name: 'Unresolved Personalization Tokens',
        description: 'Some contacts are missing fields required by placeholders in your draft.',
        triggered: true,
        severity: 'high',
        matches: missingPlaceholders.map(k => `{{${k}}}`),
        fixSuggestion: 'Add fallback syntax like {{name | "there"}} or define Global Variables above before sending.'
      });
    }

    return base;
  }, [subjects, body, hasUnsubscribe, missingPlaceholders]);

  // Never show 100% when blocking errors exist (empty subject/body OR unresolved missing placeholders)
  const hasEmptyContentBlocker = subjects.some(s => !s.trim()) || !body.trim();
  const hasBlockingValidation = hasEmptyContentBlocker || missingPlaceholders.length > 0;
  const isCompletelyEmpty = subjects.every(s => !s.trim()) && !body.trim();

  const deliverabilityScore = useMemo<number | null>(() => {
    if (hasBlockingValidation) return null;

    let score = 100;
    evaluations.forEach(evalu => {
      if (evalu.severity === 'high') {
        score -= 25;
      } else if (evalu.severity === 'medium') {
        score -= 10;
      } else {
        score -= 5;
      }
    });

    return Math.max(0, score);
  }, [evaluations, hasBlockingValidation]);

  const scoreRating = useMemo(() => {
    if (isCompletelyEmpty) {
      return { label: 'Awaiting Content', color: 'text-slate-500 dark:text-slate-400' };
    }
    if (deliverabilityScore === null) {
      return { label: 'Incomplete (Blocked)', color: 'text-red-700 dark:text-red-400' };
    }
    if (!hasUnsubscribe) {
      return { label: 'Needs Compliance Footer', color: 'text-amber-700 dark:text-amber-400' };
    }
    if (deliverabilityScore >= 90) {
      return { label: 'Low Copy Risk', color: 'text-emerald-700 dark:text-emerald-400' };
    }
    if (deliverabilityScore >= 70) {
      return { label: 'Moderate Copy Risk', color: 'text-amber-700 dark:text-amber-400' };
    }
    return { label: 'High Copy Risk (Action Required)', color: 'text-red-700 dark:text-red-400' };
  }, [deliverabilityScore, isCompletelyEmpty, hasUnsubscribe]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-4">
      <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-3 gap-3">
        <div className="flex items-center gap-2.5">
          {deliverabilityScore !== null && deliverabilityScore >= 70 && hasUnsubscribe ? (
            <ShieldCheck className={`w-5 h-5 shrink-0 ${deliverabilityScore >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}`} />
          ) : (
            <ShieldAlert className={`w-5 h-5 shrink-0 ${isCompletelyEmpty ? 'text-slate-400' : 'text-red-600 dark:text-red-400'}`} />
          )}
          <div>
            <h4 className="font-bold text-gray-900 dark:text-white text-sm">
              Pre-Flight Copy &amp; Compliance Check{' '}
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                · Heuristic Only
              </span>
            </h4>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">
              Deterministic check for spam phrasing, empty drafts, missing tokens, and opt-out footer. Does not measure inbox placement.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right">
            <span className="text-[10px] text-gray-400 dark:text-slate-500 block font-semibold uppercase tracking-wider">Copy Readiness</span>
            <span className={`text-xs font-extrabold ${scoreRating.color}`}>{scoreRating.label}</span>
          </div>
          <div
            data-testid="inbox-health-score"
            className={`w-12 h-12 rounded-lg border-2 flex items-center justify-center font-black text-sm font-mono tabular-nums ${
              deliverabilityScore === null
                ? isCompletelyEmpty
                  ? 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800'
                  : 'border-red-500 text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40'
                : deliverabilityScore >= 90 && hasUnsubscribe
                  ? 'border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                  : deliverabilityScore >= 70
                    ? 'border-amber-400 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40'
                    : 'border-red-500 text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40'
            }`}
          >
            {deliverabilityScore === null ? '—' : `${deliverabilityScore}%`}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        {evaluations.length === 0 ? (
          <div className="flex items-center gap-3 py-2 px-3 bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 rounded-lg text-xs text-emerald-800 dark:text-emerald-300">
            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="font-medium">
              {!body.trim()
                ? 'Enter body and subject line content above to run copy and compliance checks.'
                : 'No spam phrasing, missing tokens, or compliance blockers detected in draft copy.'}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="text-[10px] uppercase font-bold text-gray-400 dark:text-slate-500 tracking-wider flex items-center justify-between">
              <span className="font-mono tabular-nums">Detected Issues ({evaluations.length})</span>
              <span>Severity</span>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
              {evaluations.map(issue => (
                <div 
                  key={issue.id}
                  className={`p-3 rounded-lg border flex flex-col gap-1.5 transition-colors ${
                    issue.severity === 'high' 
                      ? 'bg-red-50/40 dark:bg-red-950/20 border-red-200 dark:border-red-900/60 text-red-950 dark:text-red-200' 
                      : issue.severity === 'medium'
                        ? 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60 text-amber-950 dark:text-amber-200'
                        : 'bg-blue-50/30 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/60 text-blue-950 dark:text-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      {issue.severity === 'high' ? (
                        <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      ) : (
                        <AlertTriangle className={`w-3.5 h-3.5 ${issue.severity === 'medium' ? 'text-amber-500' : 'text-blue-500'} shrink-0`} />
                      )}
                      <span>{issue.name}</span>
                    </div>
                    <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                      issue.severity === 'high'
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                        : issue.severity === 'medium'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    }`}>
                      {issue.severity}
                    </span>
                  </div>

                  <p className="text-[11px] text-gray-600 dark:text-slate-300 leading-normal pl-5">{issue.description}</p>

                  {issue.matches && issue.matches.length > 0 && (
                    <div className="flex flex-wrap gap-1 pl-5">
                      {issue.matches.map(m => (
                        <span key={m} className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 text-[10px] px-1.5 py-0.5 rounded font-mono">
                          {m}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-start gap-1 pl-5 text-[11px] font-medium text-indigo-950 dark:text-indigo-200">
                    <ArrowRight className="w-3 h-3 text-indigo-500 shrink-0 mt-0.5" />
                    <span><strong className="font-semibold">Fix:</strong> {issue.fixSuggestion}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="text-[11px] text-gray-500 dark:text-slate-400 flex items-center gap-1.5 mt-1 border-t border-gray-100 dark:border-slate-800 pt-2">
        <Info className="w-3.5 h-3.5 text-gray-400 shrink-0" />
        <span>Inbox placement depends on SPF/DKIM/DMARC alignment and sender domain reputation, not copy score alone.</span>
      </div>
    </div>
  );
};
