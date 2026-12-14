//! Release signing invariants.
//!
//! Bozo only installs an update whose signature verifies against the public
//! key baked into `tauri.conf.json`. If that key and the key CI signs with
//! ever drift apart, every installed copy silently refuses every update — and
//! nothing says so until a user complains. These tests catch it at build time
//! instead.

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    fn config() -> serde_json::Value {
        let raw =
            std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("tauri.conf.json"))
                .expect("tauri.conf.json");
        serde_json::from_str(&raw).expect("valid JSON")
    }

    /// The raw key as it sits in the config: Tauri stores the whole minisign
    /// public-key *file* base64-encoded, not the key line on its own.
    fn configured_key() -> String {
        config()["plugins"]["updater"]["pubkey"]
            .as_str()
            .expect("an updater public key")
            .to_string()
    }

    /// Unwrap that into the minisign text form `PublicKey::decode` wants.
    fn public_key() -> String {
        use base64::Engine as _;
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(configured_key().trim())
            .expect("the configured public key is base64");
        String::from_utf8(decoded).expect("the decoded public key is text")
    }

    #[test]
    fn the_updater_is_configured_to_verify_signatures() {
        let updater = &config()["plugins"]["updater"];
        assert_eq!(updater["active"], serde_json::json!(true));

        assert!(
            !configured_key().is_empty(),
            "no public key: updates would be unsigned"
        );

        // A real minisign key, not a leftover placeholder.
        minisign_verify::PublicKey::decode(&public_key())
            .expect("the configured public key is not a valid minisign key");
    }

    #[test]
    fn update_artifacts_are_produced_and_the_endpoint_is_https() {
        let bundle = &config()["bundle"];
        assert_eq!(
            bundle["createUpdaterArtifacts"],
            serde_json::json!(true),
            "without this there is no .sig and the updater has nothing to verify"
        );

        let endpoints = config()["plugins"]["updater"]["endpoints"]
            .as_array()
            .expect("at least one update endpoint")
            .clone();
        assert!(!endpoints.is_empty());
        for endpoint in endpoints {
            let url = endpoint.as_str().expect("a URL string");
            assert!(
                url.starts_with("https://"),
                "update endpoint is not HTTPS: {url}"
            );
        }
    }

    #[test]
    fn the_installer_is_per_user_so_it_needs_no_admin_rights() {
        // §5.8: "Per-user install, with no admin rights needed."
        let nsis = &config()["bundle"]["windows"]["nsis"];
        assert_eq!(nsis["installMode"], serde_json::json!("currentUser"));
    }

    fn bundle_dir() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("release")
            .join("bundle")
            .join("nsis")
    }

    /// Verifies a real built installer against the configured public key.
    ///
    /// Skips when there is no release bundle, so a plain `cargo test` after a
    /// debug build still passes; it does the real check whenever a release has
    /// been built, which is exactly when getting this wrong would matter.
    #[test]
    fn a_built_installer_verifies_against_the_configured_key() {
        let dir = bundle_dir();
        let Ok(entries) = std::fs::read_dir(&dir) else {
            eprintln!("no release bundle at {}; skipping", dir.display());
            return;
        };

        let mut signature_path = None;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.file_name().is_some_and(|name| {
                name == std::ffi::OsStr::new(&format!(
                    "Bozo_{}_x64-setup.exe.sig",
                    env!("CARGO_PKG_VERSION")
                ))
            }) {
                signature_path = Some(path);
                break;
            }
        }

        let Some(signature_path) = signature_path else {
            eprintln!("no .sig in {}; skipping", dir.display());
            return;
        };

        let installer_path = signature_path.with_extension("");
        let installer = std::fs::read(&installer_path)
            .unwrap_or_else(|e| panic!("reading {}: {e}", installer_path.display()));
        let signature_text = std::fs::read_to_string(&signature_path).expect("the .sig file");

        // The .sig holds base64-wrapped minisign output.
        use base64::Engine as _;
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(signature_text.trim())
            .expect("the .sig is base64");
        let signature_body = String::from_utf8(decoded).expect("the signature is text");

        let key = minisign_verify::PublicKey::decode(&public_key()).expect("public key");
        let signature =
            minisign_verify::Signature::decode(&signature_body).expect("a minisign signature");

        key.verify(&installer, &signature, false)
            .unwrap_or_else(|e| {
                panic!(
                    "the built installer does not verify against the public key in \
                 tauri.conf.json ({e}). Every installed copy of Bozo would refuse \
                 this update."
                )
            });
    }
}
