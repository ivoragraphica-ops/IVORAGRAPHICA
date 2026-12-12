import React from 'react';

interface MetricCardProps {
  label: string;
  value: string | number;
  detail: string;
  status?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'danger' | 'info';
}

const TONE_VALUE_CLASS: Record<NonNullable<MetricCardProps['tone']>, string> = {
  default: 'text-[var(--text-primary)]',
  brand: 'text-[var(--brand-text)]',
  success: 'text-[var(--success-text)]',
  warning: 'text-[var(--warning-text)]',
  danger: 'text-[var(--danger-text)]',
  info: 'text-[var(--info-text)]',
};

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  detail,
  status,
  icon,
  tone = 'default',
}) => {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-lg)] p-4 sm:p-5 flex flex-col justify-between gap-2.5 shadow-[var(--shadow-xs)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-[var(--text-secondary)]">{label}</span>
        {icon && <span className="text-[var(--text-muted)] shrink-0">{icon}</span>}
      </div>

      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <span
          className={`text-[28px] sm:text-[32px] font-semibold tracking-tight font-mono tabular-nums leading-none ${TONE_VALUE_CLASS[tone]}`}
        >
          {value}
        </span>
        {status}
      </div>

      <p className="text-[12px] text-[var(--text-secondary)] leading-snug font-mono tabular-nums">
        {detail}
      </p>
    </div>
  );
};
