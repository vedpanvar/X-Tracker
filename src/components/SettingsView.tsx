import { useEffect, useState } from 'react';
import { Download, EyeOff, Moon, Sun } from 'lucide-react';
import { DEFAULT_WIDGET_OPACITY } from '../../shared/validation/taskValidation.ts';
import {
  getDesktopAutostart,
  getDesktopPlacementMode,
  hideDesktopWidget,
  isTauriDesktop,
  listenDesktopEvent,
  setDesktopAutostart,
  setDesktopPlacementMode,
  type DesktopPlacementMode,
} from '../services/desktopBridge.ts';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  widgetOpacity: number;
  onChangeTheme: (theme: 'dark' | 'light') => void;
  onChangeWidgetOpacity: (opacity: number) => void;
  onExportJson: () => void;
  onExportCsv: () => void;
}

export function SettingsView({
  theme,
  widgetOpacity,
  onChangeTheme,
  onChangeWidgetOpacity,
  onExportJson,
  onExportCsv,
}: SettingsViewProps) {
  const desktopMode = isTauriDesktop();
  const [autostart, setAutostart] = useState(false);
  const [autostartReady, setAutostartReady] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [placement, setPlacement] = useState<DesktopPlacementMode>('desktop');
  const [desktopBusy, setDesktopBusy] = useState(false);

  useEffect(() => {
    if (!desktopMode) return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;

    void Promise.all([
      getDesktopAutostart().catch((err) => {
        if (!cancelled) {
          setAutostartError(
            err instanceof Error
              ? err.message
              : typeof err === 'string'
                ? err
                : 'Could not read Windows startup status.',
          );
        }
        return false;
      }),
      getDesktopPlacementMode(),
    ]).then(([auto, mode]) => {
      if (!cancelled) {
        setAutostart(auto);
        setAutostartReady(true);
        setPlacement(mode);
      }
    });

    void listenDesktopEvent<boolean>('xtracker://autostart-changed', (enabled) => {
      if (!cancelled && typeof enabled === 'boolean') {
        setAutostart(enabled);
        setAutostartError(null);
      }
    }).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [desktopMode]);

  const handleToggleAutostart = async () => {
    setAutostartError(null);
    setDesktopBusy(true);
    const desired = !autostart;
    try {
      const actual = await setDesktopAutostart(desired);
      setAutostart(actual);
    } catch (err) {
      setAutostartError(
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : 'Could not update Windows startup setting.',
      );
      try {
        const current = await getDesktopAutostart();
        setAutostart(current);
      } catch {
        // Keep last known state if reading fails too
      }
    } finally {
      setDesktopBusy(false);
    }
  };

  const handleTogglePlacement = async () => {
    const next: DesktopPlacementMode =
      placement === 'desktop' ? 'standard' : 'desktop';
    setDesktopBusy(true);
    try {
      await setDesktopPlacementMode(next);
      setPlacement(next);
    } finally {
      setDesktopBusy(false);
    }
  };

  const opacityPct = Math.round(widgetOpacity * 100);
  const isDefaultOpacity = opacityPct === Math.round(DEFAULT_WIDGET_OPACITY * 100);

  return (
    <div className="max-w-md mx-auto py-2 sm:py-6 space-y-8">
      {/* Page title */}
      <div className="pb-4 border-b glass-hairline">
        <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-primary-ink">
          Settings
        </h1>
        <p className="mt-1 text-xs text-muted-ink">
          Manage appearance, desktop behavior, and local data.
        </p>
      </div>

      {/* Widget Appearance section */}
      <section
        aria-labelledby="settings-appearance-heading"
        className="space-y-5"
      >
        <div className="flex items-center justify-between gap-4">
          <h2
            id="settings-appearance-heading"
            className="font-display text-sm font-semibold tracking-tight text-primary-ink"
          >
            Widget Appearance
          </h2>
          <button
            type="button"
            disabled={isDefaultOpacity}
            onClick={() => onChangeWidgetOpacity(DEFAULT_WIDGET_OPACITY)}
            className="text-xs font-medium text-accent-ink hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-default transition-opacity whitespace-nowrap rounded ui-focus"
          >
            Reset opacity
          </button>
        </div>

        {/* Theme switcher */}
        <div className="flex items-center justify-between gap-4">
          <span id="settings-theme-label" className="text-sm text-primary-ink">
            Theme
          </span>
          <div
            role="radiogroup"
            aria-labelledby="settings-theme-label"
            className="ui-segmented"
          >
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              onClick={() => onChangeTheme('dark')}
              className="ui-segmented-item inline-flex items-center gap-1.5"
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              onClick={() => onChangeTheme('light')}
              className="ui-segmented-item inline-flex items-center gap-1.5"
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
          </div>
        </div>

        {/* Background opacity slider */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <label
              htmlFor="xtracker-widget-opacity"
              className="text-sm text-primary-ink"
            >
              Background opacity
            </label>
            <output
              htmlFor="xtracker-widget-opacity"
              aria-live="polite"
              className="font-mono-tabular text-xs font-semibold text-secondary-ink min-w-[3rem] text-right"
            >
              {opacityPct}%
            </output>
          </div>
          <input
            id="xtracker-widget-opacity"
            type="range"
            min={20}
            max={100}
            step={1}
            value={opacityPct}
            onChange={(event) => {
              const pct = Number(event.target.value);
              if (Number.isFinite(pct)) {
                onChangeWidgetOpacity(Math.min(100, Math.max(20, pct)) / 100);
              }
            }}
            aria-label="Widget background opacity percentage"
            className="glass-slider w-full cursor-pointer"
          />
          <p className="text-xs text-muted-ink">
            Changes panel transparency only. Text, icons, and controls stay crisp.
          </p>
        </div>
      </section>

      {/* Startup & Behaviour section (Windows desktop only) */}
      {desktopMode && (
        <section
          aria-labelledby="settings-startup-heading"
          className="pt-6 border-t glass-hairline space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2
              id="settings-startup-heading"
              className="font-display text-sm font-semibold tracking-tight text-primary-ink"
            >
              Startup &amp; Behaviour
            </h2>
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                autostart ? 'text-accent-ink' : 'text-muted-ink'
              }`}
            >
              {!autostartReady ? 'Checking…' : autostart ? 'Enabled' : 'Disabled'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="xtracker-autostart"
                className="text-sm text-primary-ink cursor-pointer"
              >
                Launch X Tracker when Windows starts
              </label>
              <button
                id="xtracker-autostart"
                type="button"
                role="switch"
                aria-checked={autostart}
                aria-label="Launch X Tracker when Windows starts"
                disabled={desktopBusy || !autostartReady}
                onClick={() => void handleToggleAutostart()}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ui-focus disabled:opacity-50 cursor-pointer ${
                  autostart
                    ? 'bg-[var(--accent)] border-[var(--accent)]'
                    : 'bg-[var(--surface-subtle)] border-[var(--control-border-hover)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 transform rounded-full shadow-sm transition-transform ${
                    autostart
                      ? 'translate-x-6 bg-[var(--accent-fg)]'
                      : 'translate-x-1 bg-[var(--text-primary)]'
                  }`}
                />
              </button>
            </div>
            {autostartError && (
              <p role="alert" className="text-xs text-danger-ink">
                {autostartError}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 pt-1">
            <span className="text-sm text-primary-ink">Desktop placement</span>
            <button
              type="button"
              disabled={desktopBusy}
              onClick={() => void handleTogglePlacement()}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              {placement === 'desktop' ? 'Wallpaper layer' : 'Standard window'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void hideDesktopWidget()}
            className="btn-secondary w-full py-2.5 text-xs"
          >
            <EyeOff className="h-3.5 w-3.5" />
            Hide to system tray
          </button>
        </section>
      )}

      {/* Data backup section */}
      <section
        aria-labelledby="settings-data-heading"
        className="pt-6 border-t glass-hairline space-y-3"
      >
        <div>
          <h2
            id="settings-data-heading"
            className="font-display text-sm font-semibold tracking-tight text-primary-ink"
          >
            Data
          </h2>
          <p className="mt-0.5 text-xs text-muted-ink">
            Download a local copy of your tasks and completion history.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onExportJson}
            className="btn-secondary text-xs py-2"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="btn-secondary text-xs py-2"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </section>
    </div>
  );
}
