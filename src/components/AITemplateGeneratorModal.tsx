import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  X,
  Target,
  Users,
  Briefcase,
  Lightbulb,
  Check,
  Copy,
  ArrowRight,
  Loader2,
  RefreshCw,
  Wand2,
  MessageSquare,
  Zap,
} from 'lucide-react';
import { getAuthBearerToken } from '../lib/gmailAuth';
import { parseApiJsonOrThrow } from '../lib/apiResponse';

export interface GeneratedTemplateResult {
  subject: string;
  subjectVariations: string[];
  previewText: string;
  body: string;
  copywritingTips: string[];
}

interface AITemplateGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyTemplate: (subject: string, body: string, subjectVariations?: string[]) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const PRESET_GOALS = [
  'Schedule a 15-min demo / discovery call',
  'Announce new feature or product update',
  'Offer a free account audit or strategy review',
  'Re-engage cold / inactive leads',
  'Pitch B2B partnership or collaboration',
];

const PRESET_AUDIENCES = [
  'Heads of Growth & Marketing (B2B SaaS)',
  'E-commerce Founders & Brand Managers',
  'HR Directors & Talent Acquisition Leads',
  'Digital Marketing Agency Owners',
  'VP of Sales at Mid-Market Enterprises',
];

const TONE_OPTIONS = [
  'Professional & Direct',
  'Casual & Friendly',
  'Persuasive & Value-First',
  'Urgent & High-Energy',
  'Punchy & Minimal',
];

