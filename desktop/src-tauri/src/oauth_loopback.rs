use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

const OAUTH_CALLBACK_PATH: &str = "/";
const OAUTH_TIMEOUT_SECS: u64 = 180;
const MAX_REQUEST_BYTES: usize = 16 * 1024;
const GOOGLE_AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_AUTH_ENDPOINT_LEGACY: &str = "https://accounts.google.com/o/oauth2/auth";
const GOOGLE_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const DEFAULT_DESKTOP_OAUTH_CONFIG_JSON: &str = include_str!("../../oauth-config.json");
// Embedded at build time by build.rs from desktop/src-tauri/oauth-client.json
// (or Google Cloud's unmodified client_secret_*.json in desktop/src-tauri/).
// Kept strictly inside the Rust host binary — never exposed to frontend JavaScript.
const EMBEDDED_INSTALLED_OAUTH_CLIENT_JSON: &str =
    include_str!(concat!(env!("OUT_DIR"), "/oauth-client.json"));

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopOAuthConfig {
    firebase_project_id: String,
    desktop_client_id: String,
}

#[derive(Deserialize)]
struct GoogleOAuthClientFile {
    installed: Option<GoogleInstalledOAuthClient>,
    web: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct GoogleInstalledOAuthClient {
    client_id: String,
    project_id: String,
    auth_uri: Option<String>,
    token_uri: String,
    client_secret: String,
    #[serde(default)]
    redirect_uris: Vec<String>,
}

/// Validated Desktop ("installed") OAuth credentials loaded strictly inside Rust.
/// Custom `Debug` ensures `client_secret` can never leak into logs or panic output.
#[derive(Clone)]
struct InstalledOAuthCredentials {
    client_id: String,
    client_secret: String,
    project_id: String,
    token_uri: String,
}

impl fmt::Debug for InstalledOAuthCredentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("InstalledOAuthCredentials")
            .field("client_id", &self.client_id)
            .field("client_secret", &"[REDACTED]")
            .field("project_id", &self.project_id)
            .field("token_uri", &self.token_uri)
            .finish()
    }
}

fn load_public_desktop_config() -> Option<DesktopOAuthConfig> {
    serde_json::from_str::<DesktopOAuthConfig>(DEFAULT_DESKTOP_OAUTH_CONFIG_JSON).ok()
}

fn default_desktop_client_id() -> Option<String> {
    load_public_desktop_config()
        .map(|cfg| cfg.desktop_client_id.trim().to_string())
        .filter(|id| is_valid_google_oauth_client_id(id))
}

fn expected_firebase_project_id() -> Option<String> {
    load_public_desktop_config()
        .map(|cfg| cfg.firebase_project_id.trim().to_string())
        .filter(|id| !id.is_empty())
}

fn is_valid_google_token_uri(uri: &str) -> bool {
    uri.trim() == GOOGLE_TOKEN_ENDPOINT
}

fn is_valid_google_auth_uri(uri: &str) -> bool {
    let trimmed = uri.trim();
    trimmed == GOOGLE_AUTH_ENDPOINT || trimmed == GOOGLE_AUTH_ENDPOINT_LEGACY
}

fn is_compatible_loopback_redirect_uri(uri: &str) -> bool {
    let trimmed = uri.trim().trim_end_matches('/');
    let Some(rest) = trimmed.strip_prefix("http://") else {
        return false;
    };
    let host_port = rest.split('/').next().unwrap_or("");
    if rest.len() > host_port.len() {
        return false;
    }
    let (host, port_opt) = match host_port.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (host_port, None),
    };
    if !matches!(host, "localhost" | "127.0.0.1") {
        return false;
    }
    match port_opt {
        None => true,
        Some(p) => !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()),
    }
}

