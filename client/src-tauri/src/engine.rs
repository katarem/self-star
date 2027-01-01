//! Connects the captured microphones with the song clock and the running game.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::thread;
use std::time::{Duration, Instant};

use selfstar_audio::{Capture, CaptureEvent, Microphone};
use selfstar_engine::{Frame, HOP_MS, LevelSample, Session, SongClock};
use serde::Serialize;
use tauri::ipc::Channel;

const UPDATE_INTERVAL: Duration = Duration::from_millis(33);

/// What the captured audio is used for.
#[derive(Default)]
pub enum Mode {
    #[default]
    Monitor,
    Game(Session),
    Calibration(Vec<LevelSample>),
    /// Pitch of every voiced frame, before any correction.
    PitchCalibration(Vec<f32>),
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicrophoneState {
    level: f32,
    midi: Option<f32>,
    on_pitch: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineUpdate {
    microphones: Vec<MicrophoneState>,
    scores: Vec<u32>,
    error: Option<String>,
}

struct Shared {
    mode: Mode,
    clock: SongClock,
    latency_ms: f64,
    microphones: Vec<MicrophoneState>,
    error: Option<String>,
}

struct Running {
    /// Kept only to hold the devices open.
    _capture: Capture,
    shared: Arc<Mutex<Shared>>,
}

#[derive(Default)]
pub struct Engine {
    running: Mutex<Option<Running>>,
}

impl Engine {
    /// Replaces whatever was running before.
    pub fn start(
        &self,
        mode: Mode,
        microphones: &[Microphone],
        latency_ms: f64,
        updates: Channel<EngineUpdate>,
    ) -> Result<(), String> {
        let mut running = lock(&self.running);
        // Close the devices first: some systems do not allow opening them twice.
        *running = None;

        let shared = Arc::new(Mutex::new(Shared {
            mode,
            clock: SongClock::new(Instant::now()),
            latency_ms,
            microphones: vec![MicrophoneState::default(); microphones.len()],
            error: None,
        }));
        let capture = Capture::start(microphones, {
            let shared = Arc::clone(&shared);
            move |event| lock(&shared).handle(event)
        })
        .map_err(|error| error.to_string())?;

        let observed = Arc::downgrade(&shared);
        thread::spawn(move || send_updates(&observed, &updates));
        *running = Some(Running {
            _capture: capture,
            shared,
        });
        Ok(())
    }

    /// Closes the microphones and returns what had been collected.
    pub fn stop(&self) -> Mode {
        // Held until the devices are closed, so that a new capture never finds them busy.
        let mut slot = lock(&self.running);
        let Some(running) = slot.take() else {
            return Mode::default();
        };
        let mode = std::mem::take(&mut lock(&running.shared).mode);
        drop(running);
        mode
    }

    /// `guide_ms` is the position of the guide vocal, kept only for the replay.
    pub fn sync_clock(&self, position_ms: f64, guide_ms: Option<f64>, playing: bool) {
        if let Some(running) = &*lock(&self.running) {
            let now = Instant::now();
            let mut guard = lock(&running.shared);
            let shared = &mut *guard;
            shared.clock.sync(position_ms, playing, now);
            if let Mode::Game(session) = &mut shared.mode {
                session.record_clock(now, position_ms, guide_ms, playing);
            }
        }
    }
}

impl Shared {
    fn handle(&mut self, event: CaptureEvent) {
        match event {
            CaptureEvent::Failed(message) => self.error = Some(message),
            CaptureEvent::Frame {
                microphone,
                frame,
                captured,
            } => self.handle_frame(microphone, frame, captured),
        }
    }

    fn handle_frame(&mut self, microphone: usize, frame: Frame, captured: Instant) {
        let position_ms = self
            .clock
            .position_ms(captured)
            .map(|position| position - frame.age_ms - self.latency_ms);
        let mut on_pitch = false;
        match (&mut self.mode, position_ms) {
            (Mode::Game(session), Some(position_ms)) => {
                if let Some(midi) = frame.midi {
                    on_pitch = session.feed(microphone, position_ms, midi, HOP_MS);
                }
                session.record_frame(microphone, position_ms, frame.level, frame.midi, on_pitch);
            }
            (Mode::PitchCalibration(midis), _) => midis.extend(frame.midi),
            (Mode::Calibration(samples), Some(position_ms)) => samples.push(LevelSample {
                position_ms,
                level: frame.level,
            }),
            _ => {}
        }
        self.microphones[microphone] = MicrophoneState {
            level: frame.level,
            midi: frame.midi,
            on_pitch,
        };
    }

    fn update(&self) -> EngineUpdate {
        EngineUpdate {
            microphones: self.microphones.clone(),
            scores: match &self.mode {
                Mode::Game(session) => session.results().iter().map(|r| r.score).collect(),
                _ => Vec::new(),
            },
            error: self.error.clone(),
        }
    }
}

/// Ends when the capture that owns `shared` is stopped or the page goes away.
fn send_updates(shared: &Weak<Mutex<Shared>>, updates: &Channel<EngineUpdate>) {
    while let Some(shared) = shared.upgrade() {
        let update = lock(&shared).update();
        drop(shared);
        if updates.send(update).is_err() {
            return;
        }
        thread::sleep(UPDATE_INTERVAL);
    }
}

/// The state stays usable even if another thread panicked while holding it.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
