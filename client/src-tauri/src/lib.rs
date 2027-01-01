//! Native side of the client: exposes the audio engine to the user interface.

mod engine;
mod install;
mod remote;
mod replays;

use engine::{Engine, EngineUpdate, Mode};
use remote::HostInfo;
use replays::{ReplayMeta, ReplaySummary};
use selfstar_audio::{InputDevice, Microphone};
use selfstar_engine::{GameSetup, PlayerResult, Session, Song};
use tauri::ipc::Channel;
use tauri::{AppHandle, State};

type CommandResult<T> = Result<T, String>;

/// Local devices, then the phones that are connected as microphones.
#[tauri::command(async)]
fn list_inputs(engine: State<Engine>) -> CommandResult<Vec<InputDevice>> {
    let mut inputs = selfstar_audio::list_inputs().map_err(|error| error.to_string())?;
    inputs.extend(engine.remote.phones().into_iter().map(|name| InputDevice {
        id: format!("{}{name}", remote::DEVICE_PREFIX),
        name,
        channels: 1,
        is_default: false,
    }));
    Ok(inputs)
}

/// Starts accepting phones and returns the address and code they need.
#[tauri::command(async)]
fn remote_host_start(engine: State<Engine>) -> CommandResult<HostInfo> {
    engine.remote.listen(remote::DEFAULT_PORT)
}

/// Makes this phone a microphone of the desktop at `address`.
#[tauri::command(async)]
fn start_relay(
    engine: State<Engine>,
    address: String,
    code: String,
    name: String,
    microphone: Microphone,
    updates: Channel<EngineUpdate>,
) -> CommandResult<()> {
    let stream = remote::connect(&address, &code, &name)?;
    let (frames, receiver) = std::sync::mpsc::channel();
    engine.start(Mode::Relay(frames), &[microphone], 0.0, updates)?;
    remote::forward(stream, receiver);
    Ok(())
}

#[tauri::command(async)]
fn start_monitor(
    engine: State<Engine>,
    microphones: Vec<Microphone>,
    updates: Channel<EngineUpdate>,
) -> CommandResult<()> {
    engine.start(Mode::Monitor, &microphones, 0.0, updates)
}

#[tauri::command(async)]
fn start_session(
    engine: State<Engine>,
    song: Song,
    setup: GameSetup,
    microphones: Vec<Microphone>,
    latency_ms: f64,
    updates: Channel<EngineUpdate>,
) -> CommandResult<Vec<Option<usize>>> {
    let session = Session::new(song, setup);
    if session.microphones() != microphones.len() {
        return Err(format!(
            "expected {} microphones, got {}",
            session.microphones(),
            microphones.len()
        ));
    }
    let singers = session.singers().to_vec();
    engine.start(Mode::Game(session), &microphones, latency_ms, updates)?;
    Ok(singers)
}

#[tauri::command]
fn sync_clock(engine: State<Engine>, position_ms: f64, guide_ms: Option<f64>, playing: bool) {
    engine.sync_clock(position_ms, guide_ms, playing);
}

/// Closes the microphones, saves the replay and returns the scores.
#[tauri::command(async)]
fn finish_session(
    app: AppHandle,
    engine: State<Engine>,
    meta: ReplayMeta,
) -> CommandResult<Vec<PlayerResult>> {
    match engine.stop() {
        Mode::Game(session) => {
            let results = session.results();
            replays::save(&app, &session, &results, meta)?;
            Ok(results)
        }
        _ => Err("no session is running".to_owned()),
    }
}

#[tauri::command(async)]
fn list_replays(app: AppHandle) -> CommandResult<Vec<ReplaySummary>> {
    replays::list(&app)
}

#[tauri::command(async)]
fn load_replay(app: AppHandle, id: String) -> CommandResult<String> {
    replays::load(&app, &id)
}

#[tauri::command(async)]
fn start_calibration(
    engine: State<Engine>,
    microphone: Microphone,
    updates: Channel<EngineUpdate>,
) -> CommandResult<()> {
    engine.start(Mode::Calibration(Vec::new()), &[microphone], 0.0, updates)
}

#[tauri::command(async)]
fn finish_calibration(engine: State<Engine>, beeps_ms: Vec<f64>) -> CommandResult<Option<f64>> {
    match engine.stop() {
        Mode::Calibration(samples) => Ok(selfstar_engine::estimate_latency(&samples, &beeps_ms)),
        _ => Err("no calibration is running".to_owned()),
    }
}

#[tauri::command(async)]
fn start_pitch_calibration(
    engine: State<Engine>,
    microphone: Microphone,
    updates: Channel<EngineUpdate>,
) -> CommandResult<()> {
    engine.start(
        Mode::PitchCalibration(Vec::new()),
        &[microphone],
        0.0,
        updates,
    )
}

/// Returns the semitones the singer is sharp by, or null if too little was sung.
#[tauri::command(async)]
fn finish_pitch_calibration(engine: State<Engine>, target_midi: f64) -> CommandResult<Option<f64>> {
    match engine.stop() {
        Mode::PitchCalibration(midis) => {
            Ok(selfstar_engine::estimate_pitch_offset(&midis, target_midi as f32).map(f64::from))
        }
        _ => Err("no pitch calibration is running".to_owned()),
    }
}

#[tauri::command(async)]
fn stop_capture(engine: State<Engine>) {
    engine.stop();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(install::init())
        .manage(Engine::default())
        .invoke_handler(tauri::generate_handler![
            list_inputs,
            start_monitor,
            start_session,
            sync_clock,
            finish_session,
            start_calibration,
            finish_calibration,
            start_pitch_calibration,
            finish_pitch_calibration,
            stop_capture,
            list_replays,
            load_replay,
            remote_host_start,
            start_relay,
        ]);
    // Desktop builds replace themselves from the releases; phones use the install plugin.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    builder
        .run(tauri::generate_context!())
        .expect("the application failed to start");
}
