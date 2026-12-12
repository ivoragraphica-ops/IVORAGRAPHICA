import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Shield,
  UserPlus,
  Trash2,
  Plus,
  Copy,
  CheckCircle2,
  Mail,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  getApiAuthHeaders,
  getAuthBearerToken,
  getActiveWorkspaceId,
  setActiveWorkspaceId,
  subscribeGmailAuth,
} from '../lib/gmailAuth';
import { parseApiJson } from '../lib/apiResponse';

export type WorkspaceRole = 'Workspace Admin' | 'SDR / Campaign Specialist' | 'Copywriter';

export interface WorkspaceMember {
  workspaceId: string;
  userId: string;
  email: string;
  name: string;
  role: WorkspaceRole;
  status: 'Active';
  joinedAt: number;
}

export interface WorkspaceInvite {
  inviteId: string;
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: WorkspaceRole;
  invitedByUid: string;
  invitedByEmail: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAtMs: number;
}

export interface WorkspaceSummary {
  workspaceId: string;
  name: string;
  role: WorkspaceRole;
}

export interface WorkspaceSnapshot {
  activeWorkspace: {
    workspaceId: string;
    name: string;
    ownerUid: string;
    ownerEmail: string;
  };
  currentRole: WorkspaceRole;
  workspaces: WorkspaceSummary[];
  members: WorkspaceMember[];
  outgoingInvites: WorkspaceInvite[];
  incomingInvites: WorkspaceInvite[];
}

interface Props {
  signedInEmail?: string | null;
  onWorkspaceChange?: (info: { workspaceId: string; name: string; role: WorkspaceRole }) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const TeamWorkspaceManager: React.FC<Props> = ({
  signedInEmail,
  onWorkspaceChange,
  addToast,
}) => {
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [isCreatingWs, setIsCreatingWs] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('SDR / Campaign Specialist');
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [lastCreatedInviteLink, setLastCreatedInviteLink] = useState<{
    email: string;
    url: string;
    emailSent: boolean;
  } | null>(null);

  const [pendingUrlInvite, setPendingUrlInvite] = useState<{
    inviteId: string;
    sig?: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const inviteId = params.get('invite')?.trim();
    const sig = params.get('sig')?.trim() || undefined;
    return inviteId ? { inviteId, sig } : null;
  });

  useEffect(() => {
    const unsub = subscribeGmailAuth(({ user }) => {
      setIsSignedIn(Boolean(user));
    });
    return () => unsub();
  }, []);

