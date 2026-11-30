//! API keys, kept in Windows Credential Manager.
//!
//! Keys are written here and read here. They are never returned to the webview,
//! never put in the settings file, and never written to a log — §5.8. The only
//! things the frontend can learn are whether a key exists and what its last
//! four characters are, which is enough to render a masked field.
//!
//! Two slots, because Bozo can think with either Anthropic or any
//! OpenAI-compatible endpoint:
//!
//!  * `anthropic-api-key` — Claude, the default.
//!  * `openai-compatible-key` — a free cloud tier such as Groq or OpenRouter.
//!    A local runner like Ollama needs no key at all, so this slot stays empty.

use keyring::Entry;

const SERVICE: &str = "xyz.bozo.desktop";

/// Which key slot a call refers to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Slot {
    Anthropic,
    OpenAiCompatible,
}

impl Slot {
    fn account(self) -> &'static str {
        match self {
            Slot::Anthropic => "anthropic-api-key",
            Slot::OpenAiCompatible => "openai-compatible-key",
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum SecretError {
    #[error("no API key is stored")]
    Missing,
    #[error("that does not look like an API key")]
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

fn entry(slot: Slot) -> Result<Entry, SecretError> {
    Entry::new(SERVICE, slot.account()).map_err(SecretError::from)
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

/// The same check, relaxed for third-party providers.
///
/// Groq keys start `gsk_`, OpenRouter `sk-or-`, and a self-hosted gateway can
/// use anything at all, so this only insists on something key-shaped: long
/// enough, and free of whitespace that would mean two things got pasted.
pub fn looks_like_foreign_key(candidate: &str) -> bool {
    let trimmed = candidate.trim();
    trimmed.len() >= 16 && !trimmed.contains(char::is_whitespace) && !trimmed.starts_with("http")
}

pub fn store(slot: Slot, key: &str) -> Result<(), SecretError> {
    let key = key.trim();
    let acceptable = match slot {
        Slot::Anthropic => looks_like_key(key),
        Slot::OpenAiCompatible => looks_like_foreign_key(key),
    };
    if !acceptable {
        return Err(SecretError::Malformed);
    }
    entry(slot)?.set_password(key).map_err(SecretError::from)
}

pub fn load(slot: Slot) -> Result<String, SecretError> {
    entry(slot)?.get_password().map_err(SecretError::from)
}

pub fn clear(slot: Slot) -> Result<(), SecretError> {
    match entry(slot)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(other) => Err(SecretError::Store(other.to_string())),
    }
}

pub fn exists(slot: Slot) -> bool {
    load(slot).is_ok()
}

/// Last four characters, for a masked settings field. Never the whole key.
pub fn hint(slot: Slot) -> Option<String> {
    let key = load(slot).ok()?;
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
    fn accepts_a_plausible_anthropic_key() {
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
    fn foreign_keys_are_allowed_their_own_prefixes() {
        // Groq, OpenRouter and a self-hosted gateway all look different, so
        // the Anthropic prefix rule must not be applied to them.
        assert!(looks_like_foreign_key("gsk_AAAABBBBCCCCDDDDEEEE"));
        assert!(looks_like_foreign_key("sk-or-v1-AAAABBBBCCCCDDDD"));
        assert!(looks_like_foreign_key("my-gateway-token-123456"));

        assert!(!looks_like_foreign_key("short"));
        assert!(!looks_like_foreign_key("two things AAAABBBBCCCC"));
        assert!(!looks_like_foreign_key("http://localhost:11434/v1"));
    }

    #[test]
    fn storing_junk_is_refused_before_it_reaches_the_keychain() {
        assert!(matches!(
            store(Slot::Anthropic, "nope"),
            Err(SecretError::Malformed)
        ));
        assert!(matches!(
            store(Slot::OpenAiCompatible, "nope"),
            Err(SecretError::Malformed)
        ));
    }

    #[test]
    fn the_two_slots_are_distinct() {
        assert_ne!(Slot::Anthropic.account(), Slot::OpenAiCompatible.account());
    }

    /// Round-trips through the real Credential Manager. Ignored by default so
    /// CI and a normal `cargo test` never touch the developer's credentials;
    /// run with `cargo test -- --ignored` to exercise it.
    #[test]
    #[ignore = "touches the real Windows Credential Manager"]
    fn round_trips_through_the_credential_store() {
        let key = "sk-ant-test-AAAABBBBCCCCDDDDEEEE";
        store(Slot::Anthropic, key).expect("store");
        assert_eq!(load(Slot::Anthropic).expect("load"), key);
        assert_eq!(hint(Slot::Anthropic).as_deref(), Some("EEEE"));
        clear(Slot::Anthropic).expect("clear");
        assert!(!exists(Slot::Anthropic));
        // Clearing twice must not error.
        clear(Slot::Anthropic).expect("second clear");
    }
}
