//! Pitch detection and scoring, without any hardware dependency.

mod analyzer;
mod calibration;
mod clock;
mod pitch;
mod recorder;
mod scoring;
mod song;

pub use analyzer::{ChannelAnalyzer, Frame, HOP_MS};
pub use calibration::{LevelSample, estimate_latency, estimate_pitch_offset};
pub use clock::SongClock;
pub use pitch::PitchDetector;
pub use recorder::{ClockSample, FrameSample, Recorder};
pub use scoring::{Difficulty, GameSetup, PlayerResult, Session};
pub use song::{Line, Note, Song};