  const loadWorkspace = useCallback(
    async (explicitWorkspaceId?: string) => {
      const token = await getAuthBearerToken();
      if (!token) {
        setSnapshot(null);
        return;
      }

      setIsLoading(true);
      try {
        if (explicitWorkspaceId) {
          setActiveWorkspaceId(explicitWorkspaceId);
        }
        const headers = await getApiAuthHeaders();
        let res = await fetch('/api/workspaces', { headers });

        // If saved workspace is no longer accessible (e.g. removed), fall back to personal workspace
        if (res.status === 403 && getActiveWorkspaceId()) {
          setActiveWorkspaceId(null);
          const fallbackHeaders = await getApiAuthHeaders();
          res = await fetch('/api/workspaces', { headers: fallbackHeaders });
        }

        const parsed = await parseApiJson<WorkspaceSnapshot & { error?: string }>(res);
        if (parsed.ok && parsed.data && parsed.data.activeWorkspace) {
          setSnapshot(parsed.data);
          setActiveWorkspaceId(parsed.data.activeWorkspace.workspaceId);
          onWorkspaceChange?.({
            workspaceId: parsed.data.activeWorkspace.workspaceId,
            name: parsed.data.activeWorkspace.name,
            role: parsed.data.currentRole,
          });
        }
      } catch {
        // Ignore silent load errors
      } finally {
        setIsLoading(false);
      }
    },
    [onWorkspaceChange]
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace, isSignedIn, signedInEmail]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      addToast('Sign in with Google first to create a team workspace.', 'warning');
      return;
    }
    if (newWorkspaceName.trim().length < 2) {
      addToast('Enter a workspace name of at least 2 characters.', 'warning');
      return;
    }
    setIsCreatingWs(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: newWorkspaceName.trim() }),
      });
      const parsed = await parseApiJson<{
        workspace?: { workspaceId: string; name: string };
        error?: string;
      }>(res, 'Failed to create workspace.');
      if (!parsed.ok || !parsed.data?.workspace) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to create workspace.', 'error');
        return;
      }
      setNewWorkspaceName('');
      await loadWorkspace(parsed.data.workspace.workspaceId);
      addToast(`Created and switched to workspace "${parsed.data.workspace.name}".`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to create workspace.', 'error');
    } finally {
      setIsCreatingWs(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      addToast('Sign in with Google first to send team invitations.', 'warning');
      return;
    }
    if (!inviteEmail.trim() || !inviteEmail.includes('@')) {
      addToast('Please enter a valid teammate email address.', 'warning');
      return;
    }
    setIsSendingInvite(true);
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/workspaces/invites', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const parsed = await parseApiJson<{
        invite?: WorkspaceInvite;
        inviteUrl?: string;
        emailSent?: boolean;
        error?: string;
      }>(res, 'Failed to create invitation.');
      if (!parsed.ok || !parsed.data?.invite) {
        addToast(
          parsed.errorMessage || parsed.data?.error || 'Failed to create invitation.',
          'error'
        );
        return;
      }

      setLastCreatedInviteLink({
        email: parsed.data.invite.email,
        url: parsed.data.inviteUrl || '',
        emailSent: Boolean(parsed.data.emailSent),
      });
      setInviteEmail('');
      await loadWorkspace();
      addToast(
        parsed.data.emailSent
          ? `Sent invitation email to ${parsed.data.invite.email} (${parsed.data.invite.role}).`
          : `Created invitation link for ${parsed.data.invite.email} (${parsed.data.invite.role}). Copy the link below to share.`,
        'success'
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to invite teammate.', 'error');
    } finally {
      setIsSendingInvite(false);
    }
  };

  const handleAcceptInvite = async (inviteId: string, sig?: string) => {
    if (!isSignedIn) {
      addToast('Sign in with the invited Google email first to accept.', 'warning');
      return;
    }
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/workspaces/invites/accept', {
        method: 'POST',
        headers,
        body: JSON.stringify({ inviteId, ...(sig ? { sig } : {}) }),
      });
      const parsed = await parseApiJson<{ invite?: WorkspaceInvite; error?: string }>(
        res,
        'Failed to accept invitation.'
      );
      if (!parsed.ok || !parsed.data?.invite) {
        addToast(
          parsed.errorMessage || parsed.data?.error || 'Failed to accept invitation.',
          'error'
        );
        return;
      }
      if (pendingUrlInvite?.inviteId === inviteId && typeof window !== 'undefined') {
        const cleanUrl = `${window.location.pathname}${window.location.hash || '#settings'}`;
        window.history.replaceState(null, '', cleanUrl);
        setPendingUrlInvite(null);
      }
      await loadWorkspace(parsed.data.invite.workspaceId);
      addToast(
        `Joined workspace "${parsed.data.invite.workspaceName}" as ${parsed.data.invite.role}.`,
        'success'
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to accept invitation.', 'error');
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      const headers = await getApiAuthHeaders();
      const res = await fetch(`/api/workspaces/invites/${encodeURIComponent(inviteId)}`, {
        method: 'DELETE',
        headers,
      });
      const parsed = await parseApiJson<{ error?: string }>(res, 'Failed to revoke invitation.');
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to revoke invitation.', 'error');
        return;
      }
      await loadWorkspace();
      addToast('Revoked pending invitation.', 'info');
    } catch (err: any) {
      addToast(err?.message || 'Failed to revoke invitation.', 'error');
    }
  };

  const handleRoleChange = async (memberUid: string, role: WorkspaceRole) => {
    try {
      const headers = await getApiAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/workspaces/members/${encodeURIComponent(memberUid)}/role`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ role }),
      });
      const parsed = await parseApiJson<{ error?: string }>(res, 'Failed to update role.');
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to update role.', 'error');
        return;
      }
      await loadWorkspace();
      addToast(`Updated member role to ${role}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update member role.', 'error');
    }
  };

  const handleRemoveMember = async (memberUid: string) => {
    try {
      const headers = await getApiAuthHeaders();
      const res = await fetch(`/api/workspaces/members/${encodeURIComponent(memberUid)}`, {
        method: 'DELETE',
        headers,
      });
      const parsed = await parseApiJson<{ error?: string }>(res, 'Failed to remove member.');
      if (!parsed.ok) {
        addToast(parsed.errorMessage || parsed.data?.error || 'Failed to remove member.', 'error');
        return;
      }
      await loadWorkspace();
      addToast('Removed member from workspace.', 'info');
    } catch (err: any) {
      addToast(err?.message || 'Failed to remove member.', 'error');
    }
  };

  const isAdmin = snapshot?.currentRole === 'Workspace Admin';

  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-6 flex flex-col gap-6">
      {/* Header + Workspace Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-gray-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-purple-50 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900 rounded-xl text-purple-600 dark:text-purple-400 shrink-0">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
              Team Workspaces &amp; Access Control
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                · Server-Enforced RBAC &amp; Tokenized Invitations
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
              Switch between personal and shared team workspaces. Role permissions are validated on the backend for every protected action.
            </p>
          </div>
        </div>

        {isSignedIn && snapshot && (
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <select
              aria-label="Active workspace"
              value={snapshot.activeWorkspace.workspaceId}
              onChange={(e) => loadWorkspace(e.target.value)}
              className="px-3 py-1.5 bg-gray-50 dark:bg-slate-800 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-bold text-gray-900 dark:text-white"
            >
              {snapshot.workspaces.map((ws) => (
                <option key={ws.workspaceId} value={ws.workspaceId}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => loadWorkspace()}
              disabled={isLoading}
              className="p-2 rounded-lg border border-gray-300 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              title="Refresh workspace"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {!isSignedIn ? (
        <div className="p-6 text-center text-xs text-gray-500 dark:text-slate-400 bg-gray-50 dark:bg-slate-800/40 rounded-xl border border-gray-200 dark:border-slate-700">
          Sign in with Google above to manage team workspaces, review incoming invitations, and enforce server-side RBAC roles.
        </div>
      ) : (
        <>
          {/* URL Invite Banner */}
          {pendingUrlInvite && (
            <div className="p-4 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-purple-950 dark:text-purple-200">
                <strong>Workspace Invitation Detected:</strong> Accept invite{' '}
                <code className="font-mono">{pendingUrlInvite.inviteId}</code> for signed-in account{' '}
                <span className="font-mono">{signedInEmail}</span>.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleAcceptInvite(pendingUrlInvite.inviteId, pendingUrlInvite.sig)}
                  className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
                >
                  Accept Invitation
                </button>
                <button
                  type="button"
                  onClick={() => setPendingUrlInvite(null)}
                  className="px-2.5 py-1.5 rounded-lg border border-purple-300 dark:border-purple-700 text-xs text-purple-800 dark:text-purple-300 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Incoming Invites Matched to User Email */}
          {snapshot && snapshot.incomingInvites.length > 0 && (
            <div className="border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-xl p-4 flex flex-col gap-3">
              <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                <Mail className="w-4 h-4" /> Pending Invitations for {signedInEmail} ({snapshot.incomingInvites.length})
              </div>
              {snapshot.incomingInvites.map((inv) => (
                <div
                  key={inv.inviteId}
                  className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-gray-900 dark:text-white">
                      {inv.workspaceName} · Role: {inv.role}
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-slate-400">
                      Invited by {inv.invitedByEmail}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAcceptInvite(inv.inviteId)}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    Accept &amp; Join
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Create Workspace + Invite Teammate Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <form
              onSubmit={handleCreateWorkspace}
              className="lg:col-span-4 bg-gray-50 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700 rounded-xl p-4 flex flex-col gap-3 justify-between"
            >
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-gray-700 dark:text-slate-200">
                  Create Shared Team Workspace
                </label>
                <input
                  type="text"
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  placeholder="e.g. Growth Team Q4"
                  className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-medium text-gray-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={isCreatingWs || newWorkspaceName.trim().length < 2}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> {isCreatingWs ? 'Creating...' : 'Create Workspace'}
              </button>
            </form>

            <form
              onSubmit={handleInviteMember}
              className="lg:col-span-8 bg-gray-50 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700 rounded-xl p-4 flex flex-col gap-3 justify-between"
            >
              <div className="flex flex-col sm:flex-row items-end gap-3">
                <div className="flex-1 flex flex-col gap-1 w-full">
                  <label className="text-xs font-bold text-gray-700 dark:text-slate-200">
                    Invite Teammate to {snapshot?.activeWorkspace.name || 'Workspace'}
                  </label>
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    disabled={!isAdmin}
                    placeholder="colleague@yourcompany.com"
                    className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-medium text-gray-900 dark:text-white disabled:opacity-60"
                  />
                </div>

                <div className="w-full sm:w-52 flex flex-col gap-1">
                  <label className="text-xs font-bold text-gray-700 dark:text-slate-200">Assigned RBAC Role</label>
                  <select
                    value={inviteRole}
                    disabled={!isAdmin}
                    onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                    className="px-3 py-2 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg text-xs font-bold text-gray-900 dark:text-white disabled:opacity-60"
                  >
                    <option value="SDR / Campaign Specialist">SDR / Campaign Specialist</option>
                    <option value="Copywriter">Copywriter</option>
                    <option value="Workspace Admin">Workspace Admin</option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={!isAdmin || isSendingInvite}
                  className="w-full sm:w-auto px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  {isSendingInvite ? 'Inviting...' : 'Send Invite'}
                </button>
              </div>
              {!isAdmin && snapshot && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Your role in this workspace is <strong>{snapshot.currentRole}</strong>. Only Workspace Admins can invite or manage members.
                </p>
              )}
            </form>
          </div>

          {lastCreatedInviteLink && (
            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Invite ready for {lastCreatedInviteLink.email} (
                  {lastCreatedInviteLink.emailSent ? 'Sent via SMTP' : 'Share invite link below'})
                </div>
                <div className="text-[11px] font-mono text-gray-600 dark:text-slate-300 truncate mt-0.5">
                  {lastCreatedInviteLink.url}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(lastCreatedInviteLink.url);
                  addToast('Copied workspace invitation link to clipboard.', 'success');
                }}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Invite Link
              </button>
            </div>
          )}

          {/* Active Members Table */}
          {snapshot && (
            <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="bg-gray-50 dark:bg-slate-800/60 px-4 py-2.5 border-b border-gray-200 dark:border-slate-800 text-xs font-extrabold uppercase text-gray-700 dark:text-slate-200 flex items-center justify-between">
                <span>
                  Workspace Members — {snapshot.activeWorkspace.name} ({snapshot.members.length})
                </span>
                <span>Role &amp; Access</span>
              </div>

              <div className="divide-y divide-gray-100 dark:divide-slate-800">
                {snapshot.members.map((member) => {
                  const isOwner = member.userId === snapshot.activeWorkspace.ownerUid;
                  return (
                    <div
                      key={member.userId}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 bg-purple-50 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900 text-purple-600 dark:text-purple-400 rounded-lg shrink-0">
                          <Shield className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
                            <span className="truncate">{member.name || member.email}</span>
                            {isOwner && (
                              <span className="text-[10px] font-bold uppercase bg-purple-100 dark:bg-purple-950/50 text-purple-800 dark:text-purple-300 px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800">
                                Owner
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-slate-400 font-mono truncate">
                            {member.email}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {isAdmin && !isOwner ? (
                          <select
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            onChange={(e) =>
                              handleRoleChange(member.userId, e.target.value as WorkspaceRole)
                            }
                            className="px-2.5 py-1 rounded border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-gray-800 dark:text-slate-200"
                          >
                            <option value="Workspace Admin">Workspace Admin</option>
                            <option value="SDR / Campaign Specialist">SDR / Campaign Specialist</option>
                            <option value="Copywriter">Copywriter</option>
                          </select>
                        ) : (
                          <span className="text-xs font-semibold text-purple-900 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 px-2.5 py-1 rounded border border-purple-100 dark:border-purple-900">
                            {member.role}
                          </span>
                        )}

                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded border bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                          Active
                        </span>

                        {isAdmin && !isOwner && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(member.userId)}
                            className="p-1 text-gray-400 hover:text-red-600 transition-colors cursor-pointer"
                            title="Remove workspace member"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Outgoing Pending Invites */}
          {snapshot && snapshot.outgoingInvites.length > 0 && (
            <div className="border border-gray-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="bg-gray-50 dark:bg-slate-800/60 px-4 py-2.5 border-b border-gray-200 dark:border-slate-800 text-xs font-extrabold uppercase text-gray-700 dark:text-slate-200">
                Outgoing Invitations ({snapshot.outgoingInvites.length})
              </div>
              <div className="divide-y divide-gray-100 dark:divide-slate-800">
                {snapshot.outgoingInvites.map((inv) => (
                  <div key={inv.inviteId} className="p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-gray-900 dark:text-white">
                        {inv.email}
                      </span>{' '}
                      <span className="text-gray-500 dark:text-slate-400">
                        · {inv.role} · {inv.workspaceName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded border bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800">
                        {inv.status}
                      </span>
                      {isAdmin && inv.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv.inviteId)}
                          className="p-1 text-gray-400 hover:text-red-600 cursor-pointer"
                          title="Revoke invitation"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* RBAC Permissions Matrix Reference */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11.5px]">
            <div className="p-3 rounded-lg border border-gray-200 dark:border-slate-800 bg-gray-50/70 dark:bg-slate-800/30">
              <div className="font-bold text-gray-900 dark:text-white">Workspace Admin</div>
              <p className="text-gray-500 dark:text-slate-400 mt-0.5">
                Full control: send/schedule campaigns, bulk-clear bounces, configure CRM webhooks, and invite or manage team roles.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-gray-200 dark:border-slate-800 bg-gray-50/70 dark:bg-slate-800/30">
              <div className="font-bold text-gray-900 dark:text-white">SDR / Campaign Specialist</div>
              <p className="text-gray-500 dark:text-slate-400 mt-0.5">
                Can launch &amp; schedule campaigns, manage individual suppressions, sync CRM deals, and run follow-up jobs.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-gray-200 dark:border-slate-800 bg-gray-50/70 dark:bg-slate-800/30">
              <div className="font-bold text-gray-900 dark:text-white">Copywriter</div>
              <p className="text-gray-500 dark:text-slate-400 mt-0.5">
                Can draft AI outreach &amp; view analytics, while campaign dispatch, CRM settings, and admin actions return 403.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
