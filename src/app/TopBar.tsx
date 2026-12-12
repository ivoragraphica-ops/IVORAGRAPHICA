import React from 'react';
import { Menu, Moon, Sun, RotateCcw, LogOut } from 'lucide-react';
import { WorkspaceMeta } from './workspaces';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Button } from '../components/ui/Button';

interface TopBarProps {
  activeWorkspace: WorkspaceMeta;
  onOpenMobileMenu: () => void;
  isAuthReady: boolean;
  hasGmailToken: boolean;
  authUserEmail: string | null;
  isSigningIn: boolean;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onRequestClearForm: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeWorkspace,
  onOpenMobileMenu,
  isAuthReady,
  hasGmailToken,
  authUserEmail,
  isSigningIn,
  onGoogleSignIn,
  onSignOut,
  theme,
  onToggleTheme,
  onRequestClearForm,
}) => {
  return (
    <header className="sticky top-0 z-30 h-16 bg-[var(--surface)]/95 backdrop-blur-xs border-b border-[var(--border)] px-4 sm:px-6 flex items-center justify-between gap-3">
      {/* Left: Mobile Drawer Trigger + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open workspace navigation"
          className="lg:hidden w-10 h-10 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer focus-ring shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-[13px]">
          <span className="hidden sm:inline font-medium text-[var(--text-secondary)]">
            BulkMail Pro
          </span>
          <span className="hidden sm:inline text-[var(--text-muted)]">/</span>
          <span className="font-semibold text-[var(--text-primary)] truncate">
            {activeWorkspace.label}
          </span>
        </div>

        <div className="hidden xl:flex items-center gap-2 ml-2">
          <StatusBadge
            kind={isAuthReady ? (hasGmailToken ? 'connected' : 'uncertain') : 'disconnected'}
            label={
              isAuthReady
                ? hasGmailToken
                  ? 'Google & Gmail Ready'
                  : 'Google Signed In (Gmail Reconnect Needed)'
                : 'Google Signed Out'
            }
            title={
              isAuthReady
                ? hasGmailToken
                  ? 'Firebase Auth and in-memory Gmail OAuth token are active.'
                  : 'Firebase session is active; click Sign in with Google when sending or syncing Gmail.'
                : 'Sign in with Google to authorize campaign dispatch, AI routes, and Gmail sync.'
            }
          />
        </div>
      </div>

      {/* Right: Auth, Theme, Clear Form */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {!isAuthReady ? (
          <GoogleSignInButton
            onClick={onGoogleSignIn}
            loading={isSigningIn}
            label="Sign in"
          />
        ) : (
          <div className="hidden sm:flex items-center gap-2 h-10 px-3 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)] text-[13px]">
            <span className="w-2 h-2 rounded-full bg-[var(--success)] shrink-0" aria-hidden="true" />
            <span className="font-medium text-[var(--text-primary)] truncate max-w-[160px]">
              {authUserEmail || 'Signed in'}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] ml-1 p-1 rounded cursor-pointer focus-ring inline-flex items-center gap-1 text-[12px] font-medium"
              title="Sign out of Google"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="w-10 h-10 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer transition-colors focus-ring shrink-0"
        >
          {theme === 'light' ? (
            <Moon className="w-4 h-4 text-[var(--text-secondary)]" />
          ) : (
            <Sun className="w-4 h-4 text-amber-400" />
          )}
        </button>

        <Button
          variant="outline"
          size="md"
          onClick={onRequestClearForm}
          icon={<RotateCcw className="w-3.5 h-3.5" />}
          title="Clear draft, recipients, and session results"
        >
          <span className="hidden sm:inline">Clear Form</span>
        </Button>
      </div>
    </header>
  );
};
