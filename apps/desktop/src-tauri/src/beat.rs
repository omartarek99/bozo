//! Loudness, onsets and tempo.
//!
//! Deliberately free of any audio device, thread or clock so the maths can be
//! tested against synthetic buffers (§8). `audio.rs` feeds it real samples.
//!
//! The method is energy-based onset detection: chop the signal into short
//! blocks, track how loud each one is, and call a beat when a block is sharply
//! louder than the recent average. That is enough to dance to and costs almost
//! nothing — which matters, because §5.6 budgets the whole feature at under 2%
//! of a CPU.
//!
//! **Nothing here retains audio.** Samples become a single energy number per
//! block and are then gone; no buffer of sound is kept, written or sent (§5.6).

/// Samples per analysis block. At 48 kHz this is ~21 ms, short enough to place
/// a beat accurately and long enough to be cheap.
pub const BLOCK: usize = 1024;

/// Blocks of energy history, about a second at 48 kHz.
const HISTORY: usize = 48;

/// Nothing quieter than this counts as sound at all.
const SILENCE_RMS: f32 = 0.0015;

/// Two beats closer together than this are the same beat (250 BPM ceiling).
const MIN_BEAT_GAP_MS: f32 = 240.0;

/// Sustained loudness before Bozo accepts that music is playing (§5.6).
pub const MUSIC_SUSTAIN_MS: f32 = 3000.0;

/// Silence this long means the track has stopped (§5.6: "after 4 s").
pub const MUSIC_STOP_MS: f32 = 4000.0;

/// Inter-onset gaps kept for the tempo estimate.
const TEMPO_WINDOW: usize = 8;

/// What one analysed block tells us.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tick {
    /// Loudness of this block, 0..1-ish.
    pub rms: f32,
    /// A beat landed on this block.
    pub beat: bool,
    /// Current tempo estimate, once there is enough evidence.
    pub bpm: Option<f32>,
    /// Sustained sound has been heard for long enough to call it music.
    pub music: bool,
}

pub struct BeatDetector {
    sample_rate: f32,
    /// How readily a louder-than-average block counts as a beat. Higher is
    /// fussier. Exposed as the "sensitivity" setting (§5.7), inverted.
    threshold: f32,

    /// Partial block being filled from incoming samples.
    pending: Vec<f32>,
    /// Recent block energies, newest last.
    history: Vec<f32>,

    elapsed_ms: f32,
    last_beat_ms: Option<f32>,
    /// Gaps between recent onsets, for the tempo estimate.
    gaps: Vec<f32>,

    /// When the current run of audible sound began.
    loud_since_ms: Option<f32>,
    /// When the current run of silence began.
    quiet_since_ms: Option<f32>,
    music: bool,
}

impl BeatDetector {
    pub fn new(sample_rate: u32) -> Self {
        Self {
            sample_rate: sample_rate as f32,
            threshold: 1.35,
            pending: Vec::with_capacity(BLOCK),
            history: Vec::with_capacity(HISTORY),
            elapsed_ms: 0.0,
            last_beat_ms: None,
            gaps: Vec::with_capacity(TEMPO_WINDOW),
            loud_since_ms: None,
            quiet_since_ms: None,
            music: false,
        }
    }

    /// 0 = dance to almost anything, 1 = only obvious beats.
    pub fn set_sensitivity(&mut self, sensitivity: f32) {
        let s = sensitivity.clamp(0.0, 1.0);
        // A low setting should be *more* eager, so the threshold falls as
        // sensitivity rises toward 1.
        self.threshold = 1.15 + s * 0.6;
    }

    /// Production reads this from `Tick.music`; the tests want it directly.
    #[cfg(test)]
    pub fn is_music(&self) -> bool {
        self.music
    }

    /// Feed interleaved samples. Returns one `Tick` per completed block.
    pub fn push(&mut self, samples: &[f32], channels: usize) -> Vec<Tick> {
        let channels = channels.max(1);
        let mut ticks = Vec::new();

        // Downmix to mono: a beat is a beat in both ears, and one channel of
        // maths is half the work.
        for frame in samples.chunks(channels) {
            let mono = frame.iter().copied().sum::<f32>() / channels as f32;
            self.pending.push(mono);
            if self.pending.len() == BLOCK {
                ticks.push(self.analyse_block());
                self.pending.clear();
            }
        }

        ticks
    }

    fn analyse_block(&mut self) -> Tick {
        let sum_squares: f32 = self.pending.iter().map(|s| s * s).sum();
        let rms = (sum_squares / BLOCK as f32).sqrt();

        let block_ms = (BLOCK as f32 / self.sample_rate) * 1000.0;
        self.elapsed_ms += block_ms;

        let audible = rms > SILENCE_RMS;
        self.track_music(audible, block_ms);

        let beat = self.detect_onset(rms);

        self.history.push(rms);
        if self.history.len() > HISTORY {
            self.history.remove(0);
        }

        Tick {
            rms,
            beat,
            bpm: self.bpm(),
            music: self.music,
        }
    }

