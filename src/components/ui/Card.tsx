import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  muted?: boolean;
  id?: string;
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export const Card: React.FC<CardProps> = ({
  children,
  className = '',
  padding = 'md',
  muted = false,
  id,
}) => {
  return (
    <section
      id={id}
      className={`${
        muted ? 'bg-[var(--surface-muted)]' : 'bg-[var(--surface)]'
      } border border-[var(--border)] rounded-[var(--radius-lg)] shadow-[var(--shadow-xs)] ${PADDING_MAP[padding]} ${className}`}
    >
      {children}
    </section>
  );
};

interface CardHeaderProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  badge?: React.ReactNode;
}

export const CardHeader: React.FC<CardHeaderProps> = ({
  title,
  description,
  action,
  badge,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-[var(--border)]">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h3 className="text-[16px] sm:text-[17px] font-semibold text-[var(--text-primary)] tracking-tight">
            {title}
          </h3>
          {badge}
        </div>
        {description && (
          <p className="text-[13px] text-[var(--text-secondary)] mt-1 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0 flex-wrap">{action}</div>}
    </div>
  );
};