fn parse_and_validate_installed_oauth_json(
    raw_json: &str,
    expected_project_id: Option<&str>,
    expected_client_id: Option<&str>,
) -> Result<InstalledOAuthCredentials, String> {
    let trimmed_json = raw_json.trim();
    if trimmed_json.is_empty() {
        return Err(
            "Desktop Google OAuth client configuration is missing from this build. Place your Google Cloud Desktop ('installed') OAuth JSON at desktop/src-tauri/oauth-client.json and rebuild."
                .into(),
        );
    }

    let parsed: GoogleOAuthClientFile = serde_json::from_str(trimmed_json).map_err(|_| {
        "Desktop Google OAuth client JSON could not be parsed. Verify desktop/src-tauri/oauth-client.json is unmodified from Google Cloud."
            .to_string()
    })?;

    let Some(installed) = parsed.installed else {
        if parsed.web.is_some() {
            return Err(
                "Desktop Google OAuth JSON is type 'web', not 'installed'. Download the Desktop app OAuth client JSON from Google Cloud."
                    .into(),
            );
        }
        return Err(
            "Desktop Google OAuth JSON must contain an 'installed' object from Google Cloud."
                .into(),
        );
    };

    let client_id = installed.client_id.trim().to_string();
    if !is_valid_google_oauth_client_id(&client_id) {
        return Err(
            "Desktop Google OAuth JSON contains an invalid client_id. Expected a Google Desktop client ID ending in .apps.googleusercontent.com."
                .into(),
        );
    }

    if let Some(expected_id) = expected_client_id.map(str::trim).filter(|s| !s.is_empty()) {
        if client_id != expected_id {
            return Err(
                "The client_id in desktop/src-tauri/oauth-client.json does not match the configured Desktop OAuth client ID in desktop/oauth-config.json."
                    .into(),
            );
        }
    }

    let project_id = installed.project_id.trim().to_string();
    if project_id.is_empty() {
        return Err("Desktop Google OAuth JSON is missing project_id.".into());
    }
    if let Some(expected_proj) = expected_project_id.map(str::trim).filter(|s| !s.is_empty()) {
        if project_id != expected_proj {
            return Err(
                "Desktop Google OAuth JSON project_id does not match the configured Firebase project ID."
                    .into(),
            );
        }
    }

    let token_uri = installed.token_uri.trim().to_string();
    if !is_valid_google_token_uri(&token_uri) {
        return Err(
            "Desktop Google OAuth JSON token_uri must be Google's official token endpoint."
                .into(),
        );
    }

    if let Some(auth_uri) = installed.auth_uri.as_deref() {
        if !is_valid_google_auth_uri(auth_uri) {
            return Err(
                "Desktop Google OAuth JSON auth_uri must be Google's official authorization endpoint."
                    .into(),
            );
        }
    }

    let client_secret = installed.client_secret.trim().to_string();
    if client_secret.is_empty() {
        return Err(
            "Desktop Google OAuth JSON is missing client_secret. Re-download the Desktop app OAuth JSON from Google Cloud."
                .into(),
        );
    }

    if !installed
        .redirect_uris
        .iter()
        .any(|uri| is_compatible_loopback_redirect_uri(uri))
    {
        return Err(
            "Desktop Google OAuth JSON does not include a compatible loopback redirect URI (http://localhost or http://127.0.0.1)."
                .into(),
        );
    }

    Ok(InstalledOAuthCredentials {
        client_id,
        client_secret,
        project_id,
        token_uri,
    })
}

fn load_installed_oauth_credentials(
    requested_client_id: &str,
) -> Result<InstalledOAuthCredentials, String> {
    let expected_proj = expected_firebase_project_id();
    let expected_id = {
        let req = requested_client_id.trim();
        if !req.is_empty() {
            Some(req.to_string())
        } else {
            default_desktop_client_id()
        }
    };

    parse_and_validate_installed_oauth_json(
        EMBEDDED_INSTALLED_OAUTH_CLIENT_JSON,
        expected_proj.as_deref(),
        expected_id.as_deref(),
    )
}

static CANCEL_REQUESTED: AtomicBool = AtomicBool::new(false);
static OAUTH_ACTIVE: AtomicBool = AtomicBool::new(false);

