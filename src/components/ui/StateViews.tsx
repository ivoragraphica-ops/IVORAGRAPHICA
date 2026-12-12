import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  primaryAction?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  steps?: string[];
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  steps,
  className = '',
}) => {
  return (
    <div
      className={`bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-xl)] px-6 py-10 sm:py-12 flex flex-col items-center text-center ${className}`}
    >
      {icon && (
        <div className="w-12 h-12 rounded-[var(--radius-lg)] bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--brand)] flex items-center justify-center mb-4">
          {icon}
        </div>
      )}
      <h3 className="text-[18px] font-semibold text-[var(--text-primary)] text-balance">{title}</h3>
      <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 max-w-lg leading-relaxed">
        {description}
      </p>

      {steps && steps.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2 sm:gap-3 text-[13px] text-[var(--text-secondary)]">
          {steps.map((step, idx) => (
            <React.Fragment key={step}>
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <span className="w-5 h-5 rounded-md bg-[var(--brand-soft)] text-[var(--brand-text)] text-xs font-mono font-semibold inline-flex items-center justify-center">
                  {idx + 1}
                </span>
                {step}
              </span>
              {idx < steps.length - 1 && (
                <span aria-hidden="true" className="text-[var(--text-muted)]">
                  /
                </span>
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {(primaryAction || secondaryAction) && (
        <div className="mt-6 flex items-center justify-center gap-3 flex-wrap">
          {primaryAction}
          {secondaryAction}
        </div>
      )}
    </div>
  );
};

interface LoadingStateProps {
  rows?: number;
  label?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({ rows = 3, label = 'Loading workspace data...' }) => {
  return (
    <div
      role="status"
      aria-label={label}
      className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-lg)] p-5 flex flex-col gap-3"
    >
      <div className="h-4 w-44 rounded bg-[var(--surface-muted)] animate-pulse" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 w-full rounded-lg bg-[var(--surface-muted)] animate-pulse" />
      ))}
    </div>
  );
};

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  lastUpdatedAt?: number | null;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Unable to refresh data',
  message,
  onRetry,
  retryLabel = 'Retry',
  lastUpdatedAt,
}) => {
  return (
    <div
      role="alert"
      className="bg-[var(--danger-soft)] border border-[var(--danger-border)] rounded-[var(--radius-lg)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-5 h-5 text-[var(--danger)] shrink-0 mt-0.5" />
        <div>
          <div className="text-[14px] font-semibold text-[var(--danger-text)]">{title}</div>
          <p className="text-[13px] text-[var(--danger-text)]/90 mt-0.5">{message}</p>
          {lastUpdatedAt && (
            <p className="text-[12px] text-[var(--danger-text)]/80 mt-1 font-mono tabular-nums">
              Showing cached snapshot from {new Date(lastUpdatedAt).toLocaleTimeString()}
            </p>
          )}
        </div>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} icon={<RefreshCw className="w-3.5 h-3.5" />}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
};
