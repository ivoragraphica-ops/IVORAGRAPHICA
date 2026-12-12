import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Edit,
  FileSpreadsheet,
  Lock,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { Contact, SuppressedContact, SuppressionAuditEntry } from '../types';
import { BounceProtectionDashboard } from '../components/BounceProtectionDashboard';
import { VerifyContactPopover } from '../components/VerifyContactPopover';
import { CrossCampaignSuppressionMemory } from '../components/CrossCampaignSuppressionMemory';
import { CompanyEnrichmentModule } from '../components/CompanyEnrichmentModule';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/StateViews';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

export type ContactsSubTab = 'list' | 'import' | 'research' | 'suppression';

interface IntegrityReport {
  validCount: number;
  invalidCount: number;
  checkedAt: number;
  results: {
    _id?: string;
    email: string;
    syntaxValid: boolean;
    domainValid: boolean;
    isDisposable?: boolean;
    isRole?: boolean;
    typoSuggestion?: string;
    spamRisk?: 'high' | 'medium' | 'low';
    reason?: string;
  }[];
}

interface ContactsPageProps {
  subTab: ContactsSubTab;
  onChangeSubTab: (tab: ContactsSubTab) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onParseCsvFile: (file: File) => void;
  onDownloadTemplate: () => void;
  onExportContacts: () => void;
  contacts: Contact[];
  filteredContacts: Contact[];
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  allAvailableTags: string[];
  selectedFilterTags: string[];
  onToggleFilterTag: (tag: string) => void;
  onClearFilterTags: () => void;
  availableVariables: string[];
  filterInvalidOnly: boolean;
  onSetFilterInvalidOnly: (val: boolean) => void;
  tablePage: number;
  onSetTablePage: React.Dispatch<React.SetStateAction<number>>;
  isValidEmailSyntax: (email: string) => boolean;
  blacklistedCount: number;
  crossCampaignSuppressedCount: number;
  duplicateEmailCount: number;
  onPurgeDuplicates: () => void;
  onDeleteAllInvalid: () => void;
  integrityReport: IntegrityReport | null;
  isCheckingIntegrity: boolean;
  verifyingContactId: string | null;
  onRunIntegrityCheck: () => void;
  onVerifySingleContact: (contact: Contact) => void;
  onPurgeContacts: (emailsToPurge: string[]) => void;
  onUpdateContactEmails: (corrections: { original: string; corrected: string }[]) => void;
  onClearIntegrityReport: () => void;
  onExcludeDeadDomains: () => void;
  selectedContactIds: string[];
  onClearSelectedContacts: () => void;
  onToggleSelectAllOnPage: (pageContacts: Contact[]) => void;
  onToggleSelectContact: (id: string) => void;
  bulkEditField: string;
  onBulkEditFieldChange: (val: string) => void;
  bulkEditValue: string;
  onBulkEditValueChange: (val: string) => void;
  onBulkUpdate: () => void;
  onBulkDelete: () => void;
  editingContactId: string | null;
  editingEmail: string;
  editingName: string;
  editingCompany: string;
  editingTags: string[];
  newTagInput: string;
  onStartEditContact: (contact: Contact) => void;
  onSaveEditContact: () => void;
  onCancelEditContact: () => void;
  onEditingEmailChange: (v: string) => void;
  onEditingNameChange: (v: string) => void;
  onEditingCompanyChange: (v: string) => void;
  onEditingTagsChange: (tags: string[]) => void;
  onNewTagInputChange: (v: string) => void;
  onDeleteContact: (id: string) => void;
  blacklist: string;
  onBlacklistChange: (val: string) => void;
  suppressionList: SuppressedContact[];
  suppressionAuditLog: SuppressionAuditEntry[];
  onAddSuppressed: (
    email: string,
    reason: 'bounced' | 'unsubscribed' | 'manual_blacklist',
    source?: string
  ) => void;
  onRemoveSuppressed: (
    email: string,
    reConsent?: { confirmedReConsent: boolean; reConsentNote: string }
  ) => Promise<boolean>;
  onClearSuppressedByReason: (reason: 'bounced' | 'manual_blacklist') => void;
  onImportEnrichedContacts: (newContacts: Contact[]) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const ContactsPage: React.FC<ContactsPageProps> = ({
  subTab,
  onChangeSubTab,
  fileInputRef,
  onFileInputChange,
  onParseCsvFile,
  onDownloadTemplate,
  onExportContacts,
  contacts,
  filteredContacts,
  searchQuery,
  onSearchQueryChange,
  allAvailableTags,
  selectedFilterTags,
  onToggleFilterTag,
  onClearFilterTags,
  availableVariables,
  filterInvalidOnly,
  onSetFilterInvalidOnly,
  tablePage,
  onSetTablePage,
  isValidEmailSyntax,
  blacklistedCount,
  crossCampaignSuppressedCount,
  duplicateEmailCount,
  onPurgeDuplicates,
  onDeleteAllInvalid,
  integrityReport,
  isCheckingIntegrity,
  verifyingContactId,
  onRunIntegrityCheck,
  onVerifySingleContact,
  onPurgeContacts,
  onUpdateContactEmails,
  onClearIntegrityReport,
  onExcludeDeadDomains,
  selectedContactIds,
  onClearSelectedContacts,
  onToggleSelectAllOnPage,
  onToggleSelectContact,
  bulkEditField,
  onBulkEditFieldChange,
  bulkEditValue,
  onBulkEditValueChange,
  onBulkUpdate,
  onBulkDelete,
  editingContactId,
  editingEmail,
  editingName,
  editingCompany,
  editingTags,
  newTagInput,
  onStartEditContact,
  onSaveEditContact,
  onCancelEditContact,
  onEditingEmailChange,
  onEditingNameChange,
  onEditingCompanyChange,
  onEditingTagsChange,
  onNewTagInputChange,
  onDeleteContact,
  blacklist,
  onBlacklistChange,
  suppressionList,
  suppressionAuditLog,
  onAddSuppressed,
  onRemoveSuppressed,
  onClearSuppressedByReason,
  onImportEnrichedContacts,
  addToast,
}) => {
  const [isDraggingCsv, setIsDraggingCsv] = useState(false);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);

