import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import desktopOAuthConfig from '../desktop/oauth-config.json';
import firebaseConfig from '../firebase-applet-config.json';
import {
  isCompatibleLoopbackRedirectUri,
  resolveDesktopOAuthClientId,
  validateDesktopOAuthClientId,
  validateInstalledOAuthJson,
} from '../shared/validation/oauthValidation.ts';

const FAKE_OVERRIDE_CLIENT_ID = '222222-overrideclient.apps.googleusercontent.com';
const TEST_SECRET_PLACEHOLDER = 'test-placeholder-never-real';

function makeSampleInstalledJson(overrides: Record<string, unknown> = {}) {
  return {
    installed: {
      client_id: desktopOAuthConfig.desktopClientId,
      project_id: firebaseConfig.projectId,
      auth_uri: 'https://accounts.google.com/o/oauth2/auth',
      token_uri: 'https://oauth2.googleapis.com/token',
      auth_provider_x509_cert_url: 'https://www.googleapis.com/oauth2/v1/certs',
      client_secret: TEST_SECRET_PLACEHOLDER,
      redirect_uris: ['http://localhost'],
      ...overrides,
    },
  };
}

test('permanent desktop/oauth-config.json stays public-only and differs from Web client ID', () => {
  assert.equal(desktopOAuthConfig.firebaseProjectId, firebaseConfig.projectId);
  assert.notEqual(desktopOAuthConfig.desktopClientId, firebaseConfig.oAuthClientId);
  assert.equal('client_secret' in desktopOAuthConfig, false);
  assert.equal('clientSecret' in desktopOAuthConfig, false);

  const resolvedWithoutEnv = resolveDesktopOAuthClientId(
    undefined,
    desktopOAuthConfig.desktopClientId,
    firebaseConfig.oAuthClientId,
  );
  assert.deepEqual(resolvedWithoutEnv, {
    ok: true,
    clientId: desktopOAuthConfig.desktopClientId,
  });

  const resolvedBlankEnv = resolveDesktopOAuthClientId(
    '   ',
    desktopOAuthConfig.desktopClientId,
    firebaseConfig.oAuthClientId,
  );
  assert.deepEqual(resolvedBlankEnv, {
    ok: true,
    clientId: desktopOAuthConfig.desktopClientId,
  });
});

test('optional VITE_GOOGLE_OAUTH_CLIENT_ID override works and rejects invalid/secret/Web values', () => {
  const overridden = resolveDesktopOAuthClientId(
    `  ${FAKE_OVERRIDE_CLIENT_ID}  `,
    desktopOAuthConfig.desktopClientId,
    firebaseConfig.oAuthClientId,
  );
  assert.deepEqual(overridden, { ok: true, clientId: FAKE_OVERRIDE_CLIENT_ID });

  const secretAttempt = resolveDesktopOAuthClientId(
    'GOCSPX-example-secret',
    desktopOAuthConfig.desktopClientId,
    firebaseConfig.oAuthClientId,
  );
  assert.equal(secretAttempt.ok, false);
  assert.match(secretAttempt.error, /client secret/i);

  const webAttempt = validateDesktopOAuthClientId(
    firebaseConfig.oAuthClientId,
    firebaseConfig.oAuthClientId,
  );
  assert.equal(webAttempt.ok, false);
  assert.match(webAttempt.error, /redirect_uri_mismatch/i);

  assert.equal(
    validateDesktopOAuthClientId('bad value.apps.googleusercontent.com', firebaseConfig.oAuthClientId).ok,
    false,
  );
  assert.equal(
    validateDesktopOAuthClientId('not-a-google-client.example.com', firebaseConfig.oAuthClientId).ok,
    false,
  );
});

