import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  CheckSquare,
  History,
  LogOut,
  Plus,
  Settings,
  Tag,
  UserRound,
} from 'lucide-react';
import type {
  DayProgressSummary,
  SyncStatus,
  TaskWithCompletion,
} from '../../shared/models/types.ts';
import type { AuthenticatedAccount } from '../hooks/useFirebaseAuth.ts';
import { formatDisplayDate } from '../../shared/utilities/progressLogic.ts';
import { isTauriDesktop, startDesktopWidgetDrag } from '../services/desktopBridge.ts';

export type WidgetMenuView =
  | 'today'
  | 'history'
  | 'analytics'
  | 'categories'
  | 'settings';

interface CompactWidgetProps {
  selectedDateKey: string;
  progress: DayProgressSummary;
  tasks: TaskWithCompletion[];
  account: AuthenticatedAccount | null;
  isAuthBusy: boolean;
  syncStatus: SyncStatus;
  onToggleTask: (taskId: string) => void;
  onAddTask: () => void;
  onOpenView: (view: WidgetMenuView) => void;
  onSignInWithGoogle: () => void;
  onSignOut: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function CompactWidget({
  selectedDateKey,
  progress,
  tasks,
  account,
  isAuthBusy,
  syncStatus,
  onToggleTask,
  onAddTask,
  onOpenView,
  onSignInWithGoogle,
  onSignOut,
}: CompactWidgetProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [account?.avatarUrl]);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const hasTasks = tasks.length > 0;
  const syncLabel =
    syncStatus === 'syncing'
      ? 'Syncing'
      : syncStatus === 'offline_pending'
        ? 'Offline'
        : 'Synced';

  const handleSelectView = (view: WidgetMenuView) => {
    setMenuOpen(false);
    onOpenView(view);
  };

  const handleAccountAction = () => {
    setMenuOpen(false);
    if (account) {
      onOpenView('settings');
    } else {
      onSignInWithGoogle();
    }
  };

  const handleSignOutClick = () => {
    setMenuOpen(false);
    onSignOut();
  };

  const menuItems: {
    view: WidgetMenuView;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { view: 'today', label: 'Full board', Icon: CheckSquare },
    { view: 'history', label: 'History', Icon: History },
    { view: 'analytics', label: 'Analytics', Icon: BarChart3 },
    { view: 'categories', label: 'Categories', Icon: Tag },
    { view: 'settings', label: 'Settings', Icon: Settings },
  ];

  const isDesktop = isTauriDesktop();