  const ITEMS_PER_PAGE = 8;
  const invalidContacts = contacts.filter((c) => !isValidEmailSyntax(c.email));
  const invalidContactsCount = invalidContacts.length;
  const totalFilteredCount = filteredContacts.length;
  const totalPages = Math.ceil(totalFilteredCount / ITEMS_PER_PAGE) || 1;
  const currentPage = Math.min(tablePage, totalPages);
  const paginatedContacts = filteredContacts.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const totalExcluded = blacklistedCount;

  const tabs: { id: ContactsSubTab; label: string; count?: number }[] = [
    { id: 'list', label: 'Contact List', count: contacts.length },
    { id: 'import', label: 'Import' },
    { id: 'research', label: 'Prospect Research' },
    { id: 'suppression', label: 'Suppression & Exclusions', count: suppressionList.length },
  ];

  const handleDropCsv = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingCsv(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      addToast('Please drop a .csv file.', 'warning');
      return;
    }
    onParseCsvFile(file);
  };

  return (
    <div className="flex flex-col gap-6">
      <input
        type="file"
        accept=".csv"
        className="hidden"
        ref={fileInputRef}
        onChange={onFileInputChange}
      />

      <PageHeader
        title="Contacts"
        description="Import recipient lists, inspect syntax and domain MX records, research company patterns, and manage protected exclusions."
        status={
          <div className="flex items-center gap-2 flex-wrap">
            <StatusBadge
              kind={contacts.length > 0 ? 'connected' : 'nodata'}
              label={`${contacts.length} Eligible`}
            />
            {totalExcluded > 0 && (
              <StatusBadge
                kind="suppressed"
                label={`${totalExcluded} Excluded`}
                title={`${crossCampaignSuppressedCount} from cross-campaign memory / blacklist`}
              />
            )}
          </div>
        }
        secondaryActions={
          contacts.length > 0 ? (
            <Button
              variant="outline"
              size="md"
              onClick={onExportContacts}
              icon={<Download className="w-4 h-4" />}
            >
              Export CSV
            </Button>
          ) : undefined
        }
        primaryAction={
          <Button
            variant="primary"
            size="md"
            onClick={() => fileInputRef.current?.click()}
            icon={<Upload className="w-4 h-4" />}
          >
            Import CSV
          </Button>
        }
      />

      {/* Segmented Sub-Navigation */}
      <div
        role="tablist"
        aria-label="Contacts workspace sections"
        className="flex items-center gap-1.5 overflow-x-auto bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-md)] p-1.5 w-full sm:w-fit"
      >
        {tabs.map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeSubTab(tab.id)}
              className={`px-3.5 py-2 rounded-[var(--radius-sm)] text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-ring inline-flex items-center gap-2 ${
                active
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-text)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span className="px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)]">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CONTACT LIST */}
      {subTab === 'list' && (
        <div className="flex flex-col gap-6">
          {contacts.length === 0 ? (
            <EmptyState
              icon={<FileSpreadsheet className="w-6 h-6" />}
              title="No contacts imported yet"
              description="Upload a CSV containing an email column. Optional columns such as name, company, and tags become personalization variables automatically."
              primaryAction={
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => fileInputRef.current?.click()}
                  icon={<Upload className="w-4 h-4" />}
                >
                  Import CSV
                </Button>
              }
              secondaryAction={
                <Button
                  variant="outline"
                  size="lg"
                  onClick={onDownloadTemplate}
                  icon={<Download className="w-4 h-4" />}
                >
                  Download Blank CSV Template
                </Button>
              }
            />
          ) : (
            <>
              <BounceProtectionDashboard
                integrityReport={integrityReport}
                onPurgeContacts={onPurgeContacts}
                onUpdateContactEmails={onUpdateContactEmails}
                onClearReport={onClearIntegrityReport}
                isChecking={isCheckingIntegrity}
                onRunCheck={onRunIntegrityCheck}
                contactsCount={contacts.length}
                duplicateCount={duplicateEmailCount}
                onPurgeDuplicates={onPurgeDuplicates}
                addToast={addToast}
              />

              <Card padding="none" className="overflow-hidden">
                {/* Search + Filter Toolbar */}
                <div className="p-4 sm:p-5 border-b border-[var(--border)] flex flex-col gap-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search by email, name, company..."
                        value={searchQuery}
                        onChange={(e) => {
                          onSearchQueryChange(e.target.value);
                          onSetTablePage(1);
                        }}
                        className="w-full h-10 pl-9 pr-3 bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-ring"
                      />
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <Button
                        variant={!filterInvalidOnly ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => {
                          onSetFilterInvalidOnly(false);
                          onSetTablePage(1);
                        }}
                      >
                        All ({contacts.length})
                      </Button>
                      <Button
                        variant={filterInvalidOnly ? 'danger' : 'outline'}
                        size="sm"
                        onClick={() => {
                          onSetFilterInvalidOnly(true);
                          onSetTablePage(1);
                        }}
                      >
                        Invalid Syntax ({invalidContactsCount})
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isCheckingIntegrity}
                        onClick={onRunIntegrityCheck}
                        icon={<Database className="w-3.5 h-3.5" />}
                      >
                        Check Syntax &amp; MX
                      </Button>
                      {duplicateEmailCount > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={onPurgeDuplicates}
                          icon={<Trash2 className="w-3.5 h-3.5" />}
                        >
                          Purge Duplicates ({duplicateEmailCount})
                        </Button>
                      )}
                      {invalidContactsCount > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={onDeleteAllInvalid}
                          icon={<Trash2 className="w-3.5 h-3.5 text-[var(--danger)]" />}
                        >
                          Exclude Invalid
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Tag Filters */}
                  {allAvailableTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="font-medium text-[var(--text-secondary)] flex items-center gap-1">
                        <Tag className="w-3.5 h-3.5 text-[var(--brand)]" /> Tags:
                      </span>
                      {allAvailableTags.map((tag) => {
                        const isSelected = selectedFilterTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              onToggleFilterTag(tag);
                              onSetTablePage(1);
                            }}
                            className={`px-2.5 py-1 rounded-md border text-[12px] font-medium cursor-pointer transition-colors focus-ring ${
                              isSelected
                                ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                      {selectedFilterTags.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onClearFilterTags();
                            onSetTablePage(1);
                          }}
                          className="text-[var(--brand-text)] hover:underline font-medium cursor-pointer ml-1"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}

                  {/* Available Variables */}
                  {availableVariables.length > 0 && (
                    <div className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium">Personalization tokens:</span>
                      {['email', ...availableVariables.filter((v) => v !== '_id')].map((v) => (
                        <code
                          key={v}
                          className="bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-primary)] px-1.5 py-0.5 rounded font-mono text-[11px]"
                        >
                          {`{{${v}}}`}
                        </code>
                      ))}
                    </div>
                  )}
                </div>

                {/* Integrity Banner */}
                {integrityReport && (
                  <div className="bg-[var(--surface-subtle)] border-b border-[var(--border)] px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Last Syntax &amp; MX Check:
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                        {new Date(integrityReport.checkedAt).toLocaleTimeString()}
                      </span>
                      <StatusBadge
                        kind="connected"
                        label={`${integrityReport.validCount} Syntax + MX Pass`}
                      />
                      {integrityReport.invalidCount > 0 && (
                        <StatusBadge
                          kind="failed"
                          label={`${integrityReport.invalidCount} Invalid / No MX`}
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {integrityReport.results.some((r) => r.typoSuggestion) && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            const corrections = integrityReport.results
                              .filter((r) => r.typoSuggestion)
                              .map((r) => ({
                                original: r.email,
                                corrected: `${r.email.split('@')[0]}@${r.typoSuggestion}`,
                              }));
                            onUpdateContactEmails(corrections);
                            addToast(
                              `Auto-corrected ${corrections.length} email domain typo${
                                corrections.length > 1 ? 's' : ''
                              }.`,
                              'success'
                            );
                          }}
                        >
                          Fix Typos ({integrityReport.results.filter((r) => r.typoSuggestion).length})
                        </Button>
                      )}
                      {integrityReport.invalidCount > 0 && (
                        <Button variant="danger" size="sm" onClick={onExcludeDeadDomains}>
                          Exclude Dead Domains
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={onClearIntegrityReport}>
                        Clear Report
                      </Button>
                    </div>
                  </div>
                )}

                {/* Bulk Selection Action Bar */}
                {selectedContactIds.length > 0 && (
                  <div className="bg-[var(--brand-soft)] border-b border-[var(--brand-border)] px-4 sm:px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-[13px]">
                      <span className="font-mono font-semibold tabular-nums px-2 py-0.5 rounded bg-[var(--brand)] text-white text-[12px]">
                        {selectedContactIds.length}
                      </span>
                      <span className="font-semibold text-[var(--brand-text)]">
                        contacts selected
                      </span>
                      <button
                        type="button"
                        onClick={onClearSelectedContacts}
                        className="text-[12px] text-[var(--brand-text)] hover:underline cursor-pointer"
                      >
                        Deselect all
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={bulkEditField}
                        onChange={(e) => onBulkEditFieldChange(e.target.value)}
                        className="h-8 px-2.5 bg-[var(--surface)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[12px] text-[var(--text-primary)] focus-ring"
                      >
                        <option value="name">Name</option>
                        <option value="company">Company</option>
                        <option value="tags">Tags (comma-separated)</option>
                        {availableVariables
                          .filter((v) => v !== 'name' && v !== 'company' && v !== '_id' && v !== 'tags')
                          .map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                      </select>
                      <input
                        type="text"
                        placeholder="New value..."
                        value={bulkEditValue}
                        onChange={(e) => onBulkEditValueChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onBulkUpdate();
                        }}
                        className="h-8 px-2.5 bg-[var(--surface)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[12px] text-[var(--text-primary)] w-36 focus-ring"
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!bulkEditValue.trim()}
                        onClick={onBulkUpdate}
                      >
                        Apply
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setShowBulkDeleteConfirm(true)}
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                      >
                        Delete ({selectedContactIds.length})
                      </Button>
                    </div>
                  </div>
                )}

                {/* Contacts Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        <th className="px-4 py-3 w-10">
                          <input
                            type="checkbox"
                            aria-label="Select all contacts on page"
                            className="w-4 h-4 rounded border-[var(--border-strong)] cursor-pointer"
                            checked={
                              paginatedContacts.length > 0 &&
                              paginatedContacts.every(
                                (c) => c._id && selectedContactIds.includes(c._id)
                              )
                            }
                            onChange={() => onToggleSelectAllOnPage(paginatedContacts)}
                          />
                        </th>
                        <th className="px-4 py-3 min-w-[220px]">Contact</th>
                        <th className="px-4 py-3">Company</th>
                        <th className="px-4 py-3">Tags</th>
                        <th className="px-4 py-3">Syntax &amp; Domain MX</th>
                        <th className="px-4 py-3">Eligibility</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)] text-[13px]">
                      {paginatedContacts.map((contact) => {
                        const isEditing = editingContactId === contact._id;
                        const isValid = isValidEmailSyntax(contact.email);
                        const integrityResult = integrityReport?.results.find(
                          (r) => r.email.toLowerCase() === contact.email.toLowerCase()
                        );
                        const hasCheckIssue =
                          !isValid ||
                          (integrityResult &&
                            (!integrityResult.syntaxValid || !integrityResult.domainValid));

                        return (
                          <tr
                            key={contact._id || contact.email}
                            className={`hover:bg-[var(--surface-subtle)] transition-colors ${
                              hasCheckIssue ? 'bg-[var(--danger-soft)]/40' : ''
                            }`}
                          >
                            <td className="px-4 py-3 w-10">
                              <input
                                type="checkbox"
                                aria-label={`Select ${contact.email}`}
                                className="w-4 h-4 rounded border-[var(--border-strong)] cursor-pointer"
                                checked={!!contact._id && selectedContactIds.includes(contact._id)}
                                onChange={() => contact._id && onToggleSelectContact(contact._id)}
                              />
                            </td>

                            <td className="px-4 py-3">
                              {isEditing ? (
                                <div className="flex flex-col gap-1.5">
                                  <input
                                    type="text"
                                    value={editingEmail}
                                    onChange={(e) => onEditingEmailChange(e.target.value)}
                                    className="px-2 py-1 text-[12px] font-mono bg-[var(--surface)] border border-[var(--border-strong)] rounded text-[var(--text-primary)]"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Contact name"
                                    value={editingName}
                                    onChange={(e) => onEditingNameChange(e.target.value)}
                                    className="px-2 py-1 text-[12px] bg-[var(--surface)] border border-[var(--border-strong)] rounded text-[var(--text-primary)]"
                                  />
                                </div>
                              ) : (
                                <div className="min-w-0">
                                  <div
                                    className={`font-mono text-[12.5px] font-medium truncate ${
                                      hasCheckIssue
                                        ? 'text-[var(--danger-text)] underline decoration-wavy'
                                        : 'text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {contact.email}
                                  </div>
                                  <div className="text-[12px] text-[var(--text-secondary)] truncate mt-0.5">
                                    {contact.name || 'No name mapped'}
                                  </div>
                                </div>
                              )}
                            </td>

                            <td className="px-4 py-3 text-[var(--text-secondary)]">
                              {isEditing ? (
                                <input
                                  type="text"
                                  value={editingCompany}
                                  onChange={(e) => onEditingCompanyChange(e.target.value)}
                                  className="w-full px-2 py-1 text-[12px] bg-[var(--surface)] border border-[var(--border-strong)] rounded text-[var(--text-primary)]"
                                />
                              ) : (
                                contact.company || (
                                  <span className="text-[var(--text-muted)] text-[12px]">—</span>
                                )
                              )}
                            </td>

                            <td className="px-4 py-3">
                              {isEditing ? (
                                <div className="flex flex-col gap-1.5 min-w-[150px]">
                                  <input
                                    type="text"
                                    placeholder="Add tag & Enter"
                                    value={newTagInput}
                                    onChange={(e) => onNewTagInputChange(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const trimmed = newTagInput.trim();
                                        if (trimmed && !editingTags.includes(trimmed)) {
                                          onEditingTagsChange([...editingTags, trimmed]);
                                          onNewTagInputChange('');
                                        }
                                      }
                                    }}
                                    className="px-2 py-1 text-[12px] bg-[var(--surface)] border border-[var(--border-strong)] rounded text-[var(--text-primary)]"
                                  />
                                  <div className="flex flex-wrap gap-1">
                                    {editingTags.map((tag) => (
                                      <span
                                        key={tag}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--brand-soft)] text-[var(--brand-text)] text-[11px] font-medium"
                                      >
                                        {tag}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onEditingTagsChange(editingTags.filter((t) => t !== tag))
                                          }
                                          className="cursor-pointer font-bold"
                                        >
                                          ×
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ) : (contact.tags || []).length > 0 ? (
                                <div className="flex flex-wrap gap-1 max-w-[180px]">
                                  {(contact.tags || []).map((tag: string) => (
                                    <span
                                      key={tag}
                                      className="px-2 py-0.5 rounded bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-secondary)] text-[11px] font-medium"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[var(--text-muted)] text-[12px]">—</span>
                              )}
                            </td>

                            <td className="px-4 py-3">
                              {integrityResult ? (
                                !integrityResult.syntaxValid ? (
                                  <StatusBadge kind="failed" label="Invalid Format" />
                                ) : integrityResult.isDisposable ? (
                                  <StatusBadge kind="failed" label="Disposable" />
                                ) : !integrityResult.domainValid ? (
                                  <StatusBadge
                                    kind="uncertain"
                                    label="No MX Record"
                                    title={integrityResult.reason}
                                  />
                                ) : integrityResult.typoSuggestion ? (
                                  <StatusBadge
                                    kind="uncertain"
                                    label="Typo Suggested"
                                    title={`Suggested: ${integrityResult.typoSuggestion}`}
                                  />
                                ) : integrityResult.isRole ? (
                                  <StatusBadge kind="accepted" label="Role Prefix" />
                                ) : (
                                  <StatusBadge
                                    kind="connected"
                                    label="Syntax + MX OK"
                                    title="Domain MX active; individual mailbox not probed"
                                  />
                                )
                              ) : isValid ? (
                                <StatusBadge kind="connected" label="Syntax Valid" />
                              ) : (
                                <StatusBadge kind="failed" label="Invalid Syntax" />
                              )}
                            </td>

                            <td className="px-4 py-3">
                              <StatusBadge kind="connected" label="Eligible" />
                            </td>

                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {isEditing ? (
                                  <>
                                    <Button variant="primary" size="sm" onClick={onSaveEditContact}>
                                      Save
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={onCancelEditContact}
                                    >
                                      Cancel
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    <VerifyContactPopover
                                      contact={contact}
                                      isVerifying={
                                        verifyingContactId === (contact._id || contact.email)
                                      }
                                      onVerify={() => onVerifySingleContact(contact)}
                                      onFixTypo={(original, corrected) => {
                                        onUpdateContactEmails([{ original, corrected }]);
                                        addToast(
                                          `Auto-corrected ${original} to ${corrected}.`,
                                          'success'
                                        );
                                      }}
                                      result={integrityResult}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => onStartEditContact(contact)}
                                      aria-label={`Edit ${contact.email}`}
                                      title="Edit contact"
                                      className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--brand)] hover:bg-[var(--surface-muted)] cursor-pointer focus-ring"
                                    >
                                      <Edit className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onDeleteContact(contact._id || '')}
                                      aria-label={`Delete ${contact.email}`}
                                      title="Delete contact"
                                      className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer focus-ring"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}

                      {totalFilteredCount === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-10 text-center text-[13px] text-[var(--text-secondary)]"
                          >
                            No contacts match your current search or filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="bg-[var(--surface-subtle)] border-t border-[var(--border)] px-4 py-3 flex items-center justify-between gap-4">
                    <div className="text-[12px] text-[var(--text-secondary)] font-mono tabular-nums">
                      Showing {(currentPage - 1) * ITEMS_PER_PAGE + 1}–
                      {Math.min(currentPage * ITEMS_PER_PAGE, totalFilteredCount)} of{' '}
                      {totalFilteredCount}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={currentPage === 1}
                        onClick={() => onSetTablePage((p) => Math.max(1, p - 1))}
                        aria-label="Previous page"
                        icon={<ChevronLeft className="w-4 h-4" />}
                      />
                      <span className="text-[12px] font-mono tabular-nums px-2 text-[var(--text-secondary)]">
                        {currentPage} / {totalPages}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={currentPage === totalPages}
                        onClick={() => onSetTablePage((p) => Math.min(totalPages, p + 1))}
                        aria-label="Next page"
                        icon={<ChevronRight className="w-4 h-4" />}
                      />
                    </div>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* TAB 2: IMPORT */}
      {subTab === 'import' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7">
            <CardHeader
              title="Upload Recipient CSV"
              description="Drag and drop a CSV file or select one from your computer."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onDownloadTemplate}
                  icon={<Download className="w-3.5 h-3.5" />}
                >
                  Download Blank CSV Template
                </Button>
              }
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingCsv(true);
              }}
              onDragLeave={() => setIsDraggingCsv(false)}
              onDrop={handleDropCsv}
              className={`border-2 border-dashed rounded-[var(--radius-lg)] p-8 sm:p-10 text-center transition-colors flex flex-col items-center gap-3 ${
                isDraggingCsv
                  ? 'border-[var(--brand)] bg-[var(--brand-soft)]'
                  : 'border-[var(--border-strong)] bg-[var(--surface-subtle)]'
              }`}
            >
              <div className="w-12 h-12 rounded-[var(--radius-md)] bg-[var(--surface)] border border-[var(--border)] text-[var(--brand)] flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                  Drop your CSV file here
                </div>
                <p className="text-[13px] text-[var(--text-secondary)] mt-1">
                  Auto-detects <code className="font-mono">email</code>,{' '}
                  <code className="font-mono">name</code>,{' '}
                  <code className="font-mono">company</code>, and{' '}
                  <code className="font-mono">tags</code> headers, plus custom merge variables.
                </p>
              </div>
              <Button
                variant="primary"
                size="md"
                onClick={() => fileInputRef.current?.click()}
                icon={<Upload className="w-4 h-4" />}
              >
                Choose CSV File
              </Button>
            </div>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader
              title="4-Step Import Flow"
              description="Suppressed and blacklisted addresses are filtered before dispatch."
            />
            <ol className="flex flex-col gap-3 text-[13px]">
              {[
                {
                  step: '1',
                  title: 'Upload CSV file',
                  desc: 'Requires at least one column containing recipient email addresses.',
                },
                {
                  step: '2',
                  title: 'Map columns',
                  desc: 'Link CSV headers to email, name, company, tags, and custom variables.',
                },
                {
                  step: '3',
                  title: 'Validate duplicates & suppression',
                  desc: 'Preview duplicate rows and previously unsubscribed or bounced entries.',
                },
                {
                  step: '4',
                  title: 'Confirm import',
                  desc: 'Eligible contacts become available immediately in Ivoragraphica Studio.',
                },
              ].map((item) => (
                <li
                  key={item.step}
                  className="flex items-start gap-3 p-3 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)]"
                >
                  <span className="w-6 h-6 rounded-md bg-[var(--brand-soft)] text-[var(--brand-text)] font-mono text-[12px] font-semibold flex items-center justify-center shrink-0">
                    {item.step}
                  </span>
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{item.title}</div>
                    <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      )}

      {/* TAB 3: PROSPECT RESEARCH */}
      {subTab === 'research' && (
        <div className="flex flex-col gap-4">
          <div className="p-4 rounded-[var(--radius-md)] border border-[var(--info-border)] bg-[var(--info-soft)] text-[var(--info-text)] flex items-start gap-2.5 text-[13px]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--info)]" />
            <div>
              <strong>Domain MX vs. Mailbox Verification:</strong> Pattern Prospector generates
              candidate role patterns and checks domain MX records only. Individual mailboxes are
              not SMTP-probed or guaranteed deliverable.
            </div>
          </div>
          <CompanyEnrichmentModule
            onImportContacts={onImportEnrichedContacts}
            addToast={addToast}
          />
        </div>
      )}

      {/* TAB 4: SUPPRESSION & EXCLUSIONS */}
      {subTab === 'suppression' && (
        <div className="flex flex-col gap-6">
          <CrossCampaignSuppressionMemory
            suppressionList={suppressionList}
            auditLog={suppressionAuditLog}
            onAddSuppressed={onAddSuppressed}
            onRemoveSuppressed={onRemoveSuppressed}
            onClearSuppressedByReason={onClearSuppressedByReason}
            addToast={addToast}
          />

          <Card>
            <details className="group" open={blacklist.trim() !== ''}>
              <summary className="flex items-center justify-between cursor-pointer list-none">
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-[var(--danger)]" />
                  <div>
                    <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                      Global Blacklist Rules
                    </h3>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Domain or address exclusions applied automatically across CSV imports.
                    </p>
                  </div>
                </div>
                <span className="text-[12px] font-mono tabular-nums text-[var(--text-secondary)] flex items-center gap-1.5">
                  {blacklist.trim()
                    ? `${blacklist.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).length} active`
                    : 'Expand'}
                  <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90" />
                </span>
              </summary>

              <div className="mt-4 pt-4 border-t border-[var(--border)] flex flex-col gap-3">
                <p className="text-[12.5px] text-[var(--text-secondary)]">
                  Enter one email address or domain per line (for example{' '}
                  <code className="font-mono bg-[var(--surface-muted)] px-1 py-0.5 rounded">
                    competitor.com
                  </code>{' '}
                  or{' '}
                  <code className="font-mono bg-[var(--surface-muted)] px-1 py-0.5 rounded">
                    person@domain.com
                  </code>
                  ).
                </p>
                <textarea
                  rows={4}
                  placeholder={'example.com\n@blockdomain.com\nunsubscribe@domain.com'}
                  value={blacklist}
                  onChange={(e) => onBlacklistChange(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] font-mono bg-[var(--surface-subtle)] border border-[var(--border-strong)] rounded-[var(--radius-sm)] text-[var(--text-primary)] focus-ring"
                />
                {blacklistedCount > 0 && (
                  <div className="flex items-center gap-1.5 text-[12px] text-[var(--warning-text)] font-mono tabular-nums">
                    <Lock className="w-3.5 h-3.5" />
                    {blacklistedCount} imported contact{blacklistedCount === 1 ? '' : 's'} currently
                    excluded by suppression or blacklist rules.
                  </div>
                )}
              </div>
            </details>
          </Card>
        </div>
      )}

      <ConfirmDialog
        isOpen={showBulkDeleteConfirm}
        tone="danger"
        title="Delete Selected Contacts?"
        description="Selected contacts will be removed from the active audience list in this workspace."
        details={[
          { label: 'Selected contacts', value: selectedContactIds.length },
          { label: 'Remaining contacts', value: Math.max(0, contacts.length - selectedContactIds.length) },
        ]}
        confirmLabel={`Delete ${selectedContactIds.length} Contacts`}
        onCancel={() => setShowBulkDeleteConfirm(false)}
        onConfirm={() => {
          onBulkDelete();
          setShowBulkDeleteConfirm(false);
        }}
      />
    </div>
  );
};
