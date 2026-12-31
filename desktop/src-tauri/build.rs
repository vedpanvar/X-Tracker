use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn find_oauth_client_json(manifest_dir: &Path) -> Option<PathBuf> {
    let explicit = manifest_dir.join("oauth-client.json");
    if explicit.is_file() {
        return Some(explicit);
    }

    // Also allow dropping Google Cloud's unmodified downloaded file directly into desktop/src-tauri/
    // without requiring the user to rename or edit it.
    let mut matches: Vec<PathBuf> = fs::read_dir(manifest_dir)
        .ok()?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| {
            if !path.is_file() {
                return false;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                return false;
            };
            name.starts_with("client_secret") && name.ends_with(".json")
        })
        .collect();

    matches.sort();
    if matches.len() == 1 {
        return matches.into_iter().next();
    }
    if matches.len() > 1 {
        println!(
            "cargo:warning=Multiple client_secret*.json files found in desktop/src-tauri/. Keep only one or rename the intended file to oauth-client.json."
        );
    }
    None
}

fn main() {
    println!("cargo:rerun-if-changed=.");
    println!("cargo:rerun-if-changed=oauth-client.json");
    println!("cargo:rerun-if-changed=../oauth-config.json");

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    let out_file = out_dir.join("oauth-client.json");

    if let Some(source_path) = find_oauth_client_json(&manifest_dir) {
        let contents = fs::read_to_string(&source_path)
            .expect("Failed to read desktop OAuth client JSON file");
        fs::write(&out_file, contents).expect("Failed to write embedded oauth-client.json");
        let file_name = source_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("oauth-client.json");
        println!("cargo:rerun-if-changed={file_name}");
        println!("cargo:rustc-env=XTRACKER_OAUTH_CLIENT_EMBEDDED=1");
    } else {
        fs::write(&out_file, "").expect("Failed to write empty embedded oauth-client.json");
        println!("cargo:rustc-env=XTRACKER_OAUTH_CLIENT_EMBEDDED=0");
        println!(
            "cargo:warning=No Google Desktop OAuth JSON found in desktop/src-tauri/. Place oauth-client.json (or Google Cloud's unmodified client_secret_*.json) in desktop/src-tauri/ before building a production installer."
        );
    }

    tauri_build::build()
}
