//! What a replay keeps from a running session: every microphone sample and every clock update.

use std::time::Instant;

use serde::Serialize;

/// One microphone sample taken while the song plays.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameSample {
    /// Song position the sample was attributed to, after latency correction.
    pub position_ms: f64,
    pub microphone: usize,
    pub level: f32,
    pub midi: Option<f32>,
    pub on_pitch: bool,
    /// Line and note the position falls in, if any.
    pub line: Option<usize>,
    pub note: Option<usize>,
}

/// One clock update received from the page, with the positions of both audio elements.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClockSample {
    /// Milliseconds since the session started.
    pub wall_ms: f64,
    pub music_ms: f64,
    /// Position of the guide vocal, if it is playing.
    pub guide_ms: Option<f64>,
    pub playing: bool,
}

#[derive(Debug, Serialize)]
pub struct Recorder {
    #[serde(skip)]
    started: Instant,
    pub frames: Vec<FrameSample>,
    pub clocks: Vec<ClockSample>,
}

impl Recorder {
    pub fn new(started: Instant) -> Self {
        Self {
            started,
            frames: Vec::new(),
            clocks: Vec::new(),
        }
    }

    pub fn push_frame(&mut self, sample: FrameSample) {
        self.frames.push(sample);
    }

    pub fn push_clock(&mut self, at: Instant, music_ms: f64, guide_ms: Option<f64>, playing: bool) {
        let wall_ms = match at.checked_duration_since(self.started) {
            Some(elapsed) => elapsed.as_secs_f64() * 1000.0,
            None => 0.0,
        };
        self.clocks.push(ClockSample {
            wall_ms,
            music_ms,
            guide_ms,
            playing,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn clock_updates_are_timed_from_the_start_of_the_session() {
        let start = Instant::now();
        let mut recorder = Recorder::new(start);
        recorder.push_clock(
            start + Duration::from_millis(250),
            1000.0,
            Some(1010.0),
            true,
        );
        let sample = recorder.clocks[0];
        assert!((sample.wall_ms - 250.0).abs() < 0.001);
        assert_eq!(sample.guide_ms, Some(1010.0));
    }

    #[test]
    fn an_update_before_the_start_is_placed_at_zero() {
        let start = Instant::now();
        let mut recorder = Recorder::new(start + Duration::from_millis(10));
        recorder.push_clock(start, 0.0, None, false);
        assert_eq!(recorder.clocks[0].wall_ms, 0.0);
    }
}
