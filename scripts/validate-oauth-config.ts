import fs from 'node:fs';
import path from 'node:path';
import {
  resolveDesktopOAuthClientId,
  validateInstalledOAuthJson,
} from '../shared/validation/oauthValidation.ts';

function readJsonFile(filePath: string, label: string): Record<string, unknown> {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new Error(`Missing or unreadable ${label} at ${filePath}.`);
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`${label} must contain a JSON object.`);
    }
    return parsed as Record<string, unknown>;
  } catch {
    // Never echo raw JSON contents so credentials can never leak into logs.
    throw new Error(`${label} is not valid JSON.`);
  }
}

function findInstalledOAuthJson(tauriDir: string): string {
  const explicitPath = path.join(tauriDir, 'oauth-client.json');
  if (fs.existsSync(explicitPath) && fs.statSync(explicitPath).isFile()) {
    return explicitPath;
  }

  let entries: string[];
  try {
    entries = fs.readdirSync(tauriDir);
  } catch {
    throw new Error(`Could not inspect directory ${tauriDir}.`);
  }

  const matches = entries
    .filter((name) => name.startsWith('client_secret') && name.endsWith('.json'))
    .map((name) => path.join(tauriDir, name))
    .filter((fullPath) => {
      try {
        return fs.statSync(fullPath).isFile();
      } catch {
        return false;
      }
    })
    .sort();

  if (matches.length === 1) {
    return matches[0];
  }
  if (matches.length > 1) {
    throw new Error(
      'Multiple client_secret*.json files were found in desktop/src-tauri/. Keep only one or rename the intended file to oauth-client.json.',
    );
  }
  throw new Error(
    'No Google Cloud Desktop ("installed") OAuth JSON found in desktop/src-tauri/. Place your unmodified downloaded JSON at desktop/src-tauri/oauth-client.json (or keep its original client_secret_*.json filename inside desktop/src-tauri/) and re-run .\\build-windows.bat.',
  );
}

function parseArgs(argv: string[]): { tauriDir: string; rootDir: string } {
  const rootDir = process.cwd();
  let tauriDir = path.join(rootDir, 'desktop', 'src-tauri');

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tauri-dir' && argv[i + 1]) {
      tauriDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { rootDir, tauriDir };
}

function main(): void {
  const { rootDir, tauriDir } = parseArgs(process.argv.slice(2));
  const firebasePath = path.join(rootDir, 'firebase-applet-config.json');
  const publicDesktopPath = path.join(rootDir, 'desktop', 'oauth-config.json');

  const firebaseConfig = readJsonFile(firebasePath, 'firebase-applet-config.json');
  const desktopConfig = readJsonFile(publicDesktopPath, 'desktop/oauth-config.json');

  if ('client_secret' in desktopConfig || 'clientSecret' in desktopConfig) {
    throw new Error(
      'desktop/oauth-config.json must stay public-only and must never contain client_secret.',
    );
  }

  const firebaseProjectId =
    typeof firebaseConfig.projectId === 'string' ? firebaseConfig.projectId.trim() : '';
  const desktopProjectId =
    typeof desktopConfig.firebaseProjectId === 'string'
      ? desktopConfig.firebaseProjectId.trim()
      : '';
  const webClientId =
    typeof firebaseConfig.oAuthClientId === 'string'
      ? firebaseConfig.oAuthClientId.trim()
      : '';
  const desktopClientId =
    typeof desktopConfig.desktopClientId === 'string'
      ? desktopConfig.desktopClientId.trim()
      : '';

  if (!firebaseProjectId || desktopProjectId !== firebaseProjectId) {
    throw new Error(
      'desktop/oauth-config.json firebaseProjectId does not match firebase-applet-config.json projectId.',
    );
  }

  const publicIdCheck = resolveDesktopOAuthClientId(
    undefined,
    desktopClientId,
    webClientId,
  );
  if (!publicIdCheck.ok) {
    throw new Error(publicIdCheck.error);
  }

  console.log(`[OK] Public Desktop OAuth config valid (project: ${firebaseProjectId})`);

  const installedJsonPath = findInstalledOAuthJson(tauriDir);
  const installedJson = readJsonFile(
    installedJsonPath,
    path.basename(installedJsonPath),
  );
  const installedCheck = validateInstalledOAuthJson(installedJson, {
    expectedProjectId: firebaseProjectId,
    expectedClientId: publicIdCheck.clientId,
    webClientId,
  });
  if (!installedCheck.ok) {
    throw new Error(installedCheck.error);
  }

  console.log(
    `[OK] Installed Desktop OAuth JSON valid (${path.basename(installedJsonPath)}; credentials redacted)`,
  );
}

try {
  main();
} catch (error) {
  const message =
    error instanceof Error ? error.message : 'OAuth configuration validation failed.';
  console.error(`[ERROR] ${message}`);
  process.exit(1);
}
