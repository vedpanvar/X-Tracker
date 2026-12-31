const GOOGLE_CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_AUTH_ENDPOINTS = new Set([
  'https://accounts.google.com/o/oauth2/auth',
  'https://accounts.google.com/o/oauth2/v2/auth',
]);

export type ClientIdValidationResult =
  | { ok: true; clientId: string }
  | { ok: false; error: string };

export interface InstalledOAuthValidationSummary {
  ok: true;
  clientType: 'installed';
  clientId: string;
  projectId: string;
  tokenUri: string;
  hasClientSecret: true;
  hasCompatibleLoopbackRedirect: true;
}

export type InstalledOAuthValidationResult =
  | InstalledOAuthValidationSummary
  | { ok: false; error: string };

/**
 * Validates that a Google OAuth 2.0 Desktop app Client ID is a public client ID
 * and never a client secret or the Firebase Web application client ID.
 */
export function validateDesktopOAuthClientId(
  raw: string | undefined,
  webClientId: string,
): ClientIdValidationResult {
  const value = raw?.trim() ?? '';
  if (!value) {
    return {
      ok: false,
      error:
        'Desktop Google Sign-In client ID is missing. Check desktop/oauth-config.json or your optional VITE_GOOGLE_OAUTH_CLIENT_ID override.',
    };
  }
  if (value.startsWith('GOCSPX-')) {
    return {
      ok: false,
      error:
        'Desktop OAuth Client ID looks like a client secret (GOCSPX-...). Remove it immediately and use only the public Desktop app Client ID ending in .apps.googleusercontent.com.',
    };
  }
  if (value === webClientId) {
    return {
      ok: false,
      error:
        'Desktop OAuth Client ID matches the Web client ID in firebase-applet-config.json. Web clients reject dynamic loopback URLs (Error 400: redirect_uri_mismatch). Use the Desktop app Client ID.',
    };
  }
  if (!GOOGLE_CLIENT_ID_PATTERN.test(value)) {
    return {
      ok: false,
      error:
        'Desktop OAuth Client ID is invalid. It must end in .apps.googleusercontent.com (no spaces or quotes).',
    };
  }
  return { ok: true, clientId: value };
}

/**
 * Resolves the Desktop OAuth Client ID using an optional build-time env override
 * (`VITE_GOOGLE_OAUTH_CLIENT_ID`) or the permanent tracked default in `desktop/oauth-config.json`.
 */
export function resolveDesktopOAuthClientId(
  overrideRaw: string | undefined,
  defaultDesktopClientId: string,
  webClientId: string,
): ClientIdValidationResult {
  const overrideValue = overrideRaw?.trim() ?? '';
  const selected = overrideValue.length > 0 ? overrideValue : defaultDesktopClientId;
  return validateDesktopOAuthClientId(selected, webClientId);
}

/**
 * Checks whether a redirect URI from a Google Cloud `installed` OAuth JSON is
 * compatible with X Tracker's dynamic `http://127.0.0.1:<port>` loopback listener.
 * Google accepts `http://127.0.0.1:<port>` for Desktop clients registered with `http://localhost`.
 */
export function isCompatibleLoopbackRedirectUri(raw: string): boolean {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed.startsWith('http://')) {
    return false;
  }
  const rest = trimmed.slice('http://'.length);
  if (rest.includes('/')) {
    return false;
  }
  const colonIdx = rest.indexOf(':');
  const host = colonIdx === -1 ? rest : rest.slice(0, colonIdx);
  const port = colonIdx === -1 ? undefined : rest.slice(colonIdx + 1);
  if (host !== 'localhost' && host !== '127.0.0.1') {
    return false;
  }
  if (port !== undefined && !/^\d+$/.test(port)) {
    return false;
  }
  return true;
}

/**
 * Validates a Google Cloud Installed/Desktop OAuth client JSON object without ever
 * returning or echoing `client_secret` in the summary or error messages.
 */
export function validateInstalledOAuthJson(
  rawJson: unknown,
  options: {
    expectedProjectId: string;
    expectedClientId: string;
    webClientId: string;
  },
): InstalledOAuthValidationResult {
  if (!rawJson || typeof rawJson !== 'object') {
    return { ok: false, error: 'OAuth configuration must be a JSON object.' };
  }
  const record = rawJson as Record<string, unknown>;
  if (!record.installed || typeof record.installed !== 'object') {
    if (record.web) {
      return {
        ok: false,
        error:
          'OAuth client type is "web", not "installed". Download the Desktop app OAuth JSON from Google Cloud.',
      };
    }
    return {
      ok: false,
      error: 'OAuth JSON must contain an "installed" client configuration.',
    };
  }

  const installed = record.installed as Record<string, unknown>;
  const clientIdCheck = validateDesktopOAuthClientId(
    typeof installed.client_id === 'string' ? installed.client_id : undefined,
    options.webClientId,
  );
  if (!clientIdCheck.ok) {
    return clientIdCheck;
  }
  if (clientIdCheck.clientId !== options.expectedClientId) {
    return {
      ok: false,
      error:
        'Installed OAuth client_id does not match desktop/oauth-config.json.',
    };
  }

  const projectId =
    typeof installed.project_id === 'string' ? installed.project_id.trim() : '';
  if (projectId !== options.expectedProjectId) {
    return {
      ok: false,
      error: `Installed OAuth project_id does not match Firebase project "${options.expectedProjectId}".`,
    };
  }

  const tokenUri =
    typeof installed.token_uri === 'string' ? installed.token_uri.trim() : '';
  if (tokenUri !== GOOGLE_TOKEN_ENDPOINT) {
    return {
      ok: false,
      error:
        'Installed OAuth token_uri must match Google\'s official token endpoint.',
    };
  }

  if (installed.auth_uri !== undefined) {
    const authUri =
      typeof installed.auth_uri === 'string' ? installed.auth_uri.trim() : '';
    if (!GOOGLE_AUTH_ENDPOINTS.has(authUri)) {
      return {
        ok: false,
        error:
          'Installed OAuth auth_uri must match Google\'s official authorization endpoint.',
      };
    }
  }

  const hasClientSecret =
    typeof installed.client_secret === 'string' &&
    installed.client_secret.trim().length > 0;
  if (!hasClientSecret) {
    return {
      ok: false,
      error:
        'Installed OAuth JSON is missing client_secret. Re-download it from Google Cloud.',
    };
  }

  const redirectUris = Array.isArray(installed.redirect_uris)
    ? installed.redirect_uris.filter((u): u is string => typeof u === 'string')
    : [];
  if (!redirectUris.some(isCompatibleLoopbackRedirectUri)) {
    return {
      ok: false,
      error:
        'Installed OAuth JSON is missing a compatible loopback redirect URI (http://localhost or http://127.0.0.1).',
    };
  }

  return {
    ok: true,
    clientType: 'installed',
    clientId: clientIdCheck.clientId,
    projectId,
    tokenUri,
    hasClientSecret: true,
    hasCompatibleLoopbackRedirect: true,
  };
}
