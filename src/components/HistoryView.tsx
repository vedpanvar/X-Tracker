import React from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import type {
  DailyCompletion,
  DayProgressSummary,
  StreakStats,
  Task,
} from '../../shared/models/types.ts';
import {
  formatDisplayDate,
  formatWeekdayShort,
  isTaskActiveOnDate,
} from '../../shared/utilities/progressLogic.ts';

interface HistoryViewProps {
  todayDateKey: string;
  todayProgress: DayProgressSummary;
  history14Days: DayProgressSummary[];
  streaks: StreakStats;
  tasks: Task[];
  completions: DailyCompletion[];
  onInspectDate: (dateKey: string) => void;
  onAddTask?: () => void;
  section?: 'history' | 'analytics';
}

export function HistoryView({
  todayDateKey,
  todayProgress,
  history14Days,
  streaks,
  tasks,
  completions,
  onInspectDate,
  onAddTask,
  section,
}: HistoryViewProps) {
  const completionMap = React.useMemo(() => {
    const map = new Map<string, boolean>();
    for (const c of completions) {
      map.set(`${c.task_id}::${c.completion_date}`, c.is_completed);
    }
    return map;
  }, [completions]);

  const recent7Days = history14Days.slice(-7);
  const ledgerTasks = tasks
    .filter((t) => t.is_recurring && !t.is_archived)
    .sort((a, b) => a.sort_order - b.sort_order);

  const hasAnyTasks = tasks.some((t) => !t.is_archived) || completions.length > 0;

  if (!hasAnyTasks) {
    return (
      <div className="py-16 text-center space-y-4">
        <div className="space-y-1.5">
          <h1 className="font-display text-lg font-semibold text-primary-ink">
            No history yet
          </h1>
          <p className="text-sm text-muted-ink">
            Add your first task to start tracking daily progress and streaks.
          </p>
        </div>
        {onAddTask && (
          <button type="button" onClick={onAddTask} className="btn-primary">
            <Plus className="h-4 w-4" />
            Add task
          </button>
        )}
      </div>
    );
  }

  const avg14 =
    history14Days.length === 0
      ? 0
      : Math.round(
          history14Days.reduce((sum, d) => sum + d.percentage, 0) /
            history14Days.length,
        );

  const isHistoryOnly = section === 'history';
  const isAnalyticsOnly = section === 'analytics';

  return (
    <div className="space-y-8">
      {section && (
        <div className="pb-4 border-b glass-hairline">
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-primary-ink">
            {isAnalyticsOnly ? 'Analytics' : 'History'}
          </h1>
          <p className="mt-1 text-xs text-muted-ink">
            {isAnalyticsOnly
              ? 'Completion trends and streak consistency across your active tasks.'
              : 'Past daily checklists and task completion records.'}
          </p>
        </div>
      )}

      {/* Summary metrics strip — clean typography + hairline divider */}
      {!isHistoryOnly && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pb-6 border-b glass-hairline">
          <div>
            <p className="text-xs text-muted-ink">Today</p>
            <p className="mt-1 font-mono-tabular text-3xl font-semibold tracking-tight text-accent-ink">
              {todayProgress.percentage}%
            </p>
            <p className="mt-1 text-xs text-muted-ink tabular-nums">
              {todayProgress.completed_count} done · {todayProgress.remaining_count} left
            </p>
          </div>

          <div>
            <p className="text-xs text-muted-ink">Current streak</p>
            <p className="mt-1 font-mono-tabular text-3xl font-semibold tracking-tight text-primary-ink">
              {streaks.current_streak}
              <span className="ml-1 text-sm font-normal text-muted-ink">
                {streaks.current_streak === 1 ? 'day' : 'days'}
              </span>
            </p>
            <p className="mt-1 text-xs text-muted-ink tabular-nums">
              {streaks.threshold_percentage}% daily goal
            </p>
          </div>

          <div>
            <p className="text-xs text-muted-ink">Longest streak</p>
            <p className="mt-1 font-mono-tabular text-3xl font-semibold tracking-tight text-primary-ink">
              {streaks.longest_streak}
              <span className="ml-1 text-sm font-normal text-muted-ink">
                {streaks.longest_streak === 1 ? 'day' : 'days'}
              </span>
            </p>
            <p className="mt-1 text-xs text-muted-ink">Last 60 days</p>
          </div>

          <div>
            <p className="text-xs text-muted-ink">14-day average</p>
            <p className="mt-1 font-mono-tabular text-3xl font-semibold tracking-tight text-primary-ink">
              {avg14}%
            </p>
            <p className="mt-1 text-xs text-muted-ink">Active tasks</p>
          </div>
        </div>
      )}

      {/* Interactive 14-day completion chart */}
      <section aria-labelledby="history-chart-heading">
        <div className="mb-5">
          <h2
            id="history-chart-heading"
            className="font-display text-base font-semibold text-primary-ink"
          >
            Last 14 days
          </h2>
          <p className="text-xs text-muted-ink mt-0.5">
            Select any day to view or edit its checklist.
          </p>
        </div>

        <div className="grid grid-cols-7 sm:grid-cols-14 gap-2 sm:gap-2.5 items-end pt-2 pb-2">
          {history14Days.map((day) => {
            const isToday = day.date === todayDateKey;
            const heightPct = day.total_count === 0 ? 4 : Math.max(8, day.percentage);
            const meetsGoal = day.percentage >= streaks.threshold_percentage;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => onInspectDate(day.date)}
                title={`${formatDisplayDate(day.date, { short: true })}: ${day.completed_count}/${day.total_count} (${day.percentage}%)`}
                aria-label={`${formatDisplayDate(day.date, { short: true })}: ${day.completed_count} of ${day.total_count} completed (${day.percentage}%)`}
                className="group flex flex-col items-center gap-1.5 ui-focus rounded-lg py-1"
              >
                <span className="font-mono-tabular text-[11px] text-muted-ink group-hover:text-primary-ink transition-colors">
                  {day.percentage}%
                </span>
                <div className="relative h-28 w-full max-w-[30px] rounded-md bg-[var(--surface-subtle)] overflow-hidden flex items-end">
                  <div
                    className={`w-full rounded-t-sm transition-all duration-200 ease-out origin-bottom ${
                      isToday
                        ? 'bg-[var(--accent)]'
                        : meetsGoal
                          ? 'bg-[var(--accent)]/65 group-hover:bg-[var(--accent)]'
                          : 'bg-[var(--text-muted)]/45 group-hover:bg-[var(--text-muted)]/75'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span
                  className={`font-mono-tabular text-[11px] ${
                    isToday ? 'font-semibold text-accent-ink' : 'text-muted-ink'
                  }`}
                >
                  {formatWeekdayShort(day.date).slice(0, 2)}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Per-task weekly overview */}
      {!isAnalyticsOnly && (
        <section
          aria-labelledby="history-ledger-heading"
          className="pt-6 border-t glass-hairline"
        >
          <div className="mb-4">
            <h2
              id="history-ledger-heading"
              className="font-display text-base font-semibold text-primary-ink"
            >
              Weekly overview
            </h2>
            <p className="text-xs text-muted-ink mt-0.5">
              Daily records stay saved separately when a new day starts.
            </p>
          </div>

          <div className="overflow-x-auto glass-scroll -mx-2 px-2">
            <table className="w-full min-w-[540px] text-left border-collapse">
              <thead>
                <tr className="border-b glass-hairline">
                  <th className="py-2.5 pr-4 text-xs font-medium text-muted-ink">
                    Daily task
                  </th>
                  {recent7Days.map((day) => (
                    <th
                      key={day.date}
                      className={`py-2.5 px-2 text-center font-mono-tabular text-xs font-medium ${
                        day.date === todayDateKey
                          ? 'text-accent-ink'
                          : 'text-muted-ink'
                      }`}
                    >
                      {formatDisplayDate(day.date, { short: true })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ledgerTasks.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-8 text-center text-sm text-muted-ink"
                    >
                      Add a daily task to start tracking weekly history.
                    </td>
                  </tr>
                ) : (
                  ledgerTasks.map((task) => (
                    <tr
                      key={task.id}
                      className="border-b glass-hairline last:border-b-0 hover:bg-[var(--surface-subtle)] transition-colors"
                    >
                      <td className="py-3 pr-4">
                        <p className="text-sm font-medium text-primary-ink truncate max-w-[240px]">
                          {task.title}
                        </p>
                        <p className="text-xs text-muted-ink">
                          {task.category ?? 'General'}
                        </p>
                      </td>
                      {recent7Days.map((day) => {
                        const active = isTaskActiveOnDate(task, day.date);
                        const completed =
                          completionMap.get(`${task.id}::${day.date}`) ?? false;
                        const dateLabel = formatDisplayDate(day.date, { short: true });
                        return (
                          <td key={day.date} className="py-3 px-2 text-center">
                            {!active ? (
                              <span
                                className="inline-flex h-7 w-7 items-center justify-center text-muted-ink/45"
                                title={`Not active on ${dateLabel}`}
                                aria-label={`Not active on ${dateLabel}`}
                              >
                                ·
                              </span>
                            ) : completed ? (
                              <button
                                type="button"
                                onClick={() => onInspectDate(day.date)}
                                title={`Completed on ${dateLabel} — open day`}
                                aria-label={`${task.title} completed on ${dateLabel}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-soft)] text-accent-ink hover:opacity-80 transition-opacity ui-focus"
                              >
                                <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onInspectDate(day.date)}
                                title={`Not completed on ${dateLabel} — open day`}
                                aria-label={`${task.title} not completed on ${dateLabel}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--surface-subtle)] text-muted-ink hover:bg-[var(--surface-hover)] hover:text-primary-ink transition-colors ui-focus"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