  const handleDragPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    void startDesktopWidgetDrag();
  };

  return (
    <div
      className={`min-h-screen w-full flex items-start bg-transparent ${
        isDesktop ? 'justify-stretch px-3.5 pt-1.5 pb-3.5' : 'justify-end p-5 sm:p-8'
      }`}
    >
      <section
        aria-label="X Tracker daily widget"
        className={`w-full widget-surface rainmeter-text select-none rounded-2xl px-4 pt-2 pb-4 ${
          isDesktop ? 'max-w-full' : 'max-w-[332px]'
        }`}
      >
        {/* Minimal centered native drag handle */}
        <div
          role="presentation"
          aria-label="Drag to move X Tracker"
          title={isDesktop ? 'Drag to move widget' : 'Widget drag handle'}
          onPointerDown={isDesktop ? handleDragPointerDown : undefined}
          className={`group flex justify-center items-center py-1.5 -mt-0.5 mb-1 touch-none select-none ${
            isDesktop ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
          }`}
        >
          <span
            aria-hidden="true"
            className="h-1 w-10 rounded-full bg-slate-900/20 dark:bg-white/25 group-hover:bg-slate-900/40 dark:group-hover:bg-white/45 transition-colors"
          />
        </div>

        {/* Minimal header: Date + progress summary + quick add (+) + menu */}
        <header className="flex items-center justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h1 className="font-display text-[17px] font-semibold leading-tight tracking-tight text-primary-ink truncate">
              {formatDisplayDate(selectedDateKey)}
            </h1>
            {hasTasks && (
              <p className="mt-1 flex items-center gap-1.5 text-xs leading-none">
                <span className="font-mono-tabular font-semibold text-accent-ink">
                  {progress.percentage}%
                </span>
                <span aria-hidden="true" className="text-muted-ink">
                  ·
                </span>
                <span className="text-secondary-ink tabular-nums">
                  {progress.completed_count} of {progress.total_count} done
                </span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onAddTask}
              aria-label="Add task"
              title="Add task"
              className="btn-icon-circle h-8 w-8"
            >
              <Plus className="h-4 w-4 stroke-[2.2]" />
            </button>

            <div ref={menuContainerRef} className="relative">
              <button
                ref={menuButtonRef}
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Open menu"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                title="Menu"
                className="btn-icon-circle h-8 w-8"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="X Tracker menu"
                  className="absolute right-0 mt-2 w-60 rounded-xl widget-popover p-1.5 z-40 [text-shadow:none]"
                >
                  {/* Account summary */}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isAuthBusy}
                    onClick={handleAccountAction}
                    className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] disabled:opacity-60 transition-colors ui-focus"
                  >
                    {account ? (
                      <>
                        {account.avatarUrl && !avatarFailed ? (
                          <img
                            src={account.avatarUrl}
                            alt={account.name}
                            referrerPolicy="no-referrer"
                            onError={() => setAvatarFailed(true)}
                            className="h-8 w-8 rounded-full object-cover shrink-0 border border-[var(--glass-border)]"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="h-8 w-8 rounded-full shrink-0 flex items-center justify-center bg-[var(--accent-soft)] text-accent-ink font-display text-xs font-semibold"
                          >
                            {getInitials(account.name)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-primary-ink truncate">
                            {account.name}
                          </p>
                          <p className="text-[11px] text-muted-ink truncate">
                            {account.email || syncLabel}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-medium shrink-0 whitespace-nowrap ${
                            syncStatus === 'synced' ? 'text-accent-ink' : 'text-muted-ink'
                          }`}
                        >
                          {syncLabel}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="h-8 w-8 rounded-full shrink-0 flex items-center justify-center bg-[var(--surface-subtle)] text-secondary-ink">
                          <UserRound className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-primary-ink truncate">
                            Sign in
                          </p>
                          <p className="text-[11px] text-muted-ink truncate">
                            {isAuthBusy ? 'Connecting…' : 'Continue with Google'}
                          </p>
                        </div>
                      </>
                    )}
                  </button>

                  <div role="separator" className="my-1.5 border-t glass-hairline" />

                  {/* Views */}
                  <div className="space-y-0.5">
                    {menuItems.map(({ view, label, Icon }) => (
                      <button
                        key={view}
                        type="button"
                        role="menuitem"
                        onClick={() => handleSelectView(view)}
                        className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-secondary-ink hover:text-primary-ink hover:bg-[var(--surface-hover)] transition-colors whitespace-nowrap ui-focus"
                      >
                        <Icon className="h-4 w-4 shrink-0 text-muted-ink" />
                        <span className="truncate">{label}</span>
                      </button>
                    ))}
                  </div>

                  {account && (
                    <>
                      <div role="separator" className="my-1.5 border-t glass-hairline" />
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isAuthBusy}
                        onClick={handleSignOutClick}
                        className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-secondary-ink hover:text-primary-ink hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors whitespace-nowrap ui-focus"
                      >
                        <LogOut className="h-4 w-4 shrink-0 text-muted-ink" />
                        <span>{isAuthBusy ? 'Signing out…' : 'Sign out'}</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Clean thin progress bar */}
        {hasTasks && (
          <div
            role="progressbar"
            aria-label="Daily completion progress"
            aria-valuenow={progress.percentage}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--control-border)] mb-3.5"
          >
            <div
              className="h-full w-full rounded-full bg-[var(--accent)] transition-transform duration-200 ease-out origin-left"
              style={{
                transform: `scaleX(${Math.min(100, Math.max(0, progress.percentage)) / 100})`,
              }}
            />
          </div>
        )}

        {/* Today's task list */}
        {!hasTasks ? (
          <div className="pt-2 pb-1 space-y-2.5 border-t glass-hairline">
            <div className="pt-2">
              <p className="text-[13px] font-medium text-primary-ink">
                No tasks for today
              </p>
              <p className="mt-0.5 text-xs text-muted-ink">
                Add a task to start tracking your day.
              </p>
            </div>
            <button
              type="button"
              onClick={onAddTask}
              className="btn-secondary text-xs py-1.5 px-3 [text-shadow:none]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add task
            </button>
          </div>
        ) : (
          <ul
            aria-label="Today's tasks"
            className="space-y-0.5 max-h-[65vh] overflow-y-auto glass-scroll -mx-1.5 px-1.5"
          >
            {tasks.map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={task.is_completed}
                  onClick={() => onToggleTask(task.id)}
                  title={task.title}
                  className="group w-full min-h-[38px] flex items-center gap-3 py-2 px-1.5 text-left rounded-lg hover:bg-[var(--surface-subtle)] active:scale-[0.995] transition-all duration-150 ui-focus"
                >
                  <span
                    className={`ui-checkbox h-[18px] w-[18px] ${
                      task.is_completed ? 'ui-checkbox-checked' : 'ui-checkbox-unchecked'
                    }`}
                  >
                    {task.is_completed && <Check className="h-3 w-3 stroke-[3]" />}
                  </span>
                  <span
                    className={`flex-1 min-w-0 text-[14px] leading-snug truncate transition-colors duration-150 ${
                      task.is_completed
                        ? 'text-muted-ink line-through'
                        : 'text-primary-ink font-medium'
                    }`}
                  >
                    {task.title}
                  </span>
                  {!task.is_completed && task.priority === 'high' && (
                    <span className="text-[11px] font-medium text-warning-ink shrink-0">
                      High
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
