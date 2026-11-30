//! Listening to what the computer is playing (§5.6).
//!
//! Captures the **output** device via WASAPI loopback — what you hear, not
//! what your microphone hears. cpal turns on `AUDCLNT_STREAMFLAGS_LOOPBACK`
//! automatically when an input stream is opened on a render device, so this is
//! the whole trick.
//!
//! **Privacy (§5.6).** Audio is reduced to a loudness number per 21 ms block
//! inside the device callback and then discarded. No sound is buffered beyond
//! that block, written to disk, or sent anywhere. Turning the feature off stops
//! the thread and closes the device rather than leaving it idling.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::beat::{BeatDetector, Tick};
use crate::media::{self, TrackWatch};

/// §5.6: "emits events to the frontend at about 30 Hz at most".
const MAX_EVENT_HZ: u64 = 30;
const MIN_EVENT_GAP: Duration = Duration::from_millis(1000 / MAX_EVENT_HZ);

/// How often the media session is polled for the track name. Cheap, but it is
/// a COM round trip, so not every block.
const TRACK_POLL: Duration = Duration::from_millis(1500);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicLevel {
    /// Loudness, 0..1-ish. Drives the ear-piece glow.
    pub rms: f32,
    /// A beat landed. Drives the antenna flash and the dance frame.
    pub beat: bool,
    pub bpm: Option<f32>,
    /// Sustained sound is playing.
    pub music: bool,
}

#[derive(Default)]
pub struct MusicState {
    running: AtomicBool,
    stop: Mutex<Option<SyncSender<()>>>,
}

impl MusicState {
    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Relaxed)
    }
}

/// Start listening. Idempotent: calling it twice leaves one thread running.
#[tauri::command]
pub fn start_music<R: Runtime>(app: AppHandle<R>, sensitivity: Option<f32>) -> Result<(), String> {
    let state = app.state::<MusicState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Ok(());
    }

    let (stop_tx, stop_rx) = sync_channel::<()>(1);
    *state.stop.lock().map_err(|e| e.to_string())? = Some(stop_tx);

    let sensitivity = sensitivity.unwrap_or(0.5);
    let handle = app.clone();

    std::thread::spawn(move || {
        if let Err(error) = listen(&handle, sensitivity, stop_rx) {
            let _ = handle.emit("bozo://music/error", error.clone());
        }
        if let Some(state) = handle.try_state::<MusicState>() {
            state.running.store(false, Ordering::SeqCst);
        }
        let _ = handle.emit(
            "bozo://music/level",
            MusicLevel {
                rms: 0.0,
                beat: false,
                bpm: None,
                music: false,
            },
        );
    });

    Ok(())
}

/// Stop listening and close the device (§5.6: when off, the thread stops).
#[tauri::command]
pub fn stop_music<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let state = app.state::<MusicState>();
    state.running.store(false, Ordering::SeqCst);
    if let Some(stop) = state.stop.lock().map_err(|e| e.to_string())?.take() {
        let _ = stop.try_send(());
    }
    Ok(())
}

#[tauri::command]
pub fn music_running<R: Runtime>(app: AppHandle<R>) -> bool {
    app.state::<MusicState>().is_running()
}

