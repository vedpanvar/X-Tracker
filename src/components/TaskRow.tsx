import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { TaskWithCompletion } from '../../shared/models/types.ts';

interface TaskRowProps {
  task: TaskWithCompletion;
  index: number;
  total: number;
  isDragging: boolean;
  isDropTarget: boolean;
  onToggle: (taskId: string) => void;
  onEdit: (task: TaskWithCompletion) => void;
  onDelete: (taskId: string) => void;
  onMoveStep: (taskId: string, direction: 'up' | 'down') => void;
  onDragStart: (taskId: string) => void;
  onDragOver: (event: React.DragEvent<HTMLLIElement>, taskId: string) => void;
  onDrop: (event: React.DragEvent<HTMLLIElement>, taskId: string) => void;
  onDragEnd: () => void;
}

const PRIORITY_LABEL: Record<string, string> = {
  high: 'High priority',
  medium: 'Medium',
  low: 'Low',
};

export function TaskRow({
  task,
  index,
  total,
  isDragging,
  isDropTarget,
  onToggle,
  onEdit,
  onDelete,
  onMoveStep,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: TaskRowProps) {
  const metadataParts: string[] = [];
  if (task.category) metadataParts.push(task.category);
  if (task.priority) metadataParts.push(PRIORITY_LABEL[task.priority] ?? task.priority);
  metadataParts.push(task.is_recurring ? 'Daily' : 'One-time');

  return (
    <li
      draggable
      onDragStart={() => onDragStart(task.id)}
      onDragOver={(e) => onDragOver(e, task.id)}
      onDrop={(e) => onDrop(e, task.id)}
      onDragEnd={onDragEnd}
      className={`group flex items-center gap-2 sm:gap-3 px-2 sm:px-3 py-2.5 border-b glass-hairline last:border-b-0 transition-colors duration-150 ${
        isDragging ? 'opacity-40' : 'opacity-100'
      } ${
        isDropTarget
          ? 'bg-[var(--accent-soft)]'
          : 'hover:bg-[var(--surface-subtle)]'
      }`}
    >
      {/* Drag affordance */}
      <button
        type="button"
        aria-label={`Drag to reorder ${task.title}`}
        title="Drag to reorder"
        className="hidden sm:inline-flex h-8 w-5 shrink-0 cursor-grab items-center justify-center text-muted-ink opacity-40 group-hover:opacity-100 active:cursor-grabbing rounded ui-focus"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      {/* Primary checkbox — unified rounded-square with 44px hit target */}
      <button
        type="button"
        role="checkbox"
        aria-checked={task.is_completed}
        aria-label={`Mark "${task.title}" as ${task.is_completed ? 'incomplete' : 'complete'}`}
        title={task.is_completed ? 'Mark as incomplete' : 'Mark as complete'}
        onClick={() => onToggle(task.id)}
        className="inline-flex h-11 w-11 -my-2 -ml-2 shrink-0 items-center justify-center rounded-lg ui-focus transition-transform duration-150 active:scale-95"
      >
        <span
          className={`ui-checkbox h-5 w-5 ${
            task.is_completed ? 'ui-checkbox-checked' : 'ui-checkbox-unchecked'
          }`}
        >
          {task.is_completed && <Check className="h-3.5 w-3.5 stroke-[2.75]" />}
        </span>
      </button>

      {/* Title & quiet inline metadata */}
      <button
        type="button"
        onClick={() => onToggle(task.id)}
        className="min-w-0 flex-1 text-left rounded ui-focus"
      >
        <p
          className={`text-[15px] leading-snug truncate transition-colors duration-150 ${
            task.is_completed
              ? 'text-muted-ink line-through'
              : 'text-primary-ink font-medium'
          }`}
        >
          {task.title}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-ink">
          {metadataParts.map((part, partIdx) => (
            <React.Fragment key={part}>
              {partIdx > 0 && <span aria-hidden="true">·</span>}
              <span
                className={
                  part === 'High priority' && !task.is_completed
                    ? 'text-warning-ink font-medium'
                    : ''
                }
              >
                {part}
              </span>
            </React.Fragment>
          ))}
        </div>
      </button>

      {/* Row actions with explicit tooltips */}
      <div className="flex items-center gap-0.5 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-150">
        <button
          type="button"
          onClick={() => onMoveStep(task.id, 'up')}
          disabled={index === 0}
          aria-label={`Move "${task.title}" up`}
          title="Move up"
          className="btn-icon h-8 w-8"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onMoveStep(task.id, 'down')}
          disabled={index === total - 1}
          aria-label={`Move "${task.title}" down`}
          title="Move down"
          className="btn-icon h-8 w-8"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onEdit(task)}
          aria-label={`Edit "${task.title}"`}
          title="Edit task"
          className="btn-icon h-8 w-8"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(task.id)}
          aria-label={`Remove "${task.title}"`}
          title="Remove task"
          className="btn-icon h-8 w-8 hover:text-[var(--danger)] hover:bg-[var(--danger-soft)]"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}
