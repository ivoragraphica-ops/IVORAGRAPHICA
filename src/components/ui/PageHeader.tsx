import React from 'react';

interface PageHeaderProps {
  title: string;
  description: string;
  status?: React.ReactNode;
  primaryAction?: React.ReactNode;
  secondaryActions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  status,
  primaryAction,
  secondaryActions,
}) => {
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[var(--border)]">
      <div className="min-w-0">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-[var(--text-primary)] leading-tight text-balance">
            {title}
          </h1>
          {status}
        </div>
        <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 leading-relaxed max-w-3xl">
          {description}
        </p>
      </div>
      {(secondaryActions || primaryAction) && (
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {secondaryActions}
          {primaryAction}
        </div>
      )}
    </div>
  );
};
