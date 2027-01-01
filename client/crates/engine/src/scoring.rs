//! SingStar-like scoring: time spent on pitch, ignoring the octave, plus a bonus per line.

use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::recorder::{FrameSample, Recorder};
use crate::{Line, Song};

const NOTE_POINTS: f64 = 9000.0;
const LINE_POINTS: f64 = 1000.0;
/// Share of a line that earns its whole bonus.
const FULL_LINE_RATIO: f64 = 0.9;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Difficulty {
    Easy,
    Normal,
    Hard,
}

impl Difficulty {
    fn tolerance(self) -> f32 {
        match self {
            Self::Easy => 2.0,
            Self::Normal => 1.0,
            Self::Hard => 0.5,
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSetup {
    pub players: usize,
    pub difficulty: Difficulty,
    /// Players share one microphone and swap after this many sung lines. `None` means that
    /// everybody sings every line with their own microphone.
    pub lines_per_turn: Option<usize>,
    /// Semitones each player is sharp by, by player index. Missing players are not corrected.
    #[serde(default)]
    pub pitch_offsets: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerResult {
    /// From 0 to 10000.
    pub score: u32,
    /// Share of the note time sung on pitch, from 0 to 1.
    pub accuracy: f64,
    pub best_line: Option<usize>,
}

/// Scores of a running song.
pub struct Session {
    lines: Vec<Line>,
    setup: GameSetup,
    /// Player that sings each line in turns mode; `None` for lines without notes.
    singers: Vec<Option<usize>>,
    /// Milliseconds on pitch by player, line and note.
    hits: Vec<Vec<Vec<f64>>>,
    recorder: Recorder,
}

impl Session {
    pub fn new(song: Song, setup: GameSetup) -> Self {
        let players = setup.players.max(1);
        let mut sung = 0;
        let singers = song
            .lines
            .iter()
            .map(|line| {
                let per_turn = setup.lines_per_turn?.max(1);
                if line.notes.is_empty() {
                    return None;
                }
                sung += 1;
                Some((sung - 1) / per_turn % players)
            })
            .collect();
        let empty: Vec<Vec<f64>> = song
            .lines
            .iter()
            .map(|line| vec![0.0; line.notes.len()])
            .collect();
        Self {
            lines: song.lines,
            setup: GameSetup { players, ..setup },
            singers,
            hits: vec![empty; players],
            recorder: Recorder::new(Instant::now()),
        }
    }

    pub fn setup(&self) -> &GameSetup {
        &self.setup
    }

    pub fn recorder(&self) -> &Recorder {
        &self.recorder
    }

    /// Keeps a microphone sample for the replay. Call it for every sample, voiced or not.
    pub fn record_frame(
        &mut self,
        microphone: usize,
        position_ms: f64,
        level: f32,
        midi: Option<f32>,
        on_pitch: bool,
    ) {
        let (line, note) = match self.note_at(position_ms) {
            Some((line, note)) => (Some(line), Some(note)),
            None => (None, None),
        };
        self.recorder.push_frame(FrameSample {
            position_ms,
            microphone,
            level,
            midi,
            on_pitch,
            line,
            note,
        });
    }

    /// Keeps a clock update for the replay, with the positions of the music and the guide.
    pub fn record_clock(
        &mut self,
        at: Instant,
        music_ms: f64,
        guide_ms: Option<f64>,
        playing: bool,
    ) {
        self.recorder.push_clock(at, music_ms, guide_ms, playing);
    }

    /// Singer of each line in turns mode, `None` for lines that nobody has to sing.
    pub fn singers(&self) -> &[Option<usize>] {
        &self.singers
    }

    /// Number of microphones that feed the session.
    pub fn microphones(&self) -> usize {
        match self.setup.lines_per_turn {
            Some(_) => 1,
            None => self.setup.players,
        }
    }

    /// Accounts for `span_ms` of singing around `position_ms`. Returns whether it was on pitch.
    pub fn feed(&mut self, microphone: usize, position_ms: f64, midi: f32, span_ms: f64) -> bool {
        let Some((line, note)) = self.note_at(position_ms) else {
            return false;
        };
        let player = if self.setup.lines_per_turn.is_some() {
            self.singers[line]
        } else {
            Some(microphone)
        };
        let Some(player) = player.filter(|player| *player < self.setup.players) else {
            return false;
        };
        let target = self.lines[line].notes[note];
        let offset = self.setup.pitch_offsets.get(player).copied().unwrap_or(0.0);
        if octave_distance(midi - offset, f32::from(target.midi))
            > self.setup.difficulty.tolerance()
        {
            return false;
        }
        let hit = &mut self.hits[player][line][note];
        *hit = (*hit + span_ms).min(target.duration_ms());
        true
    }

    fn note_at(&self, position_ms: f64) -> Option<(usize, usize)> {
        let contains =
            |start: u32, end: u32| (f64::from(start)..f64::from(end)).contains(&position_ms);
        let next = self
            .lines
            .partition_point(|line| f64::from(line.start_ms) <= position_ms);
        let line = next.checked_sub(1)?;
        let note = self.lines[line]
            .notes
            .iter()
            .position(|note| contains(note.start_ms, note.end_ms))?;
        Some((line, note))
    }

    pub fn results(&self) -> Vec<PlayerResult> {
        (0..self.setup.players)
            .map(|player| self.result_of(player))
            .collect()
    }

    fn result_of(&self, player: usize) -> PlayerResult {
        let turns = self.setup.lines_per_turn.is_some();
        let mut total = 0.0;
        let mut hit = 0.0;
        let mut ratios = Vec::new();
        for (index, line) in self.lines.iter().enumerate() {
            if line.notes.is_empty() || (turns && self.singers[index] != Some(player)) {
                continue;
            }
            let line_total: f64 = line.notes.iter().map(|note| note.duration_ms()).sum();
            let line_hit: f64 = self.hits[player][index].iter().sum();
            total += line_total;
            hit += line_hit;
            ratios.push((index, line_hit / line_total.max(1.0)));
        }
        if total <= 0.0 {
            return PlayerResult {
                score: 0,
                accuracy: 0.0,
                best_line: None,
            };
        }
        let bonus = ratios
            .iter()
            .map(|(_, ratio)| (ratio / FULL_LINE_RATIO).min(1.0))
            .sum::<f64>()
            / ratios.len() as f64;
        let accuracy = hit / total;
        PlayerResult {
            score: (NOTE_POINTS * accuracy + LINE_POINTS * bonus).round() as u32,
            accuracy,
            best_line: ratios
                .iter()
                .filter(|(_, ratio)| *ratio > 0.0)
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .map(|(index, _)| *index),
        }
    }
}

/// Distance in semitones to the closest octave of the target, from 0 to 6.
fn octave_distance(sung: f32, target: f32) -> f32 {
    let difference = (sung - target).rem_euclid(12.0);
    difference.min(12.0 - difference)
}
