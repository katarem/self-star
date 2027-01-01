//! Turns the raw samples of one microphone channel into pitch frames.

use serde::{Deserialize, Serialize};

use crate::PitchDetector;

pub const HOP_MS: f64 = 10.0;
const WINDOW_MS: f64 = 42.0;
const TARGET_RATE: u32 = 24_000;
/// Quieter input (about -46 dBFS) is treated as silence, which also hides distant speakers.
const MIN_RMS: f32 = 0.005;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    /// Root mean square of the window, from 0 to 1.
    pub level: f32,
    /// Fractional MIDI note, if somebody is singing.
    pub midi: Option<f32>,
    /// Time from the centre of the window to the last sample received so far.
    pub age_ms: f64,
}

/// Analyses one channel of an interleaved stream. Every device channel gets its own analyzer,
/// so a stereo receiver with a microphone per channel serves two players.
pub struct ChannelAnalyzer {
    channel: usize,
    channels: usize,
    decimation: usize,
    rate: f64,
    accumulated: f32,
    accumulated_count: usize,
    buffer: Vec<f32>,
    window: usize,
    hop: usize,
    detector: PitchDetector,
}

impl ChannelAnalyzer {
    pub fn new(sample_rate: u32, channels: usize, channel: usize) -> Self {
        assert!(channel < channels, "channel {channel} of {channels}");
        // Voice pitch needs little bandwidth and YIN's cost grows with the square of the rate.
        let decimation = (sample_rate / TARGET_RATE).max(1) as usize;
        let rate = f64::from(sample_rate) / decimation as f64;
        let detector = PitchDetector::new(rate as f32);
        Self {
            channel,
            channels,
            decimation,
            rate,
            accumulated: 0.0,
            accumulated_count: 0,
            buffer: Vec::new(),
            window: ((rate * WINDOW_MS / 1000.0) as usize).max(detector.min_window()),
            hop: (rate * HOP_MS / 1000.0).round() as usize,
            detector,
        }
    }

    pub fn process(&mut self, interleaved: &[f32], mut on_frame: impl FnMut(Frame)) {
        for sample in interleaved.iter().skip(self.channel).step_by(self.channels) {
            self.accumulated += sample;
            self.accumulated_count += 1;
            if self.accumulated_count == self.decimation {
                self.buffer.push(self.accumulated / self.decimation as f32);
                self.accumulated = 0.0;
                self.accumulated_count = 0;
            }
        }

        let mut start = 0;
        while start + self.window <= self.buffer.len() {
            let window = &self.buffer[start..start + self.window];
            let level = (window.iter().map(|s| s * s).sum::<f32>() / window.len() as f32).sqrt();
            let midi = if level >= MIN_RMS {
                self.detector.detect(window)
            } else {
                None
            };
            let samples_after = self.buffer.len() - start - self.window / 2;
            on_frame(Frame {
                level,
                midi,
                age_ms: samples_after as f64 * 1000.0 / self.rate,
            });
            start += self.hop;
        }
        self.buffer.drain(..start);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    #[test]
    fn channels_of_one_device_are_independent() {
        let interleaved: Vec<f32> = (0..48_000)
            .flat_map(|i| {
                let time = i as f32 / 48_000.0;
                [
                    0.3 * (TAU * 220.0 * time).sin(),
                    0.3 * (TAU * 329.63 * time).sin(),
                ]
            })
            .collect();
        for (channel, expected) in [(0, 57.0), (1, 64.0)] {
            let mut analyzer = ChannelAnalyzer::new(48_000, 2, channel);
            let mut frames = Vec::new();
            for block in interleaved.chunks(960) {
                analyzer.process(block, |frame| frames.push(frame));
            }
            assert!(frames.len() > 90, "{} frames", frames.len());
            for frame in frames {
                assert!((frame.midi.unwrap() - expected).abs() < 0.1);
            }
        }
    }

    #[test]
    fn frame_age_points_to_the_window_centre() {
        let mut analyzer = ChannelAnalyzer::new(24_000, 1, 0);
        let mut ages = Vec::new();
        analyzer.process(&vec![0.0; 24_000], |frame| ages.push(frame.age_ms));
        assert!((ages[0] - 979.0).abs() < 1.0);
        assert!((ages[0] - ages[1] - HOP_MS).abs() < 0.01);
    }
}
