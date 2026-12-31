import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Minimize2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { TaskWithCompletion } from '../shared/models/types.ts';
import {
  formatDisplayDate,
  formatWeekdayShort,
  getGreeting,
} from '../shared/utilities/progressLogic.ts';
import { useDailyProgress } from './hooks/useDailyProgress.ts';
import { useFirebaseAuth } from './hooks/useFirebaseAuth.ts';
import { getBackdropOption } from './services/backdrops.ts';
import { ProgressBar, ProgressRing } from './components/ProgressRing.tsx';
import { TaskRow } from './components/TaskRow.tsx';
import { TaskModal } from './components/TaskModal.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { CategoriesView } from './components/CategoriesView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { CompactWidget, type WidgetMenuView } from './components/CompactWidget.tsx';
import {
  isTauriDesktop,
  listenDesktopEvent,
  startDesktopWidgetDrag,
} from './services/desktopBridge.ts';

type ActiveTab = WidgetMenuView;
type TaskFilter = 'all' | 'remaining' | 'completed';

export default function App() {
  const auth = useFirebaseAuth();
  const dp = useDailyProgress({
    userId: auth.account?.id ?? null,
    authReady: auth.authReady,
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [editingTask, setEditingTask] = useState<TaskWithCompletion | null>(null);

  const [viewMode, setViewMode] = useState<'compact' | 'expanded'>('compact');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  const isTauriRuntime = useMemo(() => isTauriDesktop(), []);

  const backdrop = getBackdropOption(dp.preferences.backdrop);

  React.useEffect(() => {
    setImageFailed(false);
  }, [backdrop.imageUrl]);

  React.useEffect(() => {
    if (!isTauriRuntime) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listenDesktopEvent('xtracker://open-add-task', () => {
      if (!active) return;
      setViewMode('compact');
      setModalMode('create');
      setEditingTask(null);
      setModalOpen(true);
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [isTauriRuntime]);

  const greeting = useMemo(
    () => getGreeting(new Date(), dp.preferences.timezone),
    [dp.preferences.timezone],
  );

  const filteredTasks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return dp.tasksForSelectedDate.filter((task) => {
      if (filter === 'remaining' && task.is_completed) return false;
      if (filter === 'completed' && !task.is_completed) return false;
      if (query && !task.title.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [dp.tasksForSelectedDate, filter, searchQuery]);

  const hasTasksToday = dp.tasksForSelectedDate.length > 0;
  const isViewingToday = dp.selectedDateKey === dp.todayDateKey;

  const syncStatusLabel =
    dp.syncStatus === 'syncing'
      ? 'Syncing'
      : dp.syncStatus === 'offline_pending'
        ? dp.effectiveOnline
          ? `${dp.syncQueue.length} change${dp.syncQueue.length === 1 ? '' : 's'} queued`
          : `Offline · ${dp.syncQueue.length} pending`
        : auth.account
          ? 'Synced'
          : 'Saved locally';

  const openCreateModal = () => {
    setModalMode('create');
    setEditingTask(null);
    setModalOpen(true);
  };

  const openEditModal = (task: TaskWithCompletion) => {
    setModalMode('edit');
    setEditingTask(task);
    setModalOpen(true);
  };

  const handleQuickAdd = (event: React.FormEvent) => {
    event.preventDefault();
    const res = dp.addTask({
      title: quickTitle,
      category: 'Personal',
      priority: 'medium',
      is_recurring: true,
      target_date: null,
    });
    if (!res.ok) {
      setQuickError(res.error ?? 'Could not add task.');
      return;
    }
    setQuickTitle('');
    setQuickError(null);
  };

  const handleDragStart = (taskId: string) => {
    setDraggedTaskId(taskId);
  };

  const handleDragOver = (
    event: React.DragEvent<HTMLLIElement>,
    targetId: string,
  ) => {
    event.preventDefault();
    if (targetId !== dropTargetId) {
      setDropTargetId(targetId);
    }
  };

  const handleDrop = (
    event: React.DragEvent<HTMLLIElement>,
    targetId: string,
  ) => {
    event.preventDefault();
    if (draggedTaskId && draggedTaskId !== targetId) {
      dp.reorderTasks(draggedTaskId, targetId);
    }
    setDraggedTaskId(null);
    setDropTargetId(null);
  };

  const handleDragEnd = () => {
    setDraggedTaskId(null);
    setDropTargetId(null);
  };

  const handleInspectDate = (dateKey: string) => {
    dp.setSelectedDateKey(dateKey);
    setActiveTab('today');
    setViewMode('expanded');
  };

  const recent7 = dp.history14Days.slice(-7);
  const isCompact = viewMode === 'compact';

  return (
    <div
      className={`relative min-h-screen w-full overflow-x-hidden transition-colors duration-200 text-primary-ink ${
        isTauriRuntime ? 'bg-transparent' : ''
      }`}
      style={isTauriRuntime ? undefined : { backgroundImage: backdrop.fallbackGradient }}
    >
      {/* In browser preview only, show wallpaper behind the transparent widget.
          Inside Tauri on Windows, nothing renders behind the widget so the real OS wallpaper shows through. */}
      {!isTauriRuntime && backdrop.imageUrl && !imageFailed && (
        <img
          src={backdrop.imageUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="fixed inset-0 h-full w-full object-cover select-none pointer-events-none"
        />
      )}

      {/* Subtle scrim only for the expanded web board */}
      {!isTauriRuntime && !isCompact && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none transition-colors duration-200 bg-white/40 dark:bg-[#090d10]/38"
        />
      )}

      {/* Application Shell */}
      <div className="relative z-10 min-h-screen flex flex-col">
        {isCompact ? (
          <main className="flex-1 w-full bg-transparent">
            <CompactWidget
              selectedDateKey={dp.selectedDateKey}
              progress={dp.selectedDayProgress}
              tasks={dp.tasksForSelectedDate}
              account={auth.account}
              isAuthBusy={auth.isBusy}
              syncStatus={dp.syncStatus}
              onToggleTask={dp.toggleTaskCompletion}
              onAddTask={openCreateModal}
              onOpenView={(view) => {
                setActiveTab(view);
                setViewMode('expanded');
              }}
              onSignInWithGoogle={auth.signInWithGoogle}
              onSignOut={auth.signOut}
            />
          </main>
        ) : (
          <>
            {/* Expanded Board Top Bar */}
            <header
              className={`w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-6 ${
                isTauriRuntime ? 'pt-1 pb-1' : 'pt-3 sm:pt-0 sm:h-16'
              }`}
            >
              {isTauriRuntime && (
                <div
                  role="presentation"
                  aria-label="Drag to move X Tracker"
                  title="Drag to move widget"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    void startDesktopWidgetDrag();
                  }}
                  className="group flex justify-center items-center py-1.5 cursor-grab active:cursor-grabbing touch-none select-none"
                >
                  <span
                    aria-hidden="true"
                    className="h-1 w-10 rounded-full bg-slate-900/20 dark:bg-white/25 group-hover:bg-slate-900/40 dark:group-hover:bg-white/45 transition-colors"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('today')}
                  className="font-display text-[17px] font-semibold tracking-tight text-primary-ink whitespace-nowrap shrink-0 rounded ui-focus"
                >
                  X Tracker
                </button>

                <button
                  type="button"
                  onClick={() => setViewMode('compact')}
                  aria-label="Back to widget"
                  title="Back to compact widget"
                  className="sm:hidden btn-secondary text-xs py-1.5 px-3"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>Widget</span>
                </button>
              </div>

              <nav
                aria-label="Primary navigation"
                className="flex items-center gap-5 sm:gap-6 text-sm font-medium overflow-x-auto glass-scroll pb-1.5 sm:pb-0"
              >
                {(
                  [
                    { id: 'today', label: 'Today' },
                    { id: 'history', label: 'History' },
                    { id: 'analytics', label: 'Analytics' },
                    { id: 'categories', label: 'Categories' },
                    { id: 'settings', label: 'Settings' },
                  ] as const
                ).map((item) => {
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setActiveTab(item.id)}
                      className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 rounded-sm ui-focus ${
                        active
                          ? 'text-primary-ink border-[var(--accent)]'
                          : 'text-muted-ink border-transparent hover:text-primary-ink'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setViewMode('compact')}
                  aria-label="Back to widget"
                  title="Back to compact widget"
                  className="hidden sm:inline-flex btn-secondary text-xs py-1.5 px-3 shrink-0"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>Widget</span>
                </button>
              </nav>
            </header>

            <main className={`flex-1 w-full ${isTauriRuntime ? 'pb-4' : 'pb-10'}`}>
              <div
                className={`w-full max-w-6xl mx-auto ${
                  isTauriRuntime ? 'px-3 pt-1' : 'px-4 sm:px-6 lg:px-8 pt-2 sm:pt-4'
                }`}
              >
                <div
                  className={`glass-panel rounded-3xl ${
                    isTauriRuntime ? 'p-4' : 'p-5 sm:p-8 lg:p-10'
                  }`}
                >
                  {activeTab === 'today' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
                      {/* Primary Checklist Column */}
                      <section
                        aria-label="Daily checklist"
                        className={`${hasTasksToday ? 'lg:col-span-8' : 'lg:col-span-12'} min-w-0`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b glass-hairline">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs text-muted-ink">
                              <span>{greeting}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  dp.syncStatus === 'synced' && auth.account
                                    ? 'text-accent-ink font-medium'
                                    : ''
                                }
                              >
                                {syncStatusLabel}
                              </span>
                            </div>
                            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-primary-ink text-balance">
                              {formatDisplayDate(dp.selectedDateKey)}
                            </h1>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="flex items-center gap-0.5 mr-1">
                              <button
                                type="button"
                                onClick={() => dp.goToRelativeDay(-1)}
                                aria-label="Previous day"
                                title="Previous day"
                                className="btn-icon h-9 w-9"
                              >
                                <ChevronLeft className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={dp.goToToday}
                                disabled={isViewingToday}
                                title={isViewingToday ? 'Viewing today' : 'Jump to today'}
                                className={`px-2.5 h-9 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ui-focus ${
                                  isViewingToday
                                    ? 'text-muted-ink/60 cursor-default'
                                    : 'text-accent-ink hover:bg-[var(--accent-soft)] cursor-pointer'
                                }`}
                              >
                                Today
                              </button>
                              <button
                                type="button"
                                onClick={() => dp.goToRelativeDay(1)}
                                aria-label="Next day"
                                title="Next day"
                                className="btn-icon h-9 w-9"
                              >
                                <ChevronRight className="h-4 w-4" />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={openCreateModal}
                              aria-label="Add task"
                              title="Add task"
                              className="btn-icon-circle h-9 w-9"
                            >
                              <Plus className="h-4 w-4 stroke-[2.2]" />
                            </button>
                          </div>
                        </div>

                        {!hasTasksToday ? (
                          <div className="py-16 text-center space-y-4">
                            <div className="space-y-1.5">
                              <p className="font-display text-lg font-semibold text-primary-ink">
                                No tasks for this day
                              </p>
                              <p className="text-sm text-muted-ink">
                                Add your first task to start tracking your daily progress.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={openCreateModal}
                              className="btn-primary"
                            >
                              <Plus className="h-4 w-4" />
                              Add task
                            </button>
                          </div>
                        ) : (
                          <>
                            {/* Filter bar & Search */}
                            <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                              <div
                                role="tablist"
                                aria-label="Filter tasks"
                                className="ui-segmented"
                              >
                                {(
                                  [
                                    {
                                      id: 'all',
                                      label: `All (${dp.selectedDayProgress.total_count})`,
                                    },
                                    {
                                      id: 'remaining',
                                      label: `Left (${dp.selectedDayProgress.remaining_count})`,
                                    },
                                    {
                                      id: 'completed',
                                      label: `Done (${dp.selectedDayProgress.completed_count})`,
                                    },
                                  ] as const
                                ).map((tab) => (
                                  <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={filter === tab.id}
                                    onClick={() => setFilter(tab.id)}
                                    className="ui-segmented-item tabular-nums"
                                  >
                                    {tab.label}
                                  </button>
                                ))}
                              </div>

                              <div className="relative flex-1 min-w-[160px] max-w-[240px]">
                                <Search
                                  className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-ink pointer-events-none"
                                  aria-hidden="true"
                                />
                                <input
                                  type="search"
                                  value={searchQuery}
                                  onChange={(e) => setSearchQuery(e.target.value)}
                                  placeholder="Search tasks"
                                  aria-label="Search tasks by title"
                                  className="ui-input pl-8 pr-3 py-1.5 text-xs"
                                />
                              </div>
                            </div>

                            {/* Checklist */}
                            {filteredTasks.length === 0 ? (
                              <div className="py-12 text-center border-t border-b glass-hairline space-y-2">
                                <p className="text-sm font-medium text-primary-ink">
                                  No tasks match your filter
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFilter('all');
                                    setSearchQuery('');
                                  }}
                                  className="btn-ghost text-xs text-accent-ink"
                                >
                                  Clear filters
                                </button>
                              </div>
                            ) : (
                              <ul className="border-t glass-hairline" aria-label="Tasks list">
                                {filteredTasks.map((task, idx) => (
                                  <TaskRow
                                    key={task.id}
                                    task={task}
                                    index={idx}
                                    total={filteredTasks.length}
                                    isDragging={draggedTaskId === task.id}
                                    isDropTarget={
                                      dropTargetId === task.id && draggedTaskId !== task.id
                                    }
                                    onToggle={dp.toggleTaskCompletion}
                                    onEdit={openEditModal}
                                    onDelete={dp.deleteTask}
                                    onMoveStep={dp.moveTaskStep}
                                    onDragStart={handleDragStart}
                                    onDragOver={handleDragOver}
                                    onDrop={handleDrop}
                                    onDragEnd={handleDragEnd}
                                  />
                                ))}
                              </ul>
                            )}

                            {/* Inline Quick-Add Input */}
                            <form
                              onSubmit={handleQuickAdd}
                              className="mt-5 flex items-center gap-2"
                              aria-label="Quick add daily task"
                            >
                              <input
                                type="text"
                                value={quickTitle}
                                onChange={(e) => {
                                  setQuickTitle(e.target.value);
                                  if (quickError) setQuickError(null);
                                }}
                                placeholder="Add a daily task and press Enter"
                                className="ui-input flex-1 min-w-0 px-3.5 py-2.5"
                              />
                              <button
                                type="submit"
                                disabled={quickTitle.trim().length === 0}
                                className="btn-primary py-2.5 px-4 shrink-0"
                              >
                                Add
                              </button>
                            </form>
                            {quickError && (
                              <p className="mt-1.5 text-xs text-danger-ink" role="alert">
                                {quickError}
                              </p>
                            )}
                          </>
                        )}
                      </section>

                      {/* Secondary Summary Rail */}
                      {hasTasksToday && (
                        <aside
                          aria-label="Progress summary"
                          className="lg:col-span-4 lg:pl-8 lg:border-l glass-hairline space-y-6 pt-6 lg:pt-0 border-t lg:border-t-0"
                        >
                          <div className="flex items-center gap-5">
                            <ProgressRing
                              percentage={dp.selectedDayProgress.percentage}
                              size={104}
                              strokeWidth={7}
                            />
                            <div className="space-y-2.5 min-w-0 flex-1">
                              <div>
                                <p className="text-xs text-muted-ink">Completed</p>
                                <p className="font-mono-tabular text-xl font-semibold text-primary-ink">
                                  {dp.selectedDayProgress.completed_count}{' '}
                                  <span className="text-xs font-normal text-muted-ink">
                                    of {dp.selectedDayProgress.total_count}
                                  </span>
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-muted-ink">Remaining</p>
                                <p className="font-mono-tabular text-base font-medium text-secondary-ink">
                                  {dp.selectedDayProgress.remaining_count}
                                </p>
                              </div>
                            </div>
                          </div>

                          <ProgressBar percentage={dp.selectedDayProgress.percentage} />

                          <div className="grid grid-cols-2 gap-4 pt-5 border-t glass-hairline">
                            <div>
                              <p className="text-xs text-muted-ink">Current streak</p>
                              <p className="mt-1 font-mono-tabular text-2xl font-semibold text-primary-ink">
                                {dp.streaks.current_streak}
                                <span className="ml-1 text-xs font-normal text-muted-ink">
                                  d
                                </span>
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-ink">Longest streak</p>
                              <p className="mt-1 font-mono-tabular text-2xl font-semibold text-primary-ink">
                                {dp.streaks.longest_streak}
                                <span className="ml-1 text-xs font-normal text-muted-ink">
                                  d
                                </span>
                              </p>
                            </div>
                          </div>

                          <div className="pt-5 border-t glass-hairline">
                            <div className="flex items-baseline justify-between mb-3">
                              <span className="text-xs font-medium text-primary-ink">
                                Last 7 days
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTab('history')}
                                className="text-xs font-medium text-accent-ink hover:underline whitespace-nowrap rounded ui-focus"
                              >
                                Full history
                              </button>
                            </div>
                            <div className="grid grid-cols-7 gap-1.5 items-end">
                              {recent7.map((day) => {
                                const selected = day.date === dp.selectedDateKey;
                                const h = day.total_count === 0 ? 6 : Math.max(10, day.percentage);
                                return (
                                  <button
                                    key={day.date}
                                    type="button"
                                    onClick={() => dp.setSelectedDateKey(day.date)}
                                    title={`${formatDisplayDate(day.date, { short: true })}: ${day.percentage}%`}
                                    aria-label={`${formatDisplayDate(day.date, { short: true })}: ${day.percentage}%`}
                                    className="flex flex-col items-center gap-1.5 group ui-focus rounded py-0.5"
                                  >
                                    <div className="h-14 w-full rounded bg-[var(--surface-subtle)] flex items-end overflow-hidden">
                                      <div
                                        className={`w-full transition-colors ${
                                          selected
                                            ? 'bg-[var(--accent)]'
                                            : 'bg-[var(--accent)]/45 group-hover:bg-[var(--accent)]/80'
                                        }`}
                                        style={{ height: `${h}%` }}
                                      />
                                    </div>
                                    <span
                                      className={`font-mono-tabular text-[11px] ${
                                        selected
                                          ? 'font-semibold text-accent-ink'
                                          : 'text-muted-ink'
                                      }`}
                                    >
                                      {formatWeekdayShort(day.date).slice(0, 1)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="pt-5 border-t glass-hairline">
                            <button
                              type="button"
                              onClick={() => setViewMode('compact')}
                              className="btn-secondary w-full py-2.5 text-xs"
                            >
                              <Minimize2 className="h-3.5 w-3.5" />
                              Compact widget
                            </button>
                          </div>
                        </aside>
                      )}
                    </div>
                  )}

                  {(activeTab === 'history' || activeTab === 'analytics') && (
                    <HistoryView
                      todayDateKey={dp.todayDateKey}
                      todayProgress={dp.todayProgress}
                      history14Days={dp.history14Days}
                      streaks={dp.streaks}
                      tasks={dp.tasks}
                      completions={dp.completions}
                      onInspectDate={handleInspectDate}
                      onAddTask={openCreateModal}
                      section={activeTab}
                    />
                  )}

                  {activeTab === 'categories' && (
                    <CategoriesView
                      selectedDateKey={dp.selectedDateKey}
                      tasks={dp.tasksForSelectedDate}
                      onToggleTask={dp.toggleTaskCompletion}
                      onEditTask={openEditModal}
                      onAddTask={openCreateModal}
                    />
                  )}

                  {activeTab === 'settings' && (
                    <SettingsView
                      account={auth.account}
                      isAuthLoading={auth.isLoading}
                      isAuthBusy={auth.isBusy}
                      authError={auth.authError}
                      syncStatus={dp.syncStatus}
                      theme={dp.preferences.theme}
                      widgetOpacity={dp.preferences.widget_opacity}
                      onChangeTheme={(theme) => dp.updatePreferences({ theme })}
                      onChangeWidgetOpacity={(opacity) =>
                        dp.updatePreferences({ widget_opacity: opacity })
                      }
                      onExportJson={dp.exportJson}
                      onExportCsv={dp.exportCsv}
                      onSignInWithGoogle={auth.signInWithGoogle}
                      onCancelSignIn={auth.cancelSignIn}
                      onSignOut={auth.signOut}
                    />
                  )}
                </div>
              </div>
            </main>
          </>
        )}
      </div>

      {/* Create / Edit Task Modal */}
      <TaskModal
        isOpen={modalOpen}
        mode={modalMode}
        initialTask={editingTask}
        defaultDateKey={dp.selectedDateKey}
        onClose={() => setModalOpen(false)}
        onSubmit={(draft) =>
          modalMode === 'edit' && editingTask
            ? dp.updateTask(editingTask.id, draft)
            : dp.addTask(draft)
        }
      />

      {/* Quiet feedback toast with optional Undo recovery action */}
      {dp.toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] widget-popover rounded-xl px-3.5 py-2 flex items-center gap-3 text-xs font-medium text-primary-ink"
        >
          <span className="truncate">{dp.toastMessage}</span>
          {dp.toastAction && (
            <button
              type="button"
              onClick={() => {
                const action = dp.toastAction;
                dp.dismissToast();
                action?.onAction();
              }}
              className="font-semibold text-accent-ink hover:underline whitespace-nowrap shrink-0 rounded ui-focus cursor-pointer"
            >
              {dp.toastAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={dp.dismissToast}
            aria-label="Dismiss notification"
            title="Dismiss"
            className="btn-icon h-6 w-6 shrink-0 -mr-1"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
