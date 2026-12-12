import React, { useEffect, useState } from 'react';
import { X, Search, Trash2, Bookmark, FileText, ArrowRight, Layers, Eye } from 'lucide-react';
import { EmailTemplate } from '../types';

interface TemplateGalleryModalProps {
  templates: EmailTemplate[];
  onLoadTemplate: (template: EmailTemplate) => void;
  onDeleteTemplate: (id: string) => void;
  onClose: () => void;
}

const TemplateThumbnail: React.FC<{ template: EmailTemplate }> = ({ template }) => {
  const bodyText = template.body || '';
  const firstSubject = template.subjects?.[0] || template.subject || 'No Subject';

  const variables = Array.from(new Set<string>(bodyText.match(/\{\{([^}]+)\}\}/g) || []))
    .map((v) => v.replace(/\{\{|\}\}/g, ''));

  const lines = bodyText.split('\n').map((l) => l.trim()).filter(Boolean);

  return (
    <div className="w-full h-44 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden relative flex flex-col p-3 select-none">
      {/* Mini Header */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2 mb-2">
        <div className="flex gap-1">
          <span className="w-2 h-2 rounded-full bg-red-400" />
          <span className="w-2 h-2 rounded-full bg-amber-400" />
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
        </div>
        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium truncate max-w-[140px]">
          {template.name}
        </span>
      </div>

      {/* Mini Email Meta */}
      <div className="flex flex-col gap-1 border-b border-slate-200/70 dark:border-slate-700 pb-2 mb-2 text-[10px]">
        <div className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-200 w-12 shrink-0">
            Subject:
          </span>
          <span className="text-slate-800 dark:text-slate-100 truncate font-medium">
            {firstSubject}
          </span>
        </div>
        {template.isAbTesting && template.subjects && template.subjects.length > 1 && (
          <div className="flex items-center gap-1 text-[9px] text-indigo-700 dark:text-indigo-300 font-semibold bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 w-max">
            <Layers className="w-2.5 h-2.5" /> A/B Testing ({template.subjects.length} subjects)
          </div>
        )}
      </div>

      {/* Micro Rendered Email Body */}
      <div className="flex-1 overflow-hidden relative text-[10px] text-slate-600 dark:text-slate-300 leading-relaxed font-sans">
        <div className="space-y-1.5">
          {lines.slice(0, 5).map((line, idx) => {
            if (line.startsWith('#')) {
              return (
                <div
                  key={idx}
                  className="font-bold text-slate-800 dark:text-slate-100 text-[11px] truncate"
                >
                  {line.replace(/^#+\s*/, '')}
                </div>
              );
            }
            if (line.includes('[') && line.includes('](')) {
              const linkMatch = line.match(/\[([^\]]+)\]/);
              const label = linkMatch ? linkMatch[1] : 'Click here';
              return (
                <div key={idx} className="my-1">
                  <span className="inline-block bg-indigo-600 text-white text-[9px] font-semibold px-2 py-0.5 rounded">
                    {label}
                  </span>
                </div>
              );
            }
            if (line.startsWith('-') || line.startsWith('*')) {
              return (
                <div key={idx} className="flex items-start gap-1 pl-1 text-slate-500 dark:text-slate-400">
                  <span className="text-indigo-500 font-bold">•</span>
                  <span className="truncate">{line.substring(1).trim()}</span>
                </div>
              );
            }
            return (
              <p key={idx} className="truncate text-slate-600 dark:text-slate-300">
                {line}
              </p>
            );
          })}
        </div>

        {variables.length > 0 && (
          <div className="absolute bottom-1.5 left-0 flex flex-wrap gap-1 max-w-full">
            {variables.slice(0, 2).map((v) => (
              <span
                key={v}
                className="bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[8px] font-mono font-semibold px-1 py-0.5 rounded border border-indigo-200 dark:border-indigo-800"
              >
                {`{{${v}}}`}
              </span>
            ))}
            {variables.length > 2 && (
              <span className="text-[8px] text-slate-500 dark:text-slate-400 font-medium self-center">
                +{variables.length - 2} more
              </span>
            )}
          </div>
        )}

        <div className="absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-slate-50 dark:from-slate-800 to-transparent pointer-events-none" />
      </div>
    </div>
  );
};

export const TemplateGalleryModal: React.FC<TemplateGalleryModalProps> = ({
  templates,
  onLoadTemplate,
  onDeleteTemplate,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'standard' | 'ab'>('all');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const filteredTemplates = templates.filter((t) => {
    const matchesSearch =
      t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.body.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.subject && t.subject.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (t.subjects && t.subjects.some((s) => s.toLowerCase().includes(searchQuery.toLowerCase())));

    if (filterType === 'ab') return matchesSearch && t.isAbTesting;
    if (filterType === 'standard') return matchesSearch && !t.isAbTesting;
    return matchesSearch;
  });

  return (
    <div
      className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-800 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-slate-800">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Bookmark className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Email Templates Gallery
            </h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
              Select a saved email layout to load its subject lines, body content, and A/B configuration.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gallery"
            className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Filter Controls */}
        <div className="px-6 py-3.5 bg-gray-50 dark:bg-slate-800/50 border-b border-gray-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3 items-center">
          <div className="relative w-full sm:flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Search templates by name, subject, body text..."
              className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="flex bg-gray-200/70 dark:bg-slate-900 p-1 rounded-lg gap-1 shrink-0 border border-gray-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                filterType === 'all'
                  ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              All ({templates.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType('standard')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                filterType === 'standard'
                  ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              Standard
            </button>
            <button
              type="button"
              onClick={() => setFilterType('ab')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                filterType === 'ab'
                  ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              A/B Testing
            </button>
          </div>
        </div>

        {/* Grid Container */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50/40 dark:bg-slate-950/30">
          {filteredTemplates.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="bg-slate-100 dark:bg-slate-800 p-4 rounded-xl text-slate-400 mb-4 border border-slate-200 dark:border-slate-700">
                <FileText className="w-7 h-7" />
              </div>
              <h4 className="font-semibold text-gray-800 dark:text-white">No email templates found</h4>
              <p className="text-sm text-gray-500 dark:text-slate-400 max-w-sm mt-1">
                {searchQuery || filterType !== 'all'
                  ? 'Try adjusting your search query or filter category.'
                  : 'Save a draft from Ivoragraphica Studio to build your reusable template library.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredTemplates.map((t) => {
                const words = (t.body || '').split(/\s+/).filter(Boolean).length;
                const readTime = Math.max(1, Math.ceil(words / 200));

                return (
                  <div
                    key={t.id}
                    className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 rounded-xl overflow-hidden transition-all flex flex-col group"
                  >
                    <div className="p-3 bg-slate-50 dark:bg-slate-950/40 border-b border-gray-200 dark:border-slate-800 relative">
                      <TemplateThumbnail template={t} />
                      <div className="absolute inset-0 bg-slate-950/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <button
                          type="button"
                          onClick={() => onLoadTemplate(t)}
                          className="px-4 py-2 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 font-semibold text-xs rounded-lg shadow-md border border-indigo-200 dark:border-indigo-800 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Use Template
                        </button>
                      </div>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4
                            className="font-bold text-gray-900 dark:text-white text-sm truncate"
                            title={t.name}
                          >
                            {t.name}
                          </h4>
                          <span className="text-[11px] text-gray-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
                            {words}w
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                          {readTime} min read · Saved template
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-gray-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => onDeleteTemplate(t.id)}
                          aria-label={`Delete template ${t.name}`}
                          className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadTemplate(t)}
                          className="flex-1 py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer"
                        >
                          Load Template <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-gray-200 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/50 flex items-center justify-between text-xs text-gray-500 dark:text-slate-400">
          <div className="font-mono tabular-nums">
            Showing <strong className="text-gray-700 dark:text-slate-200">{filteredTemplates.length}</strong> of{' '}
            <strong className="text-gray-700 dark:text-slate-200">{templates.length}</strong> templates
          </div>
          <div>Saved locally in browser storage</div>
        </div>
      </div>
    </div>
  );
};