struct ActiveGuard;
impl Drop for ActiveGuard {
    fn drop(&mut self) {
        OAUTH_ACTIVE.store(false, Ordering::SeqCst);
        CANCEL_REQUESTED.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopOAuthResult {
    pub id_token: String,
    pub access_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleTokenResponse {
    id_token: Option<String>,
    access_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleTokenError {
    error: Option<String>,
    error_description: Option<String>,
}

pub fn cancel_active_oauth() {
    CANCEL_REQUESTED.store(true, Ordering::SeqCst);
}

fn random_base64url(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    OsRng.fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

fn pkce_s256_challenge(verifier: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let digest = hasher.finalize();
    URL_SAFE_NO_PAD.encode(digest)
}

fn build_loopback_redirect_uri(port: u16) -> String {
    // Google's installed-app loopback format (RFC 8252 §7.3 & §8.3):
    // `http://127.0.0.1:<port>` is accepted for Desktop clients registered with
    // `http://localhost` and avoids IPv4/IPv6 localhost resolution mismatches on Windows.
    format!("http://127.0.0.1:{port}")
}

fn is_valid_google_oauth_client_id(client_id: &str) -> bool {
    let trimmed = client_id.trim();
    if trimmed.is_empty() || trimmed.starts_with("GOCSPX-") {
        return false;
    }
    let Some(prefix) = trimmed.strip_suffix(".apps.googleusercontent.com") else {
        return false;
    };
    !prefix.is_empty()
        && prefix
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn build_authorization_url(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
) -> String {
    format!(
        "{GOOGLE_AUTH_ENDPOINT}?client_id={}&redirect_uri={}&response_type=code&scope={}&state={}&code_challenge={}&code_challenge_method=S256&prompt=select_account",
        url_encode(client_id),
        url_encode(redirect_uri),
        url_encode("openid email profile"),
        url_encode(state),
        url_encode(code_challenge),
    )
}

fn build_token_form_params<'a>(
    client_id: &'a str,
    client_secret: &'a str,
    code: &'a str,
    code_verifier: &'a str,
    redirect_uri: &'a str,
) -> [(&'a str, &'a str); 6] {
    // Google's token endpoint requires client_secret for Installed/Desktop OAuth clients.
    // Because an embedded desktop client_secret is not confidential, PKCE (S256),
    // code_verifier, and constant-time state validation remain strictly enforced.
    [
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("code", code),
        ("code_verifier", code_verifier),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code"),
    ]
}

fn is_oauth_callback_request(params: &HashMap<String, String>) -> bool {
    params.contains_key("state") || params.contains_key("code") || params.contains_key("error")
}

fn looks_like_jwt(token: &str) -> bool {
    let mut parts = token.split('.');
    matches!(
        (parts.next(), parts.next(), parts.next(), parts.next()),
        (Some(a), Some(b), Some(c), None) if !a.is_empty() && !b.is_empty() && !c.is_empty()
    )
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", byte));
            }
        }
    }
    out
}

fn url_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                    if let Ok(val) = u8::from_str_radix(hex, 16) {
                        out.push(val);
                        i += 3;
                        continue;
                    }
                }
                out.push(bytes[i]);
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn parse_query_params(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        map.insert(url_decode(k), url_decode(v));
    }
    map
}

fn result_html(title: &str, description: &str) -> String {
    format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\" />\
         <title>X Tracker — Sign In</title>\
         <style>body{{font-family:system-ui,-apple-system,sans-serif;background:#0f1418;color:#f5f5f5;display:grid;place-items:center;min-height:100vh;margin:0;}}\
         main{{max-width:380px;text-align:center;padding:32px;border:1px solid rgba(255,255,255,0.12);border-radius:16px;background:rgba(255,255,255,0.04);}}\
         h1{{font-size:18px;margin:0 0 8px;font-weight:600;}}p{{font-size:13px;color:#a1a1aa;margin:0;line-height:1.5;}}</style>\
         </head><body><main><h1>{}</h1><p>{}</p></main></body></html>",
        title, description
    )
}

