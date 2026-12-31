export type DesktopPlacementMode = 'desktop' | 'standard';

export interface DesktopOAuthResult {
  idToken: string;
  accessToken?: string | null;
}

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: { payload: T }) => void,
    ) => Promise<() => void>;
  };
}

declare global {
  interface Window {
    __TAURI__?: TauriGlobal;
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__?.core?.invoke);
}

function getInvoke() {
  return window.__TAURI__?.core?.invoke ?? null;
}

export async function startDesktopGoogleOAuth(
  clientId: string,
): Promise<DesktopOAuthResult> {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('Desktop sign-in bridge is unavailable.');
  }
  return invoke<DesktopOAuthResult>('desktop_start_google_oauth', { clientId });
}

export async function cancelDesktopGoogleOAuth(): Promise<void> {
  const invoke = getInvoke();
  if (!invoke) return;
  try {
    await invoke('desktop_cancel_google_oauth');
  } catch {
    // Ignore cancel errors when no sign-in attempt is active
  }
}

export async function startDesktopWidgetDrag(): Promise<void> {
  const invoke = getInvoke();
  if (!invoke) return;
  try {
    await invoke('start_widget_drag');
  } catch {
    // Fallback to Tauri core window drag command
    try {
      await invoke('plugin:window|start_dragging');
    } catch {
      // Ignore in non-desktop environments
    }
  }
}

export async function getDesktopPlacementMode(): Promise<DesktopPlacementMode> {
  const invoke = getInvoke();
  if (!invoke) return 'desktop';
  try {
    return await invoke<DesktopPlacementMode>('get_desktop_mode');
  } catch {
    return 'desktop';
  }
}

export async function setDesktopPlacementMode(
  mode: DesktopPlacementMode,
): Promise<void> {
  const invoke = getInvoke();
  if (!invoke) return;
  await invoke('set_desktop_mode', { mode });
}

export async function getDesktopAutostart(): Promise<boolean> {
  const invoke = getInvoke();
  if (!invoke) return false;
  return invoke<boolean>('get_autostart_enabled');
}

export async function setDesktopAutostart(enabled: boolean): Promise<boolean> {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('Desktop startup controls are unavailable.');
  }
  return invoke<boolean>('set_autostart_enabled', { enabled });
}

export async function hideDesktopWidget(): Promise<void> {
  const invoke = getInvoke();
  if (!invoke) return;
  await invoke('hide_widget_window');
}

export async function listenDesktopEvent<T = unknown>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  const listen = window.__TAURI__?.event?.listen;
  if (!listen) {
    return () => {};
  }
  try {
    return await listen<T>(eventName, (event) => handler(event.payload));
  } catch {
    return () => {};
  }
}