export const AITemplateGeneratorModal: React.FC<AITemplateGeneratorModalProps> = ({
  isOpen,
  onClose,
  onApplyTemplate,
  addToast,
}) => {
  const [businessGoal, setBusinessGoal] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [tone, setTone] = useState('Professional & Direct');
  const [industry, setIndustry] = useState('');
  const [keyBenefits, setKeyBenefits] = useState('');
  const [callToAction, setCallToAction] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [result, setResult] = useState<GeneratedTemplateResult | null>(null);
  const [selectedSubjectIndex, setSelectedSubjectIndex] = useState<number>(0);
  const [copiedField, setCopiedField] = useState<'subject' | 'body' | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isGenerating, onClose]);

  if (!isOpen) return null;

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!businessGoal.trim()) {
      addToast('Please enter or select a business goal.', 'warning');
      return;
    }
    if (!targetAudience.trim()) {
      addToast('Please enter or select a target audience segment.', 'warning');
      return;
    }

    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to use AI template generation.', 'warning');
      return;
    }

    setIsGenerating(true);
    try {
      const response = await fetch('/api/generate-template', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          businessGoal,
          targetAudience,
          tone,
          industry,
          keyBenefits,
          callToAction,
        }),
      });

      const data = await parseApiJsonOrThrow<GeneratedTemplateResult>(
        response,
        'Failed to generate email template.'
      );
      setResult(data);
      setSelectedSubjectIndex(0);
      addToast('Drafted full email template using Gemini AI!', 'success');
    } catch (err: any) {
      addToast(err.message || 'Error generating email template.', 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApply = () => {
    if (!result) return;
    const allSubjects = [result.subject, ...(result.subjectVariations || [])];
    const chosenSubject = allSubjects[selectedSubjectIndex] || result.subject;
    onApplyTemplate(chosenSubject, result.body, allSubjects);
    addToast('Applied AI template to campaign editor!', 'success');
    onClose();
  };

  const copyToClipboard = (text: string, field: 'subject' | 'body') => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    addToast(`Copied ${field} to clipboard!`, 'info');
    setTimeout(() => setCopiedField(null), 2000);
  };

  const currentSubjects = result ? [result.subject, ...(result.subjectVariations || [])] : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isGenerating) onClose();
      }}
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-900 dark:bg-slate-950 border-b border-slate-800 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-600/20 rounded-xl border border-indigo-400/30">
              <Sparkles className="w-5 h-5 text-indigo-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold">AI Email Template Generator</h3>
                <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 rounded-md text-[10px] font-semibold tracking-wider uppercase">
                  Gemini Draft
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Draft tailored cold email body &amp; subject variations for any target audience segment
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content - Two Column Layout */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 bg-gray-50 dark:bg-slate-950/40">
          {/* Left Panel: Inputs & Configuration */}
          <div className="lg:col-span-5 space-y-4 bg-white dark:bg-slate-900 p-5 rounded-xl border border-gray-200 dark:border-slate-800 flex flex-col">
            <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2 border-b border-gray-100 dark:border-slate-800 pb-2.5">
              <Wand2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Campaign Intent &amp; Audience
            </h4>

            {/* Business Goal */}
            <div>
              <label className="block text-xs font-semibold text-gray-800 dark:text-slate-200 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Primary Business Goal <span className="text-red-500">*</span>
                </span>
              </label>
              <textarea
                rows={2}
                value={businessGoal}
                onChange={(e) => setBusinessGoal(e.target.value)}
                placeholder="e.g. Schedule a 15-min demo call for our AI analytics platform"
                className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white border border-gray-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {PRESET_GOALS.slice(0, 3).map((goal, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setBusinessGoal(goal)}
                    className="text-[11px] bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-md transition-colors cursor-pointer border border-indigo-200 dark:border-indigo-800"
                  >
                    + {goal}
                  </button>
                ))}
              </div>
            </div>

            {/* Target Audience */}
            <div>
              <label className="block text-xs font-semibold text-gray-800 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Target Audience Segment <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="e.g. Heads of Growth at Series A B2B SaaS startups"
                className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white border border-gray-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {PRESET_AUDIENCES.slice(0, 3).map((aud, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setTargetAudience(aud)}
                    className="text-[11px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-md transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
                  >
                    + {aud}
                  </button>
                ))}
              </div>
            </div>

            {/* Tone Selection */}
            <div>
              <label className="block text-xs font-semibold text-gray-800 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Tone of Voice
              </label>
              <div className="flex flex-wrap gap-1.5">
                {TONE_OPTIONS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTone(t)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all cursor-pointer ${
                      tone === t
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-slate-300 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Industry */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-gray-500 dark:text-slate-400" /> Industry / Niche <span className="text-gray-400 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="e.g. E-commerce / FinTech / Healthcare"
                className="w-full px-3 py-1.5 text-xs bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white border border-gray-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors"
              />
            </div>

            {/* Key Benefits */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-gray-500 dark:text-slate-400" /> Key Benefits / Offer <span className="text-gray-400 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={keyBenefits}
                onChange={(e) => setKeyBenefits(e.target.value)}
                placeholder="e.g. 35% higher response rate, zero manual setup"
                className="w-full px-3 py-1.5 text-xs bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white border border-gray-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors"
              />
            </div>

            {/* Generate Button */}
            <div className="pt-2 mt-auto">
              <button
                type="button"
                onClick={() => handleGenerate()}
                disabled={isGenerating || !businessGoal.trim() || !targetAudience.trim()}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Gemini is Drafting Email...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Generate Email Template</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Panel: Output Preview & Actions */}
          <div className="lg:col-span-7 flex flex-col bg-white dark:bg-slate-900 p-5 rounded-xl border border-gray-200 dark:border-slate-800 min-h-[420px]">
            {result ? (
              <div className="space-y-4 flex-1 flex flex-col">
                {/* Header info */}
                <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-emerald-500" />
                    <h4 className="text-sm font-bold text-gray-900 dark:text-white">Generated Email Draft</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGenerate()}
                    disabled={isGenerating}
                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                    Regenerate
                  </button>
                </div>

                {/* Subject Line Selection */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-gray-800 dark:text-slate-200 uppercase tracking-wider">
                      Subject Line Variations
                    </label>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(currentSubjects[selectedSubjectIndex] || result.subject, 'subject')}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer font-medium"
                    >
                      {copiedField === 'subject' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedField === 'subject' ? 'Copied' : 'Copy Subject'}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {currentSubjects.map((subj, idx) => (
                      <div
                        key={idx}
                        onClick={() => setSelectedSubjectIndex(idx)}
                        className={`p-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-all flex items-center justify-between ${
                          selectedSubjectIndex === idx
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-950 dark:text-indigo-100 font-semibold'
                            : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate pr-2">
                          <span className={`w-5 h-5 rounded flex items-center justify-center text-[10px] font-bold font-mono ${
                            selectedSubjectIndex === idx
                              ? 'bg-indigo-600 text-white'
                              : 'bg-gray-200 dark:bg-slate-700 text-gray-600 dark:text-slate-300'
                          }`}>
                            {idx === 0 ? 'A' : String.fromCharCode(65 + idx)}
                          </span>
                          <span className="truncate">{subj}</span>
                        </div>
                        {selectedSubjectIndex === idx && (
                          <span className="text-[10px] bg-indigo-600 text-white px-2 py-0.5 rounded font-semibold uppercase shrink-0">
                            Selected
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Preheader Preview */}
                {result.previewText && (
                  <div className="bg-gray-50 dark:bg-slate-800 p-2.5 rounded-lg border border-gray-200 dark:border-slate-700 text-xs">
                    <span className="font-bold text-gray-500 dark:text-slate-400 uppercase tracking-wider text-[10px] mr-2">Preview Text:</span>
                    <span className="text-gray-700 dark:text-slate-200 italic">{result.previewText}</span>
                  </div>
                )}

                {/* Email Body */}
                <div className="flex-1 flex flex-col min-h-[160px]">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-gray-800 dark:text-slate-200 uppercase tracking-wider">
                      Email Body Content
                    </label>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(result.body, 'body')}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer font-medium"
                    >
                      {copiedField === 'body' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedField === 'body' ? 'Copied' : 'Copy Body'}</span>
                    </button>
                  </div>

                  <div className="p-3.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono text-gray-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed flex-1 overflow-y-auto max-h-[220px]">
                    {result.body}
                  </div>
                </div>

                {/* Strategic Copywriting Tips */}
                {result.copywritingTips && result.copywritingTips.length > 0 && (
                  <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 rounded-lg p-3 text-xs">
                    <div className="font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5 mb-1">
                      <Lightbulb className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      Targeting Insight:
                    </div>
                    <ul className="list-disc list-inside space-y-0.5 text-indigo-950/80 dark:text-indigo-200/80 text-[11px]">
                      {result.copywritingTips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Action Footer */}
                <div className="pt-3 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between gap-3 mt-auto">
                  <span className="text-[11px] text-gray-500 dark:text-slate-400">
                    Includes dynamic variables like <code className="bg-gray-100 dark:bg-slate-800 px-1 py-0.5 rounded font-bold text-indigo-600 dark:text-indigo-400">{"{{name}}"}</code>
                  </span>
                  <button
                    type="button"
                    onClick={handleApply}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs transition-colors cursor-pointer flex items-center gap-2"
                  >
                    <span>Use This Template in Campaign</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-gray-400 dark:text-slate-400">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-indigo-500 dark:text-indigo-400 mb-3 border border-indigo-100 dark:border-indigo-900">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1">AI Copywriting Assistant Ready</h4>
                <p className="text-xs text-gray-500 dark:text-slate-400 max-w-md leading-relaxed mb-4">
                  Define your primary business goal and target audience segment on the left, then click <strong>Generate Email Template</strong>.
                </p>
                <div className="grid grid-cols-2 gap-2 text-left text-[11px] max-w-sm w-full bg-gray-50 dark:bg-slate-800 p-3 rounded-xl border border-gray-200 dark:border-slate-700">
                  <div className="flex items-center gap-1.5 text-gray-700 dark:text-slate-200 font-medium">
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> Dynamic variables
                  </div>
                  <div className="flex items-center gap-1.5 text-gray-700 dark:text-slate-200 font-medium">
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> Multiple subject lines
                  </div>
                  <div className="flex items-center gap-1.5 text-gray-700 dark:text-slate-200 font-medium">
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> Spam-aware copy
                  </div>
                  <div className="flex items-center gap-1.5 text-gray-700 dark:text-slate-200 font-medium">
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> Audience insights
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