test('installed OAuth JSON validation verifies schema, endpoints, loopback URI, and never echoes secret', () => {
  const result = validateInstalledOAuthJson(makeSampleInstalledJson(), {
    expectedProjectId: firebaseConfig.projectId,
    expectedClientId: desktopOAuthConfig.desktopClientId,
    webClientId: firebaseConfig.oAuthClientId,
  });

  assert.deepEqual(result, {
    ok: true,
    clientType: 'installed',
    clientId: desktopOAuthConfig.desktopClientId,
    projectId: firebaseConfig.projectId,
    tokenUri: 'https://oauth2.googleapis.com/token',
    hasClientSecret: true,
    hasCompatibleLoopbackRedirect: true,
  });
  assert.equal(JSON.stringify(result).includes(TEST_SECRET_PLACEHOLDER), false);

  const webClientJson = validateInstalledOAuthJson(
    { web: { client_id: firebaseConfig.oAuthClientId } },
    {
      expectedProjectId: firebaseConfig.projectId,
      expectedClientId: desktopOAuthConfig.desktopClientId,
      webClientId: firebaseConfig.oAuthClientId,
    },
  );
  assert.equal(webClientJson.ok, false);
  assert.match(webClientJson.error, /"web"/i);

  const wrongProject = validateInstalledOAuthJson(
    makeSampleInstalledJson({ project_id: 'different-project' }),
    {
      expectedProjectId: firebaseConfig.projectId,
      expectedClientId: desktopOAuthConfig.desktopClientId,
      webClientId: firebaseConfig.oAuthClientId,
    },
  );
  assert.equal(wrongProject.ok, false);
  assert.match(wrongProject.error, /project_id/i);

  const wrongClientId = validateInstalledOAuthJson(
    makeSampleInstalledJson({ client_id: FAKE_OVERRIDE_CLIENT_ID }),
    {
      expectedProjectId: firebaseConfig.projectId,
      expectedClientId: desktopOAuthConfig.desktopClientId,
      webClientId: firebaseConfig.oAuthClientId,
    },
  );
  assert.equal(wrongClientId.ok, false);
  assert.match(wrongClientId.error, /client_id/i);

  const wrongTokenUri = validateInstalledOAuthJson(
    makeSampleInstalledJson({ token_uri: 'https://attacker.example/token' }),
    {
      expectedProjectId: firebaseConfig.projectId,
      expectedClientId: desktopOAuthConfig.desktopClientId,
      webClientId: firebaseConfig.oAuthClientId,
    },
  );
  assert.equal(wrongTokenUri.ok, false);
  assert.match(wrongTokenUri.error, /token_uri/i);

  const missingSecret = validateInstalledOAuthJson(
    makeSampleInstalledJson({ client_secret: '' }),
    {
      expectedProjectId: firebaseConfig.projectId,
      expectedClientId: desktopOAuthConfig.desktopClientId,
      webClientId: firebaseConfig.oAuthClientId,
    },
  );
  assert.equal(missingSecret.ok, false);
  assert.match(missingSecret.error, /client_secret/i);

  const badRedirect = validateInstalledOAuthJson(
    makeSampleInstalledJson({ redirect_uris: ['https://example.com/callback'] }),
    {
      expectedProjectId: firebaseConfig.projectId,
      expectedClientId: desktopOAuthConfig.desktopClientId,
      webClientId: firebaseConfig.oAuthClientId,
    },
  );
  assert.equal(badRedirect.ok, false);
  assert.match(badRedirect.error, /loopback redirect/i);
});

test('loopback redirect URI compatibility accepts localhost and 127.0.0.1 without paths', () => {
  assert.equal(isCompatibleLoopbackRedirectUri('http://localhost'), true);
  assert.equal(isCompatibleLoopbackRedirectUri('http://localhost/'), true);
  assert.equal(isCompatibleLoopbackRedirectUri('http://127.0.0.1'), true);
  assert.equal(isCompatibleLoopbackRedirectUri('http://127.0.0.1:50401'), true);
  assert.equal(isCompatibleLoopbackRedirectUri('https://example.com'), false);
  assert.equal(isCompatibleLoopbackRedirectUri('http://127.0.0.1:50401/oauth/callback'), false);
});

