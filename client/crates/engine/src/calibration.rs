//! Measures the delay between playing a sound and hearing it back through the microphone.

/// Longest delay considered, enough for Bluetooth speakers.
const MAX_LATENCY_MS: f64 = 700.0;
const MAX_SPREAD_MS: f64 = 40.0;
const MIN_LEVEL: f32 = 0.004;
/// How much louder than the background a beep must be.
const MIN_CONTRAST: f32 = 3.0;

#[derive(Debug, Clone, Copy)]
pub struct LevelSample {
    pub position_ms: f64,
    pub level: f32,
}

/// Returns the median delay of the beeps, or `None` if they were not heard reliably.
pub fn estimate_latency(samples: &[LevelSample], beeps_ms: &[f64]) -> Option<f64> {
    let mut levels: Vec<f32> = samples.iter().map(|sample| sample.level).collect();
    if levels.is_empty() {
        return None;
    }
    levels.sort_by(f32::total_cmp);
    let background = levels[levels.len() / 4];

    let mut delays: Vec<f64> = beeps_ms
        .iter()
        .filter_map(|beep| delay_of(samples, *beep, background))
        .collect();
    if delays.is_empty() || delays.len() * 3 < beeps_ms.len() * 2 {
        return None;
    }
    delays.sort_by(f64::total_cmp);
    let median = delays[delays.len() / 2];
    let close = delays
        .iter()
        .filter(|delay| (*delay - median).abs() <= MAX_SPREAD_MS)
        .count();
    (close * 3 >= beeps_ms.len() * 2).then_some(median)
}

fn delay_of(samples: &[LevelSample], beep_ms: f64, background: f32) -> Option<f64> {
    let window = || {
        samples
            .iter()
            .filter(|s| (beep_ms..=beep_ms + MAX_LATENCY_MS).contains(&s.position_ms))
    };
    let peak = window().map(|s| s.level).max_by(f32::total_cmp)?;
    if peak < MIN_LEVEL || peak < background * MIN_CONTRAST {
        return None;
    }
    // The level crosses half of its peak when the window centre reaches the onset.
    window()
        .find(|s| s.level >= peak / 2.0)
        .map(|s| s.position_ms - beep_ms)
}

/// Fewest voiced frames (about half a second) that count as a pitch measurement.
const MIN_VOICED_FRAMES: usize = 50;

/// How many semitones the singer is above the target, folded into the nearest octave so that
/// singing an octave higher or lower counts as the same note. Positive means sharp.
pub fn estimate_pitch_offset(voiced_midi: &[f32], target_midi: f32) -> Option<f32> {
    if voiced_midi.len() < MIN_VOICED_FRAMES {
        return None;
    }
    let mut sorted = voiced_midi.to_vec();
    sorted.sort_by(f32::total_cmp);
    let median = sorted[sorted.len() / 2];
    let difference = (median - target_midi).rem_euclid(12.0);
    Some(if difference > 6.0 {
        difference - 12.0
    } else {
        difference
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BEEPS: [f64; 5] = [500.0, 1500.0, 2500.0, 3500.0, 4500.0];

    fn recording(delay_ms: f64) -> Vec<LevelSample> {
        (0..550)
            .map(|i| {
                let position_ms = f64::from(i) * 10.0;
                let heard = BEEPS
                    .iter()
                    .any(|b| (b + delay_ms..b + delay_ms + 100.0).contains(&position_ms));
                LevelSample {
                    position_ms,
                    level: if heard { 0.1 } else { 0.002 },
                }
            })
            .collect()
    }

    #[test]
    fn measures_the_round_trip() {
        let latency = estimate_latency(&recording(180.0), &BEEPS).unwrap();
        assert!((latency - 180.0).abs() <= 10.0, "{latency}");
    }

    #[test]
    fn unheard_beeps_give_no_measure() {
        assert_eq!(estimate_latency(&recording(5000.0), &BEEPS), None);
        assert_eq!(estimate_latency(&[], &BEEPS), None);
    }

    #[test]
    fn measures_the_pitch_offset_in_semitones() {
        let sharp = vec![60.4_f32; 80];
        let offset = estimate_pitch_offset(&sharp, 58.0).unwrap();
        assert!((offset - 2.4).abs() < 0.01, "{offset}");
    }

    #[test]
    fn folds_octaves_into_the_nearest_one() {
        let octave_up = vec![70.0_f32; 80];
        assert!(estimate_pitch_offset(&octave_up, 58.0).unwrap().abs() < 0.01);
        let flat = vec![55.0_f32; 80];
        let offset = estimate_pitch_offset(&flat, 58.0).unwrap();
        assert!((offset + 3.0).abs() < 0.01, "{offset}");
    }

    #[test]
    fn needs_enough_voiced_frames() {
        assert_eq!(estimate_pitch_offset(&[60.0; 10], 60.0), None);
    }
}