fn send_http(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Referrer-Policy: no-referrer\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\r\n\
         Connection: close\r\n\r\n\
         {body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn read_http_request_target(stream: &mut TcpStream) -> Option<(String, String)> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buffer = Vec::with_capacity(2048);
    let mut chunk = [0u8; 2048];
    loop {
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            break;
        }
        if buffer.len() + n > MAX_REQUEST_BYTES {
            return None;
        }
        buffer.extend_from_slice(&chunk[..n]);
        if buffer.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let text = String::from_utf8_lossy(&buffer);
    let request_line = text.lines().next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    Some((method, target))
}

fn sanitize_token_error_message(err_code: &str, err_desc: &str, redirect_uri: &str) -> String {
    if err_desc.to_ascii_lowercase().contains("client_secret") {
        return "Google's token endpoint rejected the Desktop OAuth client secret configuration. Verify desktop/src-tauri/oauth-client.json is the unmodified Desktop ('installed') JSON from Google Cloud and rebuild."
            .into();
    }
    if err_code == "invalid_grant" {
        return "The sign-in authorization code expired or was already used. Please try signing in again.".into();
    }
    if err_code == "redirect_uri_mismatch" {
        return format!(
            "OAuth redirect URI mismatch for {redirect_uri}. Verify the Desktop ('installed') OAuth client JSON in desktop/src-tauri/oauth-client.json."
        );
    }
    if err_code.is_empty() {
        "Google rejected the sign-in token exchange. Check desktop/src-tauri/oauth-client.json and try again.".into()
    } else {
        let safe_code: String = err_code
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .take(64)
            .collect();
        format!(
            "Google rejected the sign-in token exchange ({safe_code}). Check desktop/src-tauri/oauth-client.json and try again."
        )
    }
}

fn exchange_code_for_tokens(
    creds: &InstalledOAuthCredentials,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<DesktopOAuthResult, String> {
    let form = build_token_form_params(
        &creds.client_id,
        &creds.client_secret,
        code,
        code_verifier,
        redirect_uri,
    );
    let res = ureq::post(&creds.token_uri)
        .timeout(Duration::from_secs(20))
        .send_form(&form);

    match res {
        Ok(resp) => {
            let parsed: GoogleTokenResponse = resp
                .into_json()
                .map_err(|_| "Received an invalid response from Google sign-in.".to_string())?;
            let id_token = parsed
                .id_token
                .filter(|t| !t.trim().is_empty() && looks_like_jwt(t.trim()))
                .ok_or_else(|| "Google did not return a valid identity token.".to_string())?;
            Ok(DesktopOAuthResult {
                id_token,
                access_token: parsed.access_token.filter(|t| !t.trim().is_empty()),
            })
        }
        Err(ureq::Error::Status(_status, resp)) => {
            let raw = resp.into_string().unwrap_or_default();
            let parsed = serde_json::from_str::<GoogleTokenError>(&raw).ok();
            let err_code = parsed
                .as_ref()
                .and_then(|e| e.error.as_deref())
                .unwrap_or("");
            let err_desc = parsed
                .as_ref()
                .and_then(|e| e.error_description.as_deref())
                .unwrap_or("");
            Err(sanitize_token_error_message(err_code, err_desc, redirect_uri))
        }
        Err(ureq::Error::Transport(_)) => Err(
            "Network error while completing Google sign-in. Check your internet connection and try again."
                .into(),
        ),
    }
}

/// Runs an RFC 8252-compliant OAuth 2.0 Authorization Code + PKCE (S256) flow in the user's
/// default external browser using a dynamically assigned `127.0.0.1:0` loopback port.
///
/// Token exchange runs strictly inside Rust using the embedded Google Cloud Desktop
/// (`installed`) client JSON (`desktop/src-tauri/oauth-client.json` or unmodified
/// `client_secret_*.json`). Credentials are never sent to frontend JavaScript, never
/// logged, and tokens are never stored on disk by Rust.
pub fn start_google_oauth_blocking(
    app: &AppHandle,
    client_id: &str,
) -> Result<DesktopOAuthResult, String> {
    if OAUTH_ACTIVE
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(
            "A Google sign-in attempt is already waiting in your browser. Complete or cancel it first."
                .into(),
        );
    }
    let _guard = ActiveGuard;
    CANCEL_REQUESTED.store(false, Ordering::SeqCst);

    let creds = load_installed_oauth_credentials(client_id)?;

    // Bind dynamically to an OS-assigned ephemeral loopback port (RFC 8252 §7.3).
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|_| "Could not start the local loopback listener for Google sign-in.".to_string())?;
    let port = listener
        .local_addr()
        .map_err(|_| "Could not determine the local loopback port for Google sign-in.".to_string())?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|_| "Could not configure the local loopback listener.".to_string())?;

    let redirect_uri = build_loopback_redirect_uri(port);
    let expected_state = random_base64url(32);
    let code_verifier = random_base64url(48); // 64 URL-safe chars (RFC 7636 valid: 43..=128)
    debug_assert!((43..=128).contains(&code_verifier.len()));
    let code_challenge = pkce_s256_challenge(&code_verifier);

    let auth_url = build_authorization_url(
        &creds.client_id,
        &redirect_uri,
        &expected_state,
        &code_challenge,
    );

    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|_| "Could not open your default web browser for Google sign-in.".to_string())?;

    let deadline = Instant::now() + Duration::from_secs(OAUTH_TIMEOUT_SECS);
    loop {
        if CANCEL_REQUESTED.load(Ordering::SeqCst) {
            return Err("Google sign-in was cancelled.".into());
        }
        if Instant::now() >= deadline {
            return Err("Google sign-in timed out. Please try again.".into());
        }

        match listener.accept() {
            Ok((mut stream, _)) => {
                let Some((method, target)) = read_http_request_target(&mut stream) else {
                    continue;
                };
                if method != "GET" {
                    send_http(&mut stream, "405 Method Not Allowed", "text/plain", "Method not allowed");
                    continue;
                }

                let (path, query) = target.split_once('?').unwrap_or((&target, ""));
                if path != OAUTH_CALLBACK_PATH {
                    send_http(&mut stream, "404 Not Found", "text/plain", "Not found");
                    continue;
                }

                let params = parse_query_params(query);
                if !is_oauth_callback_request(&params) {
                    send_http(&mut stream, "204 No Content", "text/plain", "");
                    continue;
                }

                // Validate OAuth state first (CSRF protection, constant-time compare).
                let received_state = params.get("state").map(|s| s.as_str()).unwrap_or("");
                if received_state.is_empty()
                    || !constant_time_eq(received_state.as_bytes(), expected_state.as_bytes())
                {
                    let body = result_html(
                        "Sign-in verification failed",
                        "The security state parameter did not match. Please close this tab and try again from X Tracker.",
                    );
                    send_http(&mut stream, "400 Bad Request", "text/html; charset=utf-8", &body);
                    return Err("Google sign-in state verification failed. Please try again.".into());
                }

                if let Some(oauth_err) = params.get("error") {
                    let msg = if oauth_err == "access_denied" {
                        "Google sign-in was cancelled."
                    } else {
                        "Google sign-in did not complete."
                    };
                    let body = result_html(
                        "Sign-in cancelled",
                        "You can close this browser tab and return to X Tracker.",
                    );
                    send_http(&mut stream, "200 OK", "text/html; charset=utf-8", &body);
                    return Err(msg.into());
                }

                let Some(code) = params.get("code").filter(|c| !c.trim().is_empty()) else {
                    let body = result_html(
                        "Sign-in incomplete",
                        "No authorization code was returned. Please try again from X Tracker.",
                    );
                    send_http(&mut stream, "400 Bad Request", "text/html; charset=utf-8", &body);
                    return Err("Google did not return an authorization code.".into());
                };

                match exchange_code_for_tokens(&creds, code, &code_verifier, &redirect_uri) {
                    Ok(tokens) => {
                        let body = result_html(
                            "Signed in to X Tracker",
                            "You can close this browser tab and return to X Tracker on your desktop.",
                        );
                        send_http(&mut stream, "200 OK", "text/html; charset=utf-8", &body);
                        return Ok(tokens);
                    }
                    Err(err_msg) => {
                        let body = result_html(
                            "Could not finish sign-in",
                            "Please return to X Tracker to view the details and try again.",
                        );
                        send_http(&mut stream, "400 Bad Request", "text/html; charset=utf-8", &body);
                        return Err(err_msg);
                    }
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(_) => {
                return Err("Local sign-in listener interrupted. Please try again.".into());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_installed_json(secret_placeholder: &str) -> String {
        format!(
            r#"{{
              "installed": {{
                "client_id": "123456-desktop.apps.googleusercontent.com",
                "project_id": "gen-lang-client-0223928753",
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
                "client_secret": "{secret_placeholder}",
                "redirect_uris": ["http://localhost"]
              }}
            }}"#
        )
    }

    #[test]
    fn dynamic_loopback_redirect_uri_uses_ephemeral_port() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let port = listener.local_addr().expect("local addr").port();
        assert!(port > 0);
        let uri = build_loopback_redirect_uri(port);
        assert_eq!(uri, format!("http://127.0.0.1:{port}"));
        assert!(!uri.ends_with("/oauth/callback"));
    }

    #[test]
    fn pkce_s256_matches_rfc7636_appendix_b_vector() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(pkce_s256_challenge(verifier), expected);
    }

    #[test]
    fn auth_url_contains_pkce_and_matching_redirect_uri() {
        let redirect_uri = build_loopback_redirect_uri(49152);
        let url = build_authorization_url(
            "12345.apps.googleusercontent.com",
            &redirect_uri,
            "state-token",
            "challenge-value",
        );
        assert!(url.contains("response_type=code"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("code_challenge=challenge-value"));
        assert!(url.contains("state=state-token"));
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A49152"));
    }

    #[test]
    fn constant_time_state_check_rejects_mismatch() {
        assert!(constant_time_eq(b"abc123", b"abc123"));
        assert!(!constant_time_eq(b"abc123", b"abc124"));
        assert!(!constant_time_eq(b"abc123", b"abc12"));
    }

    #[test]
    fn query_params_decode_encoded_values() {
        let params = parse_query_params("state=s%2B1&code=4%2Fabc%3D");
        assert_eq!(params.get("state").map(String::as_str), Some("s+1"));
        assert_eq!(params.get("code").map(String::as_str), Some("4/abc="));
    }

    #[test]
    fn client_id_validation_rejects_secrets_and_malformed_values() {
        assert!(is_valid_google_oauth_client_id(
            "123456-abcdef.apps.googleusercontent.com"
        ));
        assert!(!is_valid_google_oauth_client_id(""));
        assert!(!is_valid_google_oauth_client_id("GOCSPX-fake-secret-value"));
        assert!(!is_valid_google_oauth_client_id(
            "bad id.apps.googleusercontent.com"
        ));
        assert!(!is_valid_google_oauth_client_id("12345.example.com"));
        assert!(!is_valid_google_oauth_client_id(".apps.googleusercontent.com"));
    }

    #[test]
    fn loopback_redirect_uri_compatibility_accepts_localhost_and_127_0_0_1() {
        assert!(is_compatible_loopback_redirect_uri("http://localhost"));
        assert!(is_compatible_loopback_redirect_uri("http://localhost/"));
        assert!(is_compatible_loopback_redirect_uri("http://127.0.0.1"));
        assert!(is_compatible_loopback_redirect_uri("http://127.0.0.1:50401"));
        assert!(!is_compatible_loopback_redirect_uri("https://example.com"));
        assert!(!is_compatible_loopback_redirect_uri("http://127.0.0.1:50401/oauth/callback"));
    }

    #[test]
    fn installed_oauth_json_validates_and_redacts_secret_in_debug() {
        let secret_sentinel = "test-placeholder-never-real";
        let creds = parse_and_validate_installed_oauth_json(
            &sample_installed_json(secret_sentinel),
            Some("gen-lang-client-0223928753"),
            Some("123456-desktop.apps.googleusercontent.com"),
        )
        .expect("valid installed json");
        assert_eq!(creds.client_id, "123456-desktop.apps.googleusercontent.com");
        assert_eq!(creds.project_id, "gen-lang-client-0223928753");
        assert_eq!(creds.token_uri, GOOGLE_TOKEN_ENDPOINT);

        let debug_text = format!("{creds:?}");
        assert!(debug_text.contains("[REDACTED]"));
        assert!(!debug_text.contains(secret_sentinel));
    }

    #[test]
    fn installed_oauth_json_rejects_missing_web_mismatch_and_bad_endpoints() {
        assert!(parse_and_validate_installed_oauth_json("", None, None).is_err());

        let web_json = r#"{"web":{"client_id":"123.apps.googleusercontent.com"}}"#;
        let web_err = parse_and_validate_installed_oauth_json(web_json, None, None).unwrap_err();
        assert!(web_err.contains("web"));

        let wrong_proj = parse_and_validate_installed_oauth_json(
            &sample_installed_json("test-placeholder"),
            Some("other-project"),
            None,
        )
        .unwrap_err();
        assert!(wrong_proj.contains("project_id"));

        let wrong_id = parse_and_validate_installed_oauth_json(
            &sample_installed_json("test-placeholder"),
            Some("gen-lang-client-0223928753"),
            Some("999999-other.apps.googleusercontent.com"),
        )
        .unwrap_err();
        assert!(wrong_id.contains("client_id"));

        let bad_token_uri = sample_installed_json("test-placeholder")
            .replace("https://oauth2.googleapis.com/token", "https://attacker.example/token");
        assert!(parse_and_validate_installed_oauth_json(&bad_token_uri, None, None).is_err());
    }

    #[test]
    fn token_exchange_includes_client_secret_pkce_and_matching_redirect_uri() {
        let secret_sentinel = "test-placeholder-never-real";
        let redirect_uri = build_loopback_redirect_uri(51234);
        let auth_url = build_authorization_url(
            "123456-desktop.apps.googleusercontent.com",
            &redirect_uri,
            "state-xyz",
            "challenge-abc",
        );
        let form = build_token_form_params(
            "123456-desktop.apps.googleusercontent.com",
            secret_sentinel,
            "auth-code-1",
            "verifier-1",
            &redirect_uri,
        );
        assert!(auth_url.contains(&format!("redirect_uri={}", url_encode(&redirect_uri))));
        assert!(form.iter().any(|(k, v)| *k == "client_id" && *v == "123456-desktop.apps.googleusercontent.com"));
        assert!(form.iter().any(|(k, v)| *k == "client_secret" && *v == secret_sentinel));
        assert!(form.iter().any(|(k, v)| *k == "redirect_uri" && *v == redirect_uri));
        assert!(form.iter().any(|(k, v)| *k == "grant_type" && *v == "authorization_code"));
        assert!(form.iter().any(|(k, v)| *k == "code_verifier" && *v == "verifier-1"));
        assert!(form.iter().any(|(k, v)| *k == "code" && *v == "auth-code-1"));
    }

    #[test]
    fn error_sanitizer_never_leaks_secret_or_raw_description() {
        let msg = sanitize_token_error_message(
            "invalid_client",
            "client_secret is missing secret-leak-check",
            "http://127.0.0.1:50000",
        );
        assert!(!msg.contains("secret-leak-check"));
        assert!(msg.contains("oauth-client.json"));
    }

    #[test]
    fn ignores_empty_root_probe_and_validates_jwt_shape() {
        let empty = parse_query_params("");
        assert!(!is_oauth_callback_request(&empty));
        let valid_cb = parse_query_params("state=s1&code=c1");
        assert!(is_oauth_callback_request(&valid_cb));
        assert!(looks_like_jwt("aaa.bbb.ccc"));
        assert!(!looks_like_jwt("not-a-jwt"));
        assert!(!looks_like_jwt("a..c"));
    }

    #[test]
    fn embedded_default_desktop_client_id_is_valid_public_id() {
        let default_id = default_desktop_client_id().expect("valid default desktop client id");
        assert!(is_valid_google_oauth_client_id(&default_id));
        assert!(!default_id.starts_with("GOCSPX-"));
    }
}
