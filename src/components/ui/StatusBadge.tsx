import React from 'react';
import {
  CheckCircle2,
  CircleOff,
  Loader2,
  Clock,
  Send,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  MinusCircle,
  Eye,
} from 'lucide-react';

export type StatusKind =
  | 'connected'
  | 'disconnected'
  | 'checking'
  | 'updated'
  | 'accepted'
  | 'failed'
  | 'uncertain'
  | 'suppressed'
  | 'nodata'
  | 'preview';

interface StatusBadgeProps {
  kind: StatusKind;
  label?: string;
  title?: string;
  className?: string;
}

const STATUS_META: Record<
  StatusKind,
  {
    defaultLabel: string;
    classes: string;
    icon: React.ReactNode;
  }
> = {
  connected: {
    defaultLabel: 'Connected',
    classes: 'bg-[var(--success-soft)] text-[var(--success-text)] border-[var(--success-border)]',
    icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--success)]" />,
  },
  disconnected: {
    defaultLabel: 'Disconnected',
    classes: 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]',
    icon: <CircleOff className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />,
  },
  checking: {
    defaultLabel: 'Checking',
    classes: 'bg-[var(--info-soft)] text-[var(--info-text)] border-[var(--info-border)]',
    icon: <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[var(--info)]" />,
  },
  updated: {
    defaultLabel: 'Updated',
    classes: 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]',
    icon: <Clock className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />,
  },
  accepted: {
    defaultLabel: 'Provider accepted',
    classes: 'bg-[var(--info-soft)] text-[var(--info-text)] border-[var(--info-border)]',
    icon: <Send className="w-3.5 h-3.5 shrink-0 text-[var(--info)]" />,
  },
  failed: {
    defaultLabel: 'Failed',
    classes: 'bg-[var(--danger-soft)] text-[var(--danger-text)] border-[var(--danger-border)]',
    icon: <XCircle className="w-3.5 h-3.5 shrink-0 text-[var(--danger)]" />,
  },
  uncertain: {
    defaultLabel: 'Uncertain',
    classes: 'bg-[var(--warning-soft)] text-[var(--warning-text)] border-[var(--warning-border)]',
    icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[var(--warning)]" />,
  },
  suppressed: {
    defaultLabel: 'Suppressed',
    classes: 'bg-[var(--warning-soft)] text-[var(--warning-text)] border-[var(--warning-border)]',
    icon: <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-[var(--warning)]" />,
  },
  nodata: {
    defaultLabel: 'No data yet',
    classes: 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]',
    icon: <MinusCircle className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />,
  },
  preview: {
    defaultLabel: 'Browser-local preview',
    classes: 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border-strong)]',
    icon: <Eye className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />,
  },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  kind,
  label,
  title,
  className = '',
}) => {
  const meta = STATUS_META[kind];
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[12px] font-medium whitespace-nowrap shrink-0 leading-none ${meta.classes} ${className}`}
    >
      {meta.icon}
      <span>{label || meta.defaultLabel}</span>
    </span>
  );
};
