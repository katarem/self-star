//! Monophonic pitch detection with the YIN algorithm (de Cheveigné & Kawahara, 2002).

const MIN_HZ: f32 = 70.0;
const MAX_HZ: f32 = 1100.0;
const THRESHOLD: f32 = 0.15;
/// Best dip still accepted as voiced when none is below `THRESHOLD`.
const MAX_APERIODICITY: f32 = 0.3;

pub struct PitchDetector {
    sample_rate: f32,
    min_lag: usize,
    max_lag: usize,
    difference: Vec<f32>,
}

impl PitchDetector {
    pub fn new(sample_rate: f32) -> Self {
        let max_lag = (sample_rate / MIN_HZ).ceil() as usize + 1;
        Self {
            sample_rate,
            min_lag: (sample_rate / MAX_HZ).floor().max(2.0) as usize,
            max_lag,
            difference: vec![0.0; max_lag + 1],
        }
    }

    /// Smallest window that contains two periods of the lowest detectable pitch.
    pub fn min_window(&self) -> usize {
        self.max_lag * 2
    }

    /// Returns the pitch as a fractional MIDI note, or `None` if the window is not voiced.
    pub fn detect(&mut self, window: &[f32]) -> Option<f32> {
        if window.len() < self.min_window() {
            return None;
        }
        self.fill_normalized_difference(window);
        let lag = self.find_period()?;
        let hz = self.sample_rate / self.refine(lag);
        Some(69.0 + 12.0 * (hz / 440.0).log2())
    }

    fn fill_normalized_difference(&mut self, window: &[f32]) {
        let size = window.len() - self.max_lag;
        let base = &window[..size];
        let mut sum = 0.0;
        self.difference[0] = 1.0;
        for lag in 1..=self.max_lag {
            let shifted = &window[lag..lag + size];
            let difference = squared_distance(base, shifted);
            sum += difference;
            self.difference[lag] = if sum > 0.0 {
                difference * lag as f32 / sum
            } else {
                1.0
            };
        }
    }

    fn find_period(&self) -> Option<usize> {
        let values = &self.difference;
        let mut lag = self.min_lag;
        while lag < self.max_lag {
            if values[lag] < THRESHOLD {
                while lag + 1 < self.max_lag && values[lag + 1] < values[lag] {
                    lag += 1;
                }
                return Some(lag);
            }
            lag += 1;
        }
        (self.min_lag..self.max_lag)
            .min_by(|a, b| values[*a].total_cmp(&values[*b]))
            .filter(|lag| values[*lag] < MAX_APERIODICITY)
    }

    /// Parabolic interpolation around the minimum, for sub-sample accuracy.
    fn refine(&self, lag: usize) -> f32 {
        let [left, center, right] = [-1_isize, 0, 1]
            .map(|offset| self.difference[lag.saturating_add_signed(offset).min(self.max_lag)]);
        let curvature = left - 2.0 * center + right;
        if curvature <= f32::EPSILON {
            return lag as f32;
        }
        lag as f32 + (0.5 * (left - right) / curvature).clamp(-0.5, 0.5)
    }
}

/// Fixed-size lanes let the compiler vectorise a float sum, which it may not reorder by itself.
fn squared_distance(a: &[f32], b: &[f32]) -> f32 {
    const LANES: usize = 8;
    let mut sums = [0.0_f32; LANES];
    let (a_chunks, a_tail) = a.as_chunks::<LANES>();
    let (b_chunks, b_tail) = b.as_chunks::<LANES>();
    let tail: f32 = a_tail
        .iter()
        .zip(b_tail)
        .map(|(x, y)| (x - y) * (x - y))
        .sum();
    for (x, y) in a_chunks.iter().zip(b_chunks) {
        for lane in 0..LANES {
            let delta = x[lane] - y[lane];
            sums[lane] += delta * delta;
        }
    }
    sums.iter().sum::<f32>() + tail
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    fn voice(hz: f32, rate: f32, size: usize) -> Vec<f32> {
        // A few harmonics with a weak fundamental, like a sung vowel.
        (0..size)
            .map(|i| {
                let phase = TAU * hz * i as f32 / rate;
                0.2 * phase.sin() + 0.4 * (2.0 * phase).sin() + 0.2 * (3.0 * phase).sin()
            })
            .collect()
    }

    #[test]
    fn detects_sung_pitches_within_a_tenth_of_a_semitone() {
        let mut detector = PitchDetector::new(24_000.0);
        for midi in 40..=80 {
            let hz = 440.0 * 2_f32.powf((midi as f32 - 69.0) / 12.0);
            let found = detector.detect(&voice(hz, 24_000.0, 1024)).unwrap();
            assert!(
                (found - midi as f32).abs() < 0.1,
                "{midi} detected as {found}"
            );
        }
    }

    #[test]
    fn silence_and_noise_are_not_voiced() {
        let mut detector = PitchDetector::new(24_000.0);
        assert_eq!(detector.detect(&[0.0; 1024]), None);
        let mut state = 1_u32;
        let noise: Vec<f32> = (0..1024)
            .map(|_| {
                state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                state as f32 / u32::MAX as f32 - 0.5
            })
            .collect();
        assert_eq!(detector.detect(&noise), None);
    }
}
