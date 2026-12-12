import React, { useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  Camera,
  Mail,
  BarChart3,
  Settings,
  Send,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Lock,
} from 'lucide-react';
import { WORKSPACES, WorkspaceId, WorkspaceMeta } from './workspaces';

interface SidebarNavigationProps {
  activeWorkspace: WorkspaceId;
  onNavigate: (id: WorkspaceId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  contactsCount: number;
  protectedOptOutCount: number;
  historyCount: number;
  campaignActive: boolean;
  campaignPaused: boolean;
  waitingToStart: boolean;
  isDraftComplete: boolean;
  hasDraftContent: boolean;
  onOpenIvoragraphicaModal: () => void;
}

function getWorkspaceIcon(id: WorkspaceId) {
  switch (id) {
    case 'overview':
      return <LayoutDashboard className="w-[18px] h-[18px] shrink-0" />;
    case 'contacts':
      return <Users className="w-[18px] h-[18px] shrink-0" />;
    case 'studio':
      return <Camera className="w-[18px] h-[18px] shrink-0" />;
    case 'inbox':
      return <Mail className="w-[18px] h-[18px] shrink-0" />;
    case 'analytics':
      return <BarChart3 className="w-[18px] h-[18px] shrink-0" />;
    case 'settings':
      return <Settings className="w-[18px] h-[18px] shrink-0" />;
  }
}

export const SidebarNavigation: React.FC<SidebarNavigationProps> = ({
  activeWorkspace,
  onNavigate,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  contactsCount,
  protectedOptOutCount,
  historyCount,
  campaignActive,
  campaignPaused,
  waitingToStart,
  isDraftComplete,
  hasDraftContent,
  onOpenIvoragraphicaModal,
}) => {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const primaryWorkspaces = WORKSPACES.filter((w) => w.section === 'primary');
  const secondaryWorkspaces = WORKSPACES.filter((w) => w.section === 'secondary');

  const getBadgeText = (ws: WorkspaceMeta): string | null => {
    if (ws.id === 'contacts' && contactsCount > 0) return String(contactsCount);
    if (ws.id === 'studio') {
      if (waitingToStart) return 'Scheduled';
      if (campaignActive) return campaignPaused ? 'Paused' : 'Sending';
    }
    if (ws.id === 'analytics' && historyCount > 0) return String(historyCount);
    return null;
  };

  const renderNavItem = (ws: WorkspaceMeta, isCollapsed: boolean) => {
    const isActive = activeWorkspace === ws.id;
    const badge = getBadgeText(ws);

    return (
      <button
        key={ws.id}
        type="button"
        aria-current={isActive ? 'page' : undefined}
        title={isCollapsed ? ws.label : undefined}
        onClick={() => {
          onNavigate(ws.id);
          onCloseMobile();
        }}
        className={`relative w-full flex items-center ${
          isCollapsed ? 'justify-center px-2' : 'justify-between px-3'
        } h-10 rounded-[var(--radius-sm)] text-[13.5px] font-medium transition-colors cursor-pointer focus-ring ${
          isActive
            ? 'bg-[var(--brand-soft)] text-[var(--brand-text)] font-semibold'
            : ws.isCore
            ? 'text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
        }`}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[var(--brand)]"
          />
        )}

        <span className={`flex items-center gap-2.5 min-w-0 ${isCollapsed ? '' : 'flex-1'}`}>
          <span className={isActive || ws.isCore ? 'text-[var(--brand)]' : ''}>
            {getWorkspaceIcon(ws.id)}
          </span>
          {!isCollapsed && <span className="truncate whitespace-nowrap">{ws.label}</span>}
        </span>

        {!isCollapsed && badge && (
          <span
            className={`ml-2 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold tabular-nums shrink-0 ${
              ws.id === 'studio' && campaignActive
                ? campaignPaused
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--brand)] text-white'
                : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border border-[var(--border)]'
            }`}
          >
            {badge}
          </span>
        )}
      </button>
    );
  };

  const renderSidebarBody = (isCollapsed: boolean, isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full justify-between bg-[var(--surface)] border-r border-[var(--border)] select-none">
      <div className="flex flex-col gap-5 p-3">
        {/* Brand Header */}
        <div
          className={`flex items-center ${
            isCollapsed ? 'justify-center' : 'justify-between'
          } gap-2 px-1.5 h-10`}
        >
          <button
            type="button"
            onClick={() => {
              onNavigate('overview');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer focus-ring rounded-md"
            title="BulkMail Pro — Overview"
          >
            <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--brand)] text-white flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" />
            </div>
            {!isCollapsed && (
              <div className="min-w-0 text-left">
                <div className="text-[14px] font-bold tracking-tight text-[var(--text-primary)] truncate leading-tight">
                  BulkMail Pro
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] truncate leading-tight">
                  Cold Email Automator
                </div>
              </div>
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="w-9 h-9 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer focus-ring"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            !isCollapsed && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="w-8 h-8 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer focus-ring shrink-0"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {isCollapsed && !isMobileDrawer && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="w-full h-9 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-muted)] cursor-pointer focus-ring"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {/* Primary Workspaces */}
        <nav aria-label="Primary workspaces" className="flex flex-col gap-1">
          {!isCollapsed && (
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Workspaces
            </div>
          )}
          {primaryWorkspaces.map((ws) => renderNavItem(ws, isCollapsed))}
        </nav>

        {/* Secondary Workspaces */}
        <div className="pt-3 border-t border-[var(--border)] flex flex-col gap-1">
          {!isCollapsed && (
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Workspace
            </div>
          )}
          {secondaryWorkspaces.map((ws) => renderNavItem(ws, isCollapsed))}
        </div>

        {/* Studio AI Modal Launcher */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => {
              onOpenIvoragraphicaModal();
              onCloseMobile();
            }}
            title="Open Ivoragraphica AI Personalizer"
            className={`w-full h-10 rounded-[var(--radius-sm)] bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors focus-ring ${
              isCollapsed ? 'px-2' : 'px-3'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" />
            {!isCollapsed && <span className="truncate whitespace-nowrap">Ivoragraphica AI</span>}
          </button>
        </div>
      </div>

      {/* Footer Readiness Summary */}
      {!isCollapsed && (
        <div className="p-4 border-t border-[var(--border)] flex flex-col gap-2 text-[12px]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Pre-Flight Summary
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-secondary)]">Eligible contacts</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
              {contactsCount}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-secondary)] flex items-center gap-1">
              <Lock className="w-3 h-3 text-[var(--warning)]" /> Opt-outs
            </span>
            <span className="font-mono font-semibold tabular-nums text-[var(--warning-text)]">
              {protectedOptOutCount}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-secondary)]">Draft status</span>
            <span
              className={`font-semibold ${
                isDraftComplete
                  ? 'text-[var(--success-text)]'
                  : hasDraftContent
                  ? 'text-[var(--warning-text)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {isDraftComplete ? 'Ready' : hasDraftContent ? 'Unresolved tokens' : 'Empty'}
            </span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside
        aria-label="Workspace navigation"
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        {renderSidebarBody(collapsed, false)}
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            aria-label="Mobile workspace navigation"
            className="relative z-10 w-[272px] max-w-[85vw] h-full shadow-[var(--shadow-md)]"
          >
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
