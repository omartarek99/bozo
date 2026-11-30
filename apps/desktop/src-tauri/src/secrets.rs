//! The Anthropic API key, kept in Windows Credential Manager.
//!
//! The key is written here and read here. It is never returned to the webview,
//! never put in the settings file, and never written to a log — §5.8. The only
//! things the frontend can learn are whether a key exists and what its last
//! four characters are, which is enough to render a masked field.

use keyring::Entry;

const SERVICE: &str = "xyz.bozo.desktop";
const ACCOUNT: &str = "anthropic-api-key";

#[derive(Debug, thiserror::Error)]
pub enum SecretError {
    #[error("no API key is stored")]
    Missing,
    #[error("that does not look like an Anthropic API key")]
    Malformed,
    #[error("Windows Credential Manager said: {0}")]
    Store(String),
}

impl From<keyring::Error> for SecretError {
    fn from(error: keyring::Error) -> Self {
        match error {
            keyring::Error::NoEntry => SecretError::Missing,
            other => SecretError::Store(other.to_string()),
        }
    }
}

fn entry() -> Result<Entry, SecretError> {
    Entry::new(SERVICE, ACCOUNT).map_err(SecretError::from)
}

/// Rejects obvious non-keys before they reach the network.
///
/// Deliberately loose: it catches an empty box or a pasted URL, but does not
/// try to out-guess Anthropic's key format. The real check is `test_api_key`,
/// which asks the API.
pub fn looks_like_key(candidate: &str) -> bool {
    let trimmed = candidate.trim();
    trimmed.len() >= 20
        && trimmed.starts_with("sk-")
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub fn store(key: &str) -> Result<(), SecretError> {
    let key = key.trim();
    if !looks_like_key(key) {
        return Err(SecretError::Malformed);
    }
    entry()?.set_password(key).map_err(SecretError::from)
}

pub fn load() -> Result<String, SecretError> {
    entry()?.get_password().map_err(SecretError::from)
}

pub fn clear() -> Result<(), SecretError> {
    match entry()?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(other) => Err(SecretError::Store(other.to_string())),
    }
}

pub fn exists() -> bool {
    load().is_ok()
}

/// Last four characters, for a masked settings field. Never the whole key.
pub fn hint() -> Option<String> {
    let key = load().ok()?;
    let tail: String = key
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    Some(tail)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_a_plausible_key() {
        assert!(looks_like_key("sk-ant-api03-AAAABBBBCCCCDDDDEEEE"));
        assert!(looks_like_key("  sk-ant-api03-AAAABBBBCCCCDDDDEEEE  "));
    }

    #[test]
    fn rejects_junk() {
        assert!(!looks_like_key(""));
        assert!(!looks_like_key("   "));
        assert!(!looks_like_key("hunter2"));
        // Too short.
        assert!(!looks_like_key("sk-ant-1"));
        // Missing the prefix.
        assert!(!looks_like_key("ant-api03-AAAABBBBCCCCDDDDEEEE"));
        // A pasted URL, which is a common mis-paste.
        assert!(!looks_like_key(
            "https://console.anthropic.com/settings/keys"
        ));
        // Whitespace in the middle means two things got pasted.
        assert!(!looks_like_key("sk-ant-api03-AAAA BBBBCCCCDDDDEEEE"));
    }

    #[test]
    fn storing_junk_is_refused_before_it_reaches_the_keychain() {
        assert!(matches!(store("nope"), Err(SecretError::Malformed)));
    }

    /// Round-trips through the real Credential Manager. Ignored by default so
    /// CI and a normal `cargo test` never touch the developer's credentials;
    /// run with `cargo test -- --ignored` to exercise it.
    #[test]
    #[ignore = "touches the real Windows Credential Manager"]
    fn round_trips_through_the_credential_store() {
        let key = "sk-ant-test-AAAABBBBCCCCDDDDEEEE";
        store(key).expect("store");
        assert_eq!(load().expect("load"), key);
        assert_eq!(hint().as_deref(), Some("EEEE"));
        clear().expect("clear");
        assert!(!exists());
        // Clearing twice must not error.
        clear().expect("second clear");
    }
}
