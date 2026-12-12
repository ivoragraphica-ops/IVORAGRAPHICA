export type WorkspaceId = 'overview' | 'contacts' | 'studio' | 'inbox' | 'analytics' | 'settings';

export interface WorkspaceMeta {
  id: WorkspaceId;
  section: 'primary' | 'secondary';
  label: string;
  shortLabel: string;
  subtitle: string;
  isCore?: boolean;
}

export const WORKSPACES: WorkspaceMeta[] = [
  {
    id: 'overview',
    section: 'primary',
    label: 'Overview',
    shortLabel: 'Overview',
    subtitle: 'Operational readiness, connection status, and active campaign control.',
  },
  {
    id: 'contacts',
    section: 'primary',
    label: 'Contacts',
    shortLabel: 'Contacts',
    subtitle: 'CSV import, domain MX hygiene, prospect research, and protected suppression rules.',
  },
  {
    id: 'studio',
    section: 'primary',
    label: 'Ivoragraphica Studio',
    shortLabel: 'Studio',
    subtitle: 'Audience selection, personalized drafting, 10-rule pre-flight QA, and dispatch.',
    isCore: true,
  },
  {
    id: 'inbox',
    section: 'primary',
    label: 'Inbox & Follow-ups',
    shortLabel: 'Inbox',
    subtitle: 'Thread-reconciled Gmail replies and server-scheduled follow-up sequences.',
  },
  {
    id: 'analytics',
    section: 'primary',
    label: 'Analytics',
    shortLabel: 'Analytics',
    subtitle: 'Delivery acceptance, tracked engagement, campaign logs, and server-synced CRM ROI attribution.',
  },
  {
    id: 'settings',
    section: 'secondary',
    label: 'Workspace & Settings',
    shortLabel: 'Settings',
    subtitle: 'Persistent Firebase session, Gmail integration status, and RBAC team workspaces.',
  },
];

export function parseWorkspaceFromHash(): WorkspaceId {
  if (typeof window === 'undefined') return 'overview';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (
    raw === 'overview' ||
    raw === 'contacts' ||
    raw === 'studio' ||
    raw === 'inbox' ||
    raw === 'analytics' ||
    raw === 'settings'
  ) {
    return raw;
  }
  return 'overview';
}
