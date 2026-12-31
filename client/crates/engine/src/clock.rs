//! Song position between the periodic updates sent by the player.

use std::time::Instant;

#[derive(Debug, Clone, Copy)]
pub struct SongClock {
    position_ms: f64,
    at: Instant,
    playing: bool,
}

impl SongClock {
    pub fn new(now: Instant) -> Self {
        Self {
            position_ms: 0.0,
            at: now,
            playing: false,
        }
    }

    pub fn sync(&mut self, position_ms: f64, playing: bool, now: Instant) {
        *self = Self {
            position_ms,
            at: now,
            playing,
        };
    }

    /// Position at `now`, or `None` while the song is paused.
    pub fn position_ms(&self, now: Instant) -> Option<f64> {
        if !self.playing {
            return None;
        }
        let elapsed = if now >= self.at {
            (now - self.at).as_secs_f64()
        } else {
            -(self.at - now).as_secs_f64()
        };
        Some(self.position_ms + elapsed * 1000.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn interpolates_while_playing_and_stops_while_paused() {
        let start = Instant::now();
        let mut clock = SongClock::new(start);
        assert_eq!(clock.position_ms(start), None);

        clock.sync(1000.0, true, start);
        let later = clock.position_ms(start + Duration::from_millis(250));
        assert!((later.unwrap() - 1250.0).abs() < 0.001);

        clock.sync(1250.0, false, start);
        assert_eq!(clock.position_ms(start), None);
    }
}
