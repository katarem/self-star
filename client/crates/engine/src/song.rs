//! The part of the server's `song.json` that scoring needs.

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct Song {
    pub lines: Vec<Line>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub start_ms: u32,
    pub end_ms: u32,
    pub notes: Vec<Note>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub start_ms: u32,
    pub end_ms: u32,
    pub midi: u8,
}

impl Note {
    pub fn duration_ms(&self) -> f64 {
        f64::from(self.end_ms.saturating_sub(self.start_ms))
    }
}
