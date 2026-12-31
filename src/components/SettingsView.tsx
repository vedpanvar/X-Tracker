import React, { useEffect, useState } from 'react';
import { Download, EyeOff, LogOut, Moon, Sun } from 'lucide-react';
import type { SyncStatus } from '../../shared/models/types.ts';
import type { AuthenticatedAccount } from '../hooks/useFirebaseAuth.ts';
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
  account: AuthenticatedAccount | null;
  isAuthLoading: boolean;
  isAuthBusy: boolean;
  authError: string | null;
  syncStatus: SyncStatus;
  theme: 'dark' | 'light';
  widgetOpacity: number;
  onChangeTheme: (theme: 'dark' | 'light') => void;
  onChangeWidgetOpacity: (opacity: number) => void;
  onExportJson: () => void;
  onExportCsv: () => void;
  onSignInWithGoogle: () => void;
  onCancelSignIn?: () => void;
  onSignOut: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function GoogleMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.62H1.29A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
      />
    </svg>
  );
}

export function SettingsView({
  account,
  isAuthLoading,
  isAuthBusy,
  authError,
  syncStatus,
  theme,
  widgetOpacity,
  onChangeTheme,
  onChangeWidgetOpacity,
  onExportJson,
  onExportCsv,
  onSignInWithGoogle,
  onCancelSignIn,
  onSignOut,
}: SettingsViewProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const desktopMode = isTauriDesktop();
  const [autostart, setAutostart] = useState(false);
  const [autostartReady, setAutostartReady] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [placement, setPlacement] = useState<DesktopPlacementMode>('desktop');
  const [desktopBusy, setDesktopBusy] = useState(false);

  React.useEffect(() => {
    setAvatarFailed(false);
  }, [account?.avatarUrl]);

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

  const syncLabel =
    syncStatus === 'syncing'
      ? 'Syncing'
      : syncStatus === 'offline_pending'
        ? 'Offline'
        : 'Synced';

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
          Manage your account, appearance, and desktop behavior.
        </p>
      </div>

      {/* Account section */}
      <section aria-labelledby="settings-account-heading" className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2
            id="settings-account-heading"
            className="font-display text-sm font-semibold tracking-tight text-primary-ink"
          >
            Account
          </h2>
          <span
            role="status"
            aria-live="polite"
            className={`text-xs font-medium whitespace-nowrap ${
              syncStatus === 'synced' ? 'text-accent-ink' : 'text-muted-ink'
            }`}
          >
            {syncLabel}
          </span>
        </div>

        {isAuthLoading ? (
          <div className="py-2 flex items-center gap-3.5" aria-busy="true">
            <div className="h-11 w-11 rounded-full bg-[var(--surface-subtle)]" />
            <div className="space-y-2 flex-1">
              <div className="h-3.5 w-32 rounded bg-[var(--surface-subtle)]" />
              <div className="h-3 w-44 rounded bg-[var(--surface-subtle)]" />
            </div>
          </div>
        ) : account ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3.5 min-w-0">
              {account.avatarUrl && !avatarFailed ? (
                <img
                  src={account.avatarUrl}
                  alt={account.name}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-11 w-11 rounded-full object-cover shrink-0 border border-[var(--glass-border)]"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="h-11 w-11 rounded-full shrink-0 flex items-center justify-center bg-[var(--accent-soft)] text-accent-ink font-display text-sm font-semibold"
                >
                  {getInitials(account.name)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-primary-ink truncate">
                  {account.name}
                </p>
                {account.email && (
                  <p className="text-xs text-muted-ink truncate mt-0.5">
                    {account.email}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onSignOut}
              disabled={isAuthBusy}
              className="btn-secondary w-full py-2.5"
            >
              <LogOut className="h-4 w-4" />
              {isAuthBusy ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-muted-ink">
              Sign in with Google to sync tasks and history across devices.
            </p>
            <button
              type="button"
              onClick={onSignInWithGoogle}
              disabled={isAuthBusy}
              className="w-full inline-flex items-center justify-center gap-3 rounded-xl bg-white text-[#1f2937] hover:bg-white/95 dark:bg-[#F3F5F7] dark:text-[#111827] dark:hover:bg-white px-5 py-3 text-sm font-semibold shadow-sm border border-slate-900/10 dark:border-transparent disabled:opacity-60 transition-all active:scale-[0.99] ui-focus cursor-pointer"
            >
              <GoogleMark />
              {isAuthBusy ? 'Connecting…' : 'Continue with Google'}
            </button>
            {desktopMode && isAuthBusy && onCancelSignIn && (
              <button
                type="button"
                onClick={onCancelSignIn}
                className="btn-ghost w-full text-xs"
              >
                Cancel sign-in
              </button>
            )}
          </div>
        )}

        {authError && (
          <p role="alert" className="text-xs text-danger-ink">
            {authError}
          </p>
        )}
      </section>

      {/* Widget Appearance section */}
      <section
        aria-labelledby="settings-appearance-heading"
        className="pt-6 border-t glass-hairline space-y-5"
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