    /// Is there sustained sound? §5.6 wants 3 s before dancing, 4 s before stopping.
    fn track_music(&mut self, audible: bool, block_ms: f32) {
        if audible {
            self.quiet_since_ms = None;
            let since = *self.loud_since_ms.get_or_insert(self.elapsed_ms);
            if !self.music && self.elapsed_ms - since >= MUSIC_SUSTAIN_MS {
                self.music = true;
            }
        } else {
            self.loud_since_ms = None;
            let since = *self.quiet_since_ms.get_or_insert(self.elapsed_ms);
            if self.music && self.elapsed_ms - since >= MUSIC_STOP_MS {
                self.music = false;
                self.gaps.clear();
                self.last_beat_ms = None;
            }
        }
        let _ = block_ms;
    }

    fn detect_onset(&mut self, rms: f32) -> bool {
        if rms <= SILENCE_RMS || self.history.len() < HISTORY / 4 {
            return false;
        }

        let mean = self.history.iter().sum::<f32>() / self.history.len() as f32;
        if mean <= 0.0 || rms < mean * self.threshold {
            return false;
        }

        // Too soon after the last one is the same transient, not a new beat.
        if let Some(last) = self.last_beat_ms {
            let gap = self.elapsed_ms - last;
            if gap < MIN_BEAT_GAP_MS {
                return false;
            }
            self.gaps.push(gap);
            if self.gaps.len() > TEMPO_WINDOW {
                self.gaps.remove(0);
            }
        }

        self.last_beat_ms = Some(self.elapsed_ms);
        true
    }