/// Build the loopback stream and pump analysis results out until told to stop.
fn listen<R: Runtime>(
    app: &AppHandle<R>,
    sensitivity: f32,
    stop_rx: Receiver<()>,
) -> Result<String, String> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or_else(|| "no audio output device to listen to".to_string())?;

    let config = device
        .default_output_config()
        .map_err(|e| format!("could not read the output format: {e}"))?;

    let sample_rate = config.sample_rate();
    let channels = config.channels() as usize;

    let mut detector = BeatDetector::new(sample_rate);
    detector.set_sensitivity(sensitivity);

    // Bounded, and dropped on overflow: the device callback is realtime and
    // must never block waiting for the UI to keep up.
    let (tick_tx, tick_rx) = sync_channel::<Tick>(64);

    let stream_config: cpal::StreamConfig = config.clone().into();
    let error_flag = Arc::new(AtomicBool::new(false));
    let on_error = {
        let flag = error_flag.clone();
        move |_: cpal::StreamError| flag.store(true, Ordering::Relaxed)
    };

    // Opening an *input* stream on the *output* device is what makes this
    // loopback rather than microphone capture.
    let stream = device
        .build_input_stream(
            &stream_config,
            move |data: &[f32], _: &cpal::InputCallbackInfo| {
                for tick in detector.push(data, channels) {
                    match tick_tx.try_send(tick) {
                        Ok(()) | Err(TrySendError::Full(_)) => {}
                        Err(TrySendError::Disconnected(_)) => return,
                    }
                }
            },
            on_error,
            None,
        )
        .map_err(|e| format!("could not listen to the speakers: {e}"))?;

    stream
        .play()
        .map_err(|e| format!("could not start listening: {e}"))?;

    let mut watch = TrackWatch::default();
    let mut last_event = Instant::now() - MIN_EVENT_GAP;
    let mut last_track_poll = Instant::now() - TRACK_POLL;
    let mut was_music = false;

    loop {
        if stop_rx.try_recv().is_ok() {
            return Ok("stopped".into());
        }
        if error_flag.load(Ordering::Relaxed) {
            return Err("the audio device went away".into());
        }

        let Ok(tick) = tick_rx.recv_timeout(Duration::from_millis(200)) else {
            // No audio arriving is normal when nothing is playing.
            continue;
        };

        // A beat is the whole point, so it is never throttled away; quiet
        // level updates are capped at 30 Hz.
        let now = Instant::now();
        if tick.beat || tick.music != was_music || now.duration_since(last_event) >= MIN_EVENT_GAP {
            last_event = now;
            let _ = app.emit(
                "bozo://music/level",
                MusicLevel {
                    rms: tick.rms,
                    beat: tick.beat,
                    bpm: tick.bpm,
                    music: tick.music,
                },
            );
        }

        if tick.music != was_music {
            was_music = tick.music;
            if !tick.music {
                watch.forget();
            }
        }

        // Announce a track at most once (§5.6).
        if tick.music && now.duration_since(last_track_poll) >= TRACK_POLL {
            last_track_poll = now;
            if let Some(track) = watch.observe(media::now_playing()) {
                let _ = app.emit("bozo://music/track", track);
            }
        }
    }
}

/// Which output device Bozo is listening to, for Settings.
#[tauri::command]
pub fn audio_output_name() -> Option<String> {
    let host = cpal::default_host();
    let device = host.default_output_device()?;
    device
        .description()
        .ok()
        .map(|description| description.name().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_event_rate_is_capped_at_thirty_hertz() {
        // §5.6 budgets the frontend at ~30 Hz.
        assert_eq!(MAX_EVENT_HZ, 30);
        assert!(MIN_EVENT_GAP >= Duration::from_millis(33));
    }

    /// Opens the real default output device in loopback mode.
    ///
    /// Ignored by default: it needs an audio device and CI has none. Run with
    /// `cargo test -- --ignored audio::tests::loopback` on a desktop.
    #[test]
    #[ignore = "needs a real audio output device"]
    fn loopback_capture_opens_on_the_output_device() {
        let host = cpal::default_host();
        let device = host
            .default_output_device()
            .expect("a default output device");
        let config = device.default_output_config().expect("an output format");

        let captured = Arc::new(AtomicBool::new(false));
        let flag = captured.clone();

        let stream = device
            .build_input_stream(
                &config.clone().into(),
                move |data: &[f32], _: &cpal::InputCallbackInfo| {
                    if !data.is_empty() {
                        flag.store(true, Ordering::Relaxed);
                    }
                },
                |error| panic!("stream error: {error}"),
                None,
            )
            .expect("loopback stream on the output device");

        stream.play().expect("play");
        std::thread::sleep(Duration::from_millis(600));
        drop(stream);

        assert!(
            captured.load(Ordering::Relaxed),
            "no callback fired; loopback did not deliver samples"
        );
    }
}
