import React from 'react';
import { LogOut, Moon, Sun, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { TeamWorkspaceManager, WorkspaceRole } from '../components/TeamWorkspaceManager';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardHeader } from '../components/ui/Card';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Button } from '../components/ui/Button';

export interface OAuthIntegrationMetadata {
  provider: string;
  connectedEmail: string;
  scopes: string[];
  lastConnectedAt: number;
}

interface WorkspaceSettingsPageProps {
  isAuthReady: boolean;
  hasGmailToken: boolean;
  authUserEmail: string | null;
  oauthMetadata: OAuthIntegrationMetadata | null;
  isSigningIn: boolean;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onWorkspaceChange?: (info: { workspaceId: string; name: string; role: WorkspaceRole }) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const WorkspaceSettingsPage: React.FC<WorkspaceSettingsPageProps> = ({
  isAuthReady,
  hasGmailToken,
  authUserEmail,
  oauthMetadata,
  isSigningIn,
  onGoogleSignIn,
  onSignOut,
  theme,
  onToggleTheme,
  onWorkspaceChange,
  addToast,
}) => {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Workspace & Settings"
        description="Manage your persistent workspace session, Gmail integration scope, theme, and RBAC team workspaces."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader
            title="Workspace Session & Gmail Integration"
            description="Firebase Auth keeps your workspace session active across reloads; scheduled jobs execute server-side via SMTP."
            badge={
              <StatusBadge
                kind={isAuthReady ? (hasGmailToken ? 'connected' : 'updated') : 'disconnected'}
                label={
                  isAuthReady
                    ? hasGmailToken
                      ? 'Session & Gmail Active'
                      : 'Session Active (SMTP Ready)'
                    : 'Signed Out'
                }
              />
            }
          />

          <div className="flex flex-col gap-4 text-[13.5px]">
            <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] text-[var(--text-secondary)]">
                  Persistent Firebase Workspace Session
                </div>
                <div className="font-medium text-[var(--text-primary)] mt-0.5 truncate">
                  {isAuthReady ? authUserEmail || 'Signed in' : 'No active Google session'}
                </div>
              </div>
              <ShieldCheck className="w-5 h-5 text-[var(--brand)] shrink-0" />
            </div>

            {oauthMetadata && (
              <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)] flex flex-col gap-1.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" />
                    Linked Gmail Account: {oauthMetadata.connectedEmail}
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                    {new Date(oauthMetadata.lastConnectedAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Granted scopes: gmail.readonly, gmail.send (refreshed on demand for interactive Gmail actions; zero OAuth tokens written to browser storage).
                </div>
              </div>
            )}

            <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
              Your authenticated workspace session persists across page reloads. For security, short-lived Gmail OAuth access tokens stay in memory only for interactive inbox reply scans and direct Gmail API sends, while scheduled campaigns and follow-ups run unattended on the server via SMTP.
            </p>

            <div className="flex items-center gap-2.5 flex-wrap">
              {!isAuthReady || !hasGmailToken ? (
                <GoogleSignInButton
                  onClick={onGoogleSignIn}
                  loading={isSigningIn}
                  label={isAuthReady ? 'Refresh Gmail Scope' : 'Sign in with Google'}
                />
              ) : null}
              {isAuthReady && (
                <Button
                  variant="outline"
                  size="md"
                  onClick={onSignOut}
                  icon={<LogOut className="w-4 h-4" />}
                >
                  Sign out
                </Button>
              )}
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Appearance"
            description="Choose light or dark mode. Saved automatically in this browser."
          />

          <div className="flex items-center justify-between gap-4 p-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)]">
            <div className="flex items-center gap-3">
              {theme === 'light' ? (
                <Sun className="w-5 h-5 text-[var(--warning)]" />
              ) : (
                <Moon className="w-5 h-5 text-[var(--brand)]" />
              )}
              <div>
                <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                  {theme === 'light' ? 'Light Theme' : 'Dark Theme'}
                </div>
                <div className="text-[12px] text-[var(--text-secondary)]">
                  High-contrast B2B workspace palette
                </div>
              </div>
            </div>

            <Button variant="outline" size="md" onClick={onToggleTheme}>
              Switch to {theme === 'light' ? 'Dark' : 'Light'}
            </Button>
          </div>
        </Card>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap px-1">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Team Collaboration &amp; Permissions
          </span>
          <StatusBadge
            kind="connected"
            label="Server-Enforced RBAC · Multi-User Invitations Active"
          />
        </div>
        <TeamWorkspaceManager
          signedInEmail={authUserEmail}
          onWorkspaceChange={onWorkspaceChange}
          addToast={addToast}
        />
      </div>
    </div>
  );
};
