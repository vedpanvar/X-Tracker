import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type {
  TaskCategory,
  TaskPriority,
  TaskWithCompletion,
} from '../../shared/models/types.ts';
import {
  ALLOWED_CATEGORIES,
  ALLOWED_PRIORITIES,
  MAX_TASK_TITLE_LENGTH,
  type TaskInputDraft,
} from '../../shared/validation/taskValidation.ts';

interface TaskModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialTask: TaskWithCompletion | null;
  defaultDateKey: string;
  onClose: () => void;
  onSubmit: (draft: TaskInputDraft) => { ok: boolean; error?: string };
}

export function TaskModal({
  isOpen,
  mode,
  initialTask,
  defaultDateKey,
  onClose,
  onSubmit,
}: TaskModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory | null>('Engineering');
  const [priority, setPriority] = useState<TaskPriority | null>('medium');
  const [isRecurring, setIsRecurring] = useState(true);
  const [targetDate, setTargetDate] = useState(defaultDateKey);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    if (mode === 'edit' && initialTask) {
      setTitle(initialTask.title);
      setCategory(initialTask.category);
      setPriority(initialTask.priority);
      setIsRecurring(initialTask.is_recurring);
      setTargetDate(initialTask.target_date ?? defaultDateKey);
    } else {
      setTitle('');
      setCategory('Personal');
      setPriority('medium');
      setIsRecurring(true);
      setTargetDate(defaultDateKey);
    }
    setError(null);
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      previousFocusRef.current?.focus?.();
    };
  }, [defaultDateKey, initialTask, isOpen, mode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const canSubmit = title.trim().length > 0;

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) {
      setError('Enter a task title to continue.');
      inputRef.current?.focus();
      return;
    }
    const res = onSubmit({
      title,
      category,
      priority,
      is_recurring: isRecurring,
      target_date: isRecurring ? null : targetDate,
    });
    if (!res.ok) {
      setError(res.error ?? 'Could not save task.');
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="widget-popover w-full max-w-[356px] rounded-2xl p-5 text-primary-ink"
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2
            id="task-modal-heading"
            className="font-display text-base font-semibold tracking-tight text-primary-ink"
          >
            {mode === 'create' ? 'New task' : 'Edit task'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            title="Close (Esc)"
            className="btn-icon h-8 w-8 rounded-full"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div>
            <div className="flex items-baseline justify-between mb-1.5">
              <label htmlFor="task-title-input" className="text-[13px] font-medium text-secondary-ink">
                Title
              </label>
              <span className="font-mono-tabular text-[11px] text-muted-ink">
                {title.length}/{MAX_TASK_TITLE_LENGTH}
              </span>
            </div>
            <input
              ref={inputRef}
              id="task-title-input"
              type="text"
              value={title}
              maxLength={MAX_TASK_TITLE_LENGTH}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g., Review tomorrow's priorities"
              className="ui-input px-3.5 py-2.5"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="task-category-select"
                className="block text-[13px] font-medium text-secondary-ink mb-1.5"
              >
                Category
              </label>
              <select
                id="task-category-select"
                value={category ?? ''}
                onChange={(e) =>
                  setCategory(
                    e.target.value === '' ? null : (e.target.value as TaskCategory),
                  )
                }
                className="ui-input px-3 py-2.5 bg-[rgba(var(--surface-elevated-rgb),0.96)]"
              >
                <option value="">None</option>
                {ALLOWED_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="task-priority-select"
                className="block text-[13px] font-medium text-secondary-ink mb-1.5"
              >
                Priority
              </label>
              <select
                id="task-priority-select"
                value={priority ?? ''}
                onChange={(e) =>
                  setPriority(
                    e.target.value === '' ? null : (e.target.value as TaskPriority),
                  )
                }
                className="ui-input px-3 py-2.5 bg-[rgba(var(--surface-elevated-rgb),0.96)]"
              >
                <option value="">None</option>
                {ALLOWED_PRIORITIES.map((prio) => (
                  <option key={prio} value={prio}>
                    {prio.charAt(0).toUpperCase() + prio.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span id="task-schedule-label" className="block text-[13px] font-medium text-secondary-ink mb-1.5">
              Schedule
            </span>
            <div
              role="radiogroup"
              aria-labelledby="task-schedule-label"
              className="ui-segmented w-full grid grid-cols-2"
            >
              <button
                type="button"
                role="radio"
                aria-checked={isRecurring}
                onClick={() => setIsRecurring(true)}
                className="ui-segmented-item text-center"
              >
                Repeats daily
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!isRecurring}
                onClick={() => setIsRecurring(false)}
                className="ui-segmented-item text-center"
              >
                One-time
              </button>
            </div>
          </div>

          {!isRecurring && (
            <div>
              <label
                htmlFor="task-target-date"
                className="block text-[13px] font-medium text-secondary-ink mb-1.5"
              >
                Target date
              </label>
              <input
                id="task-target-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="ui-input px-3 py-2.5 font-mono-tabular bg-[rgba(var(--surface-elevated-rgb),0.96)]"
              />
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-danger-ink" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t glass-hairline">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={!canSubmit} className="btn-primary">
              {mode === 'create' ? 'Add task' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
