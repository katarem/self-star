//! Sings synthetic performances through the whole engine: samples, pitch, clock and score.

use std::f32::consts::TAU;

use selfstar_engine::{
    ChannelAnalyzer, Difficulty, GameSetup, HOP_MS, Line, Note, PlayerResult, Session, Song,
};

const RATE: u32 = 48_000;
const BLOCK: usize = 480;

/// Four lines with two notes each: lines last 2 s and notes 800 ms.
fn song() -> Song {
    let lines = (0..4)
        .map(|index| {
            let start = 500 + index * 2000;
            let note = |offset: u32, midi: u8| Note {
                start_ms: start + offset,
                end_ms: start + offset + 800,
                midi,
            };
            Line {
                start_ms: start,
                end_ms: start + 1600,
                notes: vec![note(0, 57 + index as u8), note(800, 62 - index as u8)],
            }
        })
        .collect();
    Song { lines }
}

fn setup(players: usize, difficulty: Difficulty, lines_per_turn: Option<usize>) -> GameSetup {
    GameSetup {
        players,
        difficulty,
        lines_per_turn,
        pitch_offsets: Vec::new(),
    }
}

type Singer<'a> = &'a dyn Fn(f64) -> Option<f32>;

/// Follows the melody of the song, transposed.
fn melody(transpose: f32) -> impl Fn(f64) -> Option<f32> {
    let notes: Vec<Note> = song().lines.into_iter().flat_map(|l| l.notes).collect();
    move |ms| {
        notes
            .iter()
            .find(|n| (f64::from(n.start_ms)..f64::from(n.end_ms)).contains(&ms))
            .map(|n| f32::from(n.midi) + transpose)
    }
}

/// Records every singer on a channel of the same device and scores the result.
fn perform(
    setup: GameSetup,
    singers: &[Singer],
    delay_ms: f64,
    latency_ms: f64,
) -> Vec<PlayerResult> {
    let mut session = Session::new(song(), setup);
    let channels = singers.len();
    let mut analyzers: Vec<_> = (0..channels)
        .map(|channel| ChannelAnalyzer::new(RATE, channels, channel))
        .collect();
    let mut phases = vec![0.0_f32; channels];
    let total = RATE as usize * 10;
    for block_start in (0..total).step_by(BLOCK) {
        let mut block = Vec::with_capacity(BLOCK * channels);
        for sample in block_start..block_start + BLOCK {
            let ms = sample as f64 * 1000.0 / f64::from(RATE) - delay_ms;
            for (singer, phase) in singers.iter().zip(&mut phases) {
                block.push(match singer(ms) {
                    Some(midi) => {
                        *phase += 440.0 * 2_f32.powf((midi - 69.0) / 12.0) / RATE as f32;
                        0.3 * (TAU * *phase).sin() + 0.1 * (2.0 * TAU * *phase).sin()
                    }
                    None => 0.0,
                });
            }
        }
        let now_ms = (block_start + BLOCK) as f64 * 1000.0 / f64::from(RATE);
        for (microphone, analyzer) in analyzers.iter_mut().enumerate() {
            analyzer.process(&block, |frame| {
                if let Some(midi) = frame.midi {
                    let position = now_ms - frame.age_ms - latency_ms;
                    session.feed(microphone, position, midi, HOP_MS);
                }
            });
        }
    }
    session.results()
}

fn solo(singer: Singer) -> u32 {
    perform(setup(1, Difficulty::Normal, None), &[singer], 0.0, 0.0)[0].score
}

#[test]
fn singing_on_pitch_is_close_to_perfect() {
    let score = solo(&melody(0.0));
    assert!(score >= 9500, "{score}");
}

#[test]
fn octave_does_not_matter() {
    let reference = solo(&melody(0.0));
    for transpose in [-12.0, 12.0] {
        let score = solo(&melody(transpose));
        assert!(score.abs_diff(reference) <= 100, "{score} vs {reference}");
    }
}

#[test]
fn silence_and_wrong_notes_score_nothing() {
    assert_eq!(solo(&|_| None), 0);
    assert!(solo(&melody(6.0)) < 100);
}

#[test]
fn difficulty_sets_the_tolerance() {
    let score = |difficulty, transpose| {
        perform(setup(1, difficulty, None), &[&melody(transpose)], 0.0, 0.0)[0].score
    };
    assert!(score(Difficulty::Easy, 1.7) > 9000);
    assert!(score(Difficulty::Normal, 1.7) < 500);
    assert!(score(Difficulty::Normal, 0.7) > 9000);
    assert!(score(Difficulty::Hard, 0.7) < 500);
}

#[test]
fn two_channels_of_one_device_are_two_players() {
    let results = perform(
        setup(2, Difficulty::Normal, None),
        &[&melody(0.0), &|_| Some(50.5)],
        0.0,
        0.0,
    );
    assert!(results[0].score >= 9500, "{results:?}");
    assert!(results[1].score < 2500, "{results:?}");
}

#[test]
fn latency_compensation_restores_the_score() {
    let game = setup(1, Difficulty::Normal, None);
    let delayed = |latency| perform(game.clone(), &[&melody(0.0)], 250.0, latency)[0].score;
    assert!(delayed(250.0) >= 9500);
    assert!(delayed(0.0) < 8500);
}

#[test]
fn turns_only_score_the_lines_of_each_player() {
    let line_at = |ms: f64| ((ms - 500.0) / 2000.0).floor() as i64;
    let sing = melody(0.0);
    // Only the first player's lines are sung.
    let first_only = |ms: f64| (line_at(ms) % 2 == 0).then(|| sing(ms)).flatten();
    let results = perform(
        setup(2, Difficulty::Normal, Some(1)),
        &[&first_only],
        0.0,
        0.0,
    );
    assert!(results[0].score >= 9500, "{results:?}");
    assert_eq!(results[1].score, 0);
}

#[test]
fn turns_rotate_every_few_sung_lines_and_skip_empty_ones() {
    let mut silent_line = song();
    silent_line.lines[1].notes.clear();
    let singers = |song, per_turn| {
        Session::new(song, setup(2, Difficulty::Easy, Some(per_turn)))
            .singers()
            .to_vec()
    };
    assert_eq!(singers(song(), 2), [Some(0), Some(0), Some(1), Some(1)]);
    assert_eq!(singers(silent_line, 1), [Some(0), None, Some(1), Some(0)]);
}

#[test]
fn each_player_is_corrected_by_their_own_offset_when_sharing_a_microphone() {
    // Both players sing one sharp: the first one is corrected, the second one is not.
    let mut game = GameSetup {
        pitch_offsets: vec![2.0, 0.0],
        ..setup(2, Difficulty::Normal, Some(1))
    };
    game.lines_per_turn = Some(1);
    let mut session = Session::new(song(), game);
    // Line 0 is sung by player 0, line 1 by player 1; the notes start at 600 and 2600 ms.
    let first = song().lines[0].notes[0].midi;
    let second = song().lines[1].notes[0].midi;
    assert!(session.feed(0, 600.0, f32::from(first) + 2.0, HOP_MS));
    assert!(!session.feed(0, 2600.0, f32::from(second) + 2.0, HOP_MS));
}
