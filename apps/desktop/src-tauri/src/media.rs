//! What's playing, from the Windows media session (§5.6).
//!
//! Reads the title and artist that Spotify, a browser, VLC and anything else
//! that registers a transport session already publish to Windows — the same
//! data the volume flyout shows. Read-only: Bozo never controls playback.
//!
//! This stays on the computer. It is used to put a track name in a speech
//! bubble, and is never sent anywhere (see docs/PRIVACY.md).

use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NowPlaying {
    pub title: String,
    pub artist: String,
    /// True when the session reports actively playing, rather than paused.
    pub playing: bool,
}

impl NowPlaying {
    pub fn is_empty(&self) -> bool {
        self.title.trim().is_empty()
    }

    /// Identity of a track, for "announce each one only once" (§5.6).
    pub fn key(&self) -> String {
        format!("{}\u{1}{}", self.title.trim(), self.artist.trim())
    }
}

#[cfg(windows)]
pub fn now_playing() -> Option<NowPlaying> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager as SessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
    };

    // Each call is a fresh request: sessions come and go as apps start and
    // stop, and holding a stale manager would report a track that has ended.
    let manager = SessionManager::RequestAsync().ok()?.get().ok()?;
    let session = manager.GetCurrentSession().ok()?;

    let properties = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let title = properties
        .Title()
        .map(|t| t.to_string())
        .unwrap_or_default();
    let artist = properties
        .Artist()
        .map(|a| a.to_string())
        .unwrap_or_default();

    let playing = session
        .GetPlaybackInfo()
        .and_then(|info| info.PlaybackStatus())
        .map(|status| status == PlaybackStatus::Playing)
        .unwrap_or(false);

    let track = NowPlaying {
        title,
        artist,
        playing,
    };
    (!track.is_empty()).then_some(track)
}

#[cfg(not(windows))]
pub fn now_playing() -> Option<NowPlaying> {
    None
}

/// The track Bozo is currently aware of, so each one is mentioned once.
#[derive(Default)]
pub struct TrackWatch {
    announced: Option<String>,
}

impl TrackWatch {
    /// Returns the track when it is new and worth announcing.
    pub fn observe(&mut self, track: Option<NowPlaying>) -> Option<NowPlaying> {
        let Some(track) = track else {
            // Nothing playing: forget, so the same song announces again when
            // it comes back after a gap.
            self.announced = None;
            return None;
        };

        if !track.playing || track.is_empty() {
            return None;
        }

        let key = track.key();
        if self.announced.as_deref() == Some(key.as_str()) {
            return None;
        }
        self.announced = Some(key);
        Some(track)
    }

    pub fn forget(&mut self) {
        self.announced = None;
    }
}

/// Read what is playing right now.
#[tauri::command]
pub fn current_track() -> Option<NowPlaying> {
    now_playing()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(title: &str, artist: &str, playing: bool) -> NowPlaying {
        NowPlaying {
            title: title.into(),
            artist: artist.into(),
            playing,
        }
    }

    #[test]
    fn a_new_track_is_announced_once() {
        let mut watch = TrackWatch::default();
        let first = track("Blue Monday", "New Order", true);

        assert_eq!(watch.observe(Some(first.clone())), Some(first.clone()));
        // §5.6: at most once per track.
        assert_eq!(watch.observe(Some(first.clone())), None);
        assert_eq!(watch.observe(Some(first)), None);
    }

    #[test]
    fn changing_track_announces_again() {
        let mut watch = TrackWatch::default();
        watch.observe(Some(track("One", "A", true)));
        assert!(watch.observe(Some(track("Two", "A", true))).is_some());
    }

    #[test]
    fn the_same_title_by_a_different_artist_is_a_different_track() {
        let mut watch = TrackWatch::default();
        watch.observe(Some(track("Crazy", "Gnarls Barkley", true)));
        assert!(watch
            .observe(Some(track("Crazy", "Patsy Cline", true)))
            .is_some());
    }

    #[test]
    fn a_paused_session_is_not_announced() {
        let mut watch = TrackWatch::default();
        assert_eq!(watch.observe(Some(track("Paused", "A", false))), None);
    }

    #[test]
    fn a_track_with_no_title_is_not_announced() {
        // Some sessions publish an empty title briefly while loading.
        let mut watch = TrackWatch::default();
        assert_eq!(watch.observe(Some(track("", "", true))), None);
        assert_eq!(watch.observe(Some(track("   ", "A", true))), None);
    }

    #[test]
    fn a_track_announces_again_after_playback_stopped() {
        let mut watch = TrackWatch::default();
        let song = track("Repeat", "A", true);
        assert!(watch.observe(Some(song.clone())).is_some());
        // Nothing playing at all clears the memory.
        assert_eq!(watch.observe(None), None);
        assert!(watch.observe(Some(song)).is_some());
    }
}
