import React, { useMemo } from 'react';
import { Check, Pencil, Plus } from 'lucide-react';
import type { TaskWithCompletion } from '../../shared/models/types.ts';
import { formatDisplayDate } from '../../shared/utilities/progressLogic.ts';

interface CategoriesViewProps {
  selectedDateKey: string;
  tasks: TaskWithCompletion[];
  onToggleTask: (taskId: string) => void;
  onEditTask: (task: TaskWithCompletion) => void;
  onAddTask: () => void;
}

interface CategoryGroup {
  name: string;
  items: TaskWithCompletion[];
  completedCount: number;
  percentage: number;
}

export function CategoriesView({
  selectedDateKey,
  tasks,
  onToggleTask,
  onEditTask,
  onAddTask,
}: CategoriesViewProps) {
  const groups = useMemo<CategoryGroup[]>(() => {
    const map = new Map<string, TaskWithCompletion[]>();
    for (const task of tasks) {
      const key = task.category?.trim() || 'Uncategorized';
      const bucket = map.get(key);
      if (bucket) {
        bucket.push(task);
      } else {
        map.set(key, [task]);
      }
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => {
        if (a === 'Uncategorized') return 1;
        if (b === 'Uncategorized') return -1;
        return a.localeCompare(b);
      })
      .map(([name, items]) => {
        const completedCount = items.filter((t) => t.is_completed).length;
        const percentage =
          items.length === 0 ? 0 : Math.round((completedCount / items.length) * 100);
        return { name, items, completedCount, percentage };
      });
  }, [tasks]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 pb-4 border-b glass-hairline">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-primary-ink">
            Categories
          </h1>
          <p className="mt-1 text-xs text-muted-ink">
            {formatDisplayDate(selectedDateKey)}
          </p>
        </div>
        <button
          type="button"
          onClick={onAddTask}
          aria-label="Add task"
          title="Add task"
          className="btn-icon-circle h-9 w-9 shrink-0"
        >
          <Plus className="h-4 w-4 stroke-[2.2]" />
        </button>
      </div>

      {groups.length === 0 ? (
        <div className="py-16 text-center space-y-4">
          <div className="space-y-1.5">
            <p className="font-display text-lg font-semibold text-primary-ink">
              No tasks for this day
            </p>
            <p className="text-sm text-muted-ink">
              Add a task and assign a category to group your work.
            </p>
          </div>
          <button type="button" onClick={onAddTask} className="btn-primary">
            <Plus className="h-4 w-4" />
            Add task
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {groups.map((group) => (
            <section
              key={group.name}
              aria-label={`${group.name} tasks`}
              className="space-y-3"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-sm font-semibold text-primary-ink truncate">
                  {group.name}
                </h2>
                <span className="font-mono-tabular text-xs text-muted-ink shrink-0">
                  {group.completedCount} / {group.items.length} · {group.percentage}%
                </span>
              </div>

              <div
                role="progressbar"
                aria-label={`${group.name} completion progress`}
                aria-valuenow={group.percentage}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--control-border)]"
              >
                <div
                  className="h-full w-full rounded-full bg-[var(--accent)] transition-transform duration-200 ease-out origin-left"
                  style={{ transform: `scaleX(${group.percentage / 100})` }}
                />
              </div>

              <ul className="divide-y border-t border-b glass-hairline">
                {group.items.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-center gap-2 py-1.5 group"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={task.is_completed}
                      onClick={() => onToggleTask(task.id)}
                      className="flex-1 min-w-0 min-h-[38px] flex items-center gap-3 text-left rounded-md px-1 -mx-1 hover:bg-[var(--surface-subtle)] transition-colors ui-focus"
                    >
                      <span
                        className={`ui-checkbox h-[18px] w-[18px] ${
                          task.is_completed
                            ? 'ui-checkbox-checked'
                            : 'ui-checkbox-unchecked'
                        }`}
                      >
                        {task.is_completed && (
                          <Check className="h-3 w-3 stroke-[3]" />
                        )}
                      </span>
                      <span
                        className={`text-sm truncate ${
                          task.is_completed
                            ? 'line-through text-muted-ink'
                            : 'text-primary-ink font-medium'
                        }`}
                      >
                        {task.title}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onEditTask(task)}
                      aria-label={`Edit ${task.title}`}
                      title="Edit task"
                      className="btn-icon h-8 w-8 shrink-0"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
