import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, X, XCircle } from 'lucide-react';
import { SidebarNavigation } from './SidebarNavigation';
import { TopBar } from './TopBar';
import { WORKSPACES, WorkspaceId } from './workspaces';

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}

interface AppShellProps {
  activeWorkspace: WorkspaceId;
  onNavigate: (id: WorkspaceId) => void;
  isAuthReady: boolean;
  hasGmailToken: boolean;
  authUserEmail: string | null;
  isSigningIn: boolean;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onRequestClearForm: () => void;
  contactsCount: number;
  protectedOptOutCount: number;
  historyCount: number;
  campaignActive: boolean;
  campaignPaused: boolean;
  waitingToStart: boolean;
  isDraftComplete: boolean;
  hasDraftContent: boolean;
  onOpenIvoragraphicaModal: () => void;
  toasts: ToastItem[];
  onDismissToast: (id: string) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeWorkspace,
  onNavigate,
  isAuthReady,
  hasGmailToken,
  authUserEmail,
  isSigningIn,
  onGoogleSignIn,
  onSignOut,
  theme,
  onToggleTheme,
  onRequestClearForm,
  contactsCount,
  protectedOptOutCount,
  historyCount,
  campaignActive,
  campaignPaused,
  waitingToStart,
  isDraftComplete,
  hasDraftContent,
  onOpenIvoragraphicaModal,
  toasts,
  onDismissToast,
  children,
}) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('sidebar_collapsed', String(sidebarCollapsed));
    } catch {}
  }, [sidebarCollapsed]);

  const activeMeta = WORKSPACES.find((w) => w.id === activeWorkspace) || WORKSPACES[0];

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--text-primary)] flex font-sans">
      <SidebarNavigation
        activeWorkspace={activeWorkspace}
        onNavigate={onNavigate}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        contactsCount={contactsCount}
        protectedOptOutCount={protectedOptOutCount}
        historyCount={historyCount}
        campaignActive={campaignActive}
        campaignPaused={campaignPaused}
        waitingToStart={waitingToStart}
        isDraftComplete={isDraftComplete}
        hasDraftContent={hasDraftContent}
        onOpenIvoragraphicaModal={onOpenIvoragraphicaModal}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeWorkspace={activeMeta}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          isAuthReady={isAuthReady}
          hasGmailToken={hasGmailToken}
          authUserEmail={authUserEmail}
          isSigningIn={isSigningIn}
          onGoogleSignIn={onGoogleSignIn}
          onSignOut={onSignOut}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onRequestClearForm={onRequestClearForm}
        />

        <main className="flex-1 min-w-0 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col gap-6">
          {children}
        </main>
      </div>

      {/* Notification Toasts */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] sm:w-full pointer-events-none"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`p-3.5 rounded-[var(--radius-md)] shadow-[var(--shadow-md)] border flex items-start gap-2.5 pointer-events-auto ${
              toast.type === 'error'
                ? 'bg-[var(--surface)] border-[var(--danger-border)] text-[var(--text-primary)]'
                : toast.type === 'warning'
                ? 'bg-[var(--surface)] border-[var(--warning-border)] text-[var(--text-primary)]'
                : toast.type === 'success'
                ? 'bg-[var(--surface)] border-[var(--success-border)] text-[var(--text-primary)]'
                : 'bg-[var(--surface)] border-[var(--info-border)] text-[var(--text-primary)]'
            }`}
          >
            {toast.type === 'error' && (
              <XCircle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5" />
            )}
            {toast.type === 'warning' && (
              <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
            )}
            {toast.type === 'success' && (
              <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
            )}
            {toast.type === 'info' && (
              <AlertCircle className="w-4 h-4 text-[var(--info)] shrink-0 mt-0.5" />
            )}

            <div className="flex-1 text-[13px] leading-snug text-[var(--text-primary)]">
              {toast.message}
            </div>

            <button
              type="button"
              onClick={() => onDismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 p-0.5 rounded cursor-pointer focus-ring"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