test('Rust backend embeds installed OAuth JSON privately, sends client_secret + PKCE, and frontend never touches secret', () => {
  const authHook = fs.readFileSync(path.resolve('src/hooks/useFirebaseAuth.ts'), 'utf8');
  assert.match(authHook, /desktopOAuthConfig\.desktopClientId/);
  assert.match(authHook, /resolveDesktopOAuthClientId\(/);
  assert.match(authHook, /GoogleAuthProvider\.credential\(/);
  assert.match(authHook, /signInWithCredential\(/);
  assert.doesNotMatch(authHook, /oauth-client\.json/);
  assert.doesNotMatch(authHook, /client_secret/);

  const buildRs = fs.readFileSync(path.resolve('desktop/src-tauri/build.rs'), 'utf8');
  assert.match(buildRs, /oauth-client\.json/);
  assert.match(buildRs, /client_secret/);
  assert.match(buildRs, /OUT_DIR/);

  const rustOAuth = fs.readFileSync(
    path.resolve('desktop/src-tauri/src/oauth_loopback.rs'),
    'utf8',
  );
  assert.match(rustOAuth, /include_str!\("\.\.\/\.\.\/oauth-config\.json"\)/);
  assert.match(rustOAuth, /include_str!\(concat!\(env!\("OUT_DIR"\), "\/oauth-client\.json"\)\)/);
  assert.match(rustOAuth, /const OAUTH_CALLBACK_PATH: &str = "\/";/);
  assert.match(rustOAuth, /format!\("http:\/\/127\.0\.0\.1:\{port\}"\)/);
  assert.match(rustOAuth, /code_challenge_method=S256/);
  assert.match(rustOAuth, /TcpListener::bind\("127\.0\.0\.1:0"\)/);
  assert.match(rustOAuth, /\("client_secret",\s*client_secret\)/);
  assert.match(rustOAuth, /\[REDACTED\]/);

  const batScript = fs.readFileSync(path.resolve('build-windows.bat'), 'utf8');
  assert.doesNotMatch(batScript, /VITE_GOOGLE_OAUTH_CLIENT_ID/);
  assert.doesNotMatch(batScript, /\.env\.local/);
  assert.match(batScript, /npm run validate:oauth/);
  assert.match(batScript, /npm test/);
  assert.match(batScript, /npm run lint/);
  assert.match(batScript, /npm run build/);
  assert.match(batScript, /cargo test --manifest-path desktop\\src-tauri\\Cargo\.toml/);
  assert.match(batScript, /build --bundles nsis/);
  assert.match(batScript, /build --bundles msi/);
  assert.match(batScript, /:copy_verified/);
  assert.match(batScript, /:verify_nonzero/);
  assert.match(batScript, /release\\X-Tracker-Setup\.exe/);
  assert.match(batScript, /release\\X-Tracker\.msi/);
  assert.match(batScript, /release\\portable\\X-Tracker\.exe/);
  assert.match(batScript, /BUILD FAILED at: %CURRENT_STEP%/);
});

test('validate-oauth-config CLI verifies installed JSON, rejects invalid/missing/multiple files, and never leaks secret', async () => {
  const { execFileSync } = await import('node:child_process');
  const { createRequire } = await import('node:module');
  const os = await import('node:os');
  const require = createRequire(import.meta.url);
  const tsxCli = require.resolve('tsx/cli');
  const scriptPath = path.resolve('scripts/validate-oauth-config.ts');

  const runValidator = (tauriDir: string) =>
    execFileSync(process.execPath, [tsxCli, scriptPath, '--tauri-dir', tauriDir], {
      encoding: 'utf8',
      stdio: 'pipe',
    });

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtracker-oauth-test-'));
  try {
    // 1. Missing JSON fails cleanly
    assert.throws(() => runValidator(tmpRoot), (err: { status?: number; stderr?: string }) => {
      assert.equal(err.status, 1);
      assert.match(err.stderr ?? '', /oauth-client\.json/i);
      return true;
    });

    // 2. Valid unmodified client_secret_*.json passes without printing secret
    const validFile = path.join(tmpRoot, 'client_secret_test.json');
    fs.writeFileSync(validFile, JSON.stringify(makeSampleInstalledJson()), 'utf8');
    const okOut = runValidator(tmpRoot);
    assert.match(okOut, /\[OK\] Public Desktop OAuth config valid/);
    assert.match(okOut, /\[OK\] Installed Desktop OAuth JSON valid/);
    assert.equal(okOut.includes(TEST_SECRET_PLACEHOLDER), false);

    // 3. Multiple client_secret*.json files fail with clear error
    const extraFile = path.join(tmpRoot, 'client_secret_second.json');
    fs.writeFileSync(extraFile, JSON.stringify(makeSampleInstalledJson()), 'utf8');
    assert.throws(() => runValidator(tmpRoot), (err: { status?: number; stderr?: string }) => {
      assert.equal(err.status, 1);
      assert.match(err.stderr ?? '', /Multiple client_secret/i);
      return true;
    });
    fs.unlinkSync(extraFile);
    fs.unlinkSync(validFile);

    // 4. Explicit oauth-client.json with type "web" fails cleanly
    const webFile = path.join(tmpRoot, 'oauth-client.json');
    fs.writeFileSync(
      webFile,
      JSON.stringify({ web: { client_id: firebaseConfig.oAuthClientId } }),
      'utf8',
    );
    assert.throws(() => runValidator(tmpRoot), (err: { status?: number; stderr?: string }) => {
      assert.equal(err.status, 1);
      assert.match(err.stderr ?? '', /"web"/i);
      return true;
    });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