    /// Tempo from the median gap between onsets, folded into a danceable range.
    ///
    /// The median rather than the mean: one missed or doubled beat would drag
    /// an average badly, and tempo only has to be close enough to dance to.
    fn bpm(&self) -> Option<f32> {
        if self.gaps.len() < 3 {
            return None;
        }
        let mut sorted = self.gaps.clone();
        sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let median = sorted[sorted.len() / 2];
        if median <= 0.0 {
            return None;
        }

        let mut bpm = 60_000.0 / median;
        // Half- and double-time land on the same groove; fold to 60..180 so
        // the dance speed stays sane.
        while bpm < 60.0 {
            bpm *= 2.0;
        }
        while bpm > 180.0 {
            bpm /= 2.0;
        }
        Some(bpm)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 48_000;

    /// A click track: a short loud burst every `bpm` beats over quiet noise.
    fn click_track(bpm: f32, seconds: f32, rate: u32) -> Vec<f32> {
        let total = (seconds * rate as f32) as usize;
        let period = (60.0 / bpm * rate as f32) as usize;
        let click_len = rate as usize / 100; // 10 ms

        let mut samples = vec![0.0f32; total];
        for (i, sample) in samples.iter_mut().enumerate() {
            // A quiet bed, so the signal is never pure digital silence.
            *sample = if (i / 64) % 2 == 0 { 0.01 } else { -0.01 };
            if period > 0 && i % period < click_len {
                *sample = if i % 2 == 0 { 0.8 } else { -0.8 };
            }
        }
        samples
    }

    fn run(detector: &mut BeatDetector, samples: &[f32]) -> Vec<Tick> {
        // Fed in realistic chunks rather than all at once, the way a device
        // callback delivers them.
        let mut ticks = Vec::new();
        for chunk in samples.chunks(480) {
            ticks.extend(detector.push(chunk, 1));
        }
        ticks
    }

    #[test]
    fn silence_produces_no_beats_and_no_music() {
        let mut detector = BeatDetector::new(RATE);
        let ticks = run(&mut detector, &vec![0.0f32; RATE as usize * 5]);
        assert!(!ticks.is_empty());
        assert!(ticks.iter().all(|t| !t.beat), "silence should not beat");
        assert!(ticks.iter().all(|t| !t.music), "silence is not music");
        assert!(!detector.is_music());
    }

    #[test]
    fn a_steady_click_track_is_detected_as_music() {
        let mut detector = BeatDetector::new(RATE);
        let ticks = run(&mut detector, &click_track(120.0, 8.0, RATE));
        assert!(detector.is_music());
        // §5.6: not before 3 seconds of sustained sound.
        let first = ticks.iter().position(|t| t.music).expect("music detected");
        let block_ms = (BLOCK as f32 / RATE as f32) * 1000.0;
        let at_ms = first as f32 * block_ms;
        assert!(
            at_ms >= MUSIC_SUSTAIN_MS - block_ms,
            "declared music at {at_ms}ms"
        );
    }

    #[test]
    fn tempo_is_estimated_within_a_danceable_margin() {
        for expected in [90.0f32, 120.0, 140.0] {
            let mut detector = BeatDetector::new(RATE);
            run(&mut detector, &click_track(expected, 12.0, RATE));
            let bpm = detector
                .bpm()
                .unwrap_or_else(|| panic!("no tempo at {expected} BPM"));
            let error = (bpm - expected).abs();
            assert!(
                error < expected * 0.06,
                "estimated {bpm:.1} for a {expected} BPM track"
            );
        }
    }

    #[test]
    fn beats_land_roughly_on_the_clicks() {
        let mut detector = BeatDetector::new(RATE);
        let ticks = run(&mut detector, &click_track(120.0, 10.0, RATE));
        let beats = ticks.iter().filter(|t| t.beat).count();
        // 10 s at 120 BPM is 20 beats; allow for the warm-up before history fills.
        assert!(
            (14..=22).contains(&beats),
            "found {beats} beats in 10 s at 120 BPM"
        );
    }

    #[test]
    fn a_constant_tone_does_not_beat() {
        // Loud but featureless: a fan, a drone, a held note. There is nothing
        // to dance to, so Bozo should not pretend there is.
        let mut detector = BeatDetector::new(RATE);
        let tone: Vec<f32> = (0..RATE as usize * 6)
            .map(|i| (i as f32 * 0.05).sin() * 0.3)
            .collect();
        let ticks = run(&mut detector, &tone);
        let beats = ticks.iter().filter(|t| t.beat).count();
        assert!(beats <= 2, "a steady tone produced {beats} beats");
        // It is still sound, so it still counts as something playing.
        assert!(detector.is_music());
    }

    #[test]
    fn music_stops_after_the_silence_window() {
        let mut detector = BeatDetector::new(RATE);
        run(&mut detector, &click_track(120.0, 6.0, RATE));
        assert!(detector.is_music());

        // §5.6: four seconds of quiet before giving up on the track.
        run(&mut detector, &vec![0.0f32; (RATE as f32 * 2.0) as usize]);
        assert!(detector.is_music(), "two seconds of quiet is just a gap");

        run(&mut detector, &vec![0.0f32; (RATE as f32 * 3.0) as usize]);
        assert!(
            !detector.is_music(),
            "five seconds of quiet means it stopped"
        );
    }

    #[test]
    fn stereo_is_downmixed_rather_than_counted_twice() {
        let mono = click_track(120.0, 6.0, RATE);
        let stereo: Vec<f32> = mono.iter().flat_map(|s| [*s, *s]).collect();

        let mut from_mono = BeatDetector::new(RATE);
        from_mono.push(&mono, 1);

        let mut from_stereo = BeatDetector::new(RATE);
        from_stereo.push(&stereo, 2);

        let a = from_mono.bpm().unwrap_or(0.0);
        let b = from_stereo.bpm().unwrap_or(0.0);
        assert!((a - b).abs() < 1.0, "mono {a:.1} vs stereo {b:.1}");
    }

    #[test]
    fn sensitivity_changes_how_readily_beats_are_called() {
        let samples = click_track(120.0, 10.0, RATE);

        let mut eager = BeatDetector::new(RATE);
        eager.set_sensitivity(0.0);
        let eager_beats = run(&mut eager, &samples).iter().filter(|t| t.beat).count();

        let mut fussy = BeatDetector::new(RATE);
        fussy.set_sensitivity(1.0);
        let fussy_beats = run(&mut fussy, &samples).iter().filter(|t| t.beat).count();

        assert!(
            eager_beats >= fussy_beats,
            "eager {eager_beats} should not find fewer than fussy {fussy_beats}"
        );
    }

    #[test]
    fn tempo_folds_half_and_double_time_into_range() {
        // A very fast click should fold down rather than report 240.
        let mut detector = BeatDetector::new(RATE);
        run(&mut detector, &click_track(240.0, 10.0, RATE));
        if let Some(bpm) = detector.bpm() {
            assert!((60.0..=180.0).contains(&bpm), "folded tempo was {bpm}");
        }
    }

    #[test]
    fn partial_blocks_are_carried_between_calls() {
        // Device callbacks do not arrive in neat multiples of the block size.
        let mut detector = BeatDetector::new(RATE);
        let total: usize = (0..10).map(|_| detector.push(&[0.05; 300], 1).len()).sum();
        // 3000 samples is two whole 1024-sample blocks, with a remainder held.
        assert_eq!(total, 2);
    }
}
