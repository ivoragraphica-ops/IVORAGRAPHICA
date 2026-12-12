import React, { useEffect, useState } from 'react';
import { Globe, Sparkles, Wand2, X, Loader2, Copy, Check, ArrowRight, Building, FileText, CheckCircle2 } from 'lucide-react';
import { getAuthBearerToken } from '../lib/gmailAuth';
import { parseApiJsonOrThrow } from '../lib/apiResponse';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onApplyBody: (generatedBody: string, generatedSubject?: string) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const AIWebsiteBodyWriterModal: React.FC<Props> = ({ isOpen, onClose, onApplyBody, addToast }) => {
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [prospectName, setProspectName] = useState('');
  const [offerValueProp, setOfferValueProp] = useState('Our AI tool helps engineering teams automate security audits and save 15+ hours/week');
  const [tone, setTone] = useState('Personalized & Value-First');
  const [isGenerating, setIsGenerating] = useState(false);

  const [generatedSubject, setGeneratedSubject] = useState('');
  const [generatedBody, setGeneratedBody] = useState('');
  const [websiteInsights, setWebsiteInsights] = useState<{ companyName: string; summary: string; hookAngle: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isGenerating, onClose]);

  if (!isOpen) return null;

  const handleGenerateFromWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!websiteUrl.trim()) {
      addToast('Please enter a prospect domain or company URL.', 'warning');
      return;
    }

    const token = await getAuthBearerToken();
    if (!token) {
      addToast('Sign in with Google first to use the Domain-Informed AI Writer.', 'warning');
      return;
    }

    setIsGenerating(true);
    setWebsiteInsights(null);

    try {
      const response = await fetch('/api/ai-writer/from-website', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          websiteUrl: websiteUrl.trim(),
          prospectName: prospectName.trim(),
          offerValueProp: offerValueProp.trim(),
          tone,
        }),
      });

      const data = await parseApiJsonOrThrow(response, 'Failed to generate domain-informed copy.');

      setGeneratedSubject(data.subject);
      setGeneratedBody(data.body);
      setWebsiteInsights(data.insights || null);
      addToast('Generated domain-informed outreach draft via Gemini AI!', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Unable to generate domain copy with Gemini AI.', 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApply = () => {
    onApplyBody(generatedBody, generatedSubject);
    addToast('Applied domain-informed copy to your email editor!', 'success');
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-slate-900 dark:to-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-xs">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                Domain-Informed AI Email Writer
                <span className="text-[10px] uppercase font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800">
                  Gemini Domain Draft
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Enter a prospect's domain name and your offer to draft tailored outreach with Gemini (note: live webpages are not crawled or fetched).
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 overflow-y-auto flex flex-col gap-5">
          <form onSubmit={handleGenerateFromWebsite} className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-600" /> Prospect Domain / URL
                </label>
                <input
                  type="text"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="e.g. stripe.com or linear.app"
                  className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Prospect Name (Optional)
                </label>
                <input
                  type="text"
                  value={prospectName}
                  onChange={(e) => setProspectName(e.target.value)}
                  placeholder="e.g. Alex"
                  className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Your Product Offer / Main Value Proposition
              </label>
              <textarea
                rows={2}
                value={offerValueProp}
                onChange={(e) => setOfferValueProp(e.target.value)}
                placeholder="What service or product are you offering?"
                className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <button
              type="submit"
              disabled={isGenerating || !websiteUrl.trim()}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Generating Domain-Informed Draft...
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4" /> Generate Domain-Informed Email
                </>
              )}
            </button>
          </form>

          {/* Generated Result Output */}
          {generatedBody && (
            <div className="border border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-xl p-5 flex flex-col gap-4 animate-in fade-in duration-200">
              {websiteInsights && (
                <div className="bg-white dark:bg-slate-800 border border-indigo-100 dark:border-slate-700 p-3 rounded-lg text-xs flex flex-col gap-1">
                  <div className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Brand Positioning Note (Domain-Inferred): {websiteInsights.companyName}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">{websiteInsights.summary}</div>
                </div>
              )}

              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Generated Subject Line
                </span>
                <div className="p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-900 dark:text-white">
                  {generatedSubject}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Generated Email Body (Domain-Informed)
                </span>
                <div className="p-3.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {generatedBody}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleApply}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" /> Apply To Campaign Body
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
