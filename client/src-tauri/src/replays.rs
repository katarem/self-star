//! Saves finished sessions as replays in the app data folder, and lists or reads them again.
//!
//! A replay is a self-contained JSON document: the song as the server published it, the setup
//! of the game, every microphone sample and every clock update. It is meant to be read again,
//! by the replay screen or by whoever diagnoses a session, without the server.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use selfstar_engine::{PlayerResult, Session};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

const FORMAT: &str = "selfstar-replay";
/// Bumped when a field changes meaning. Readers check it before trusting the rest.
const VERSION: u32 = 1;
const SONG_ID_LENGTH: usize = 40;

/// What the page adds to a session, which the native side cannot know.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayMeta {
    /// The song package exactly as the server published it.
    pub song: Value,
    pub names: Vec<String>,
    pub latency_ms: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaySummary {
    pub id: String,
    pub created_at: u64,
    pub title: String,
    pub artist: String,
    pub players: Vec<String>,
    pub scores: Vec<u32>,
}

/// Writes the replay of a finished session and returns its id.
pub fn save(
    app: &AppHandle,
    session: &Session,
    results: &[PlayerResult],
    meta: ReplayMeta,
) -> Result<String, String> {
    let created_at = now_ms()?;
    let song_id = meta
        .song
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let id = format!("{created_at}-{}", sanitize(song_id));
    let recorder = session.recorder();
    let document = json!({
        "format": FORMAT,
        "version": VERSION,
        "id": id,
        "createdAt": created_at,
        "appVersion": app.package_info().version.to_string(),
        "song": meta.song,
        "game": { "names": meta.names, "setup": session.setup() },
        "latencyMs": meta.latency_ms,
        "singers": session.singers(),
        "results": results,
        "frames": recorder.frames,
        "clocks": recorder.clocks,
    });
    let directory = replays_dir(app)?;
    fs::create_dir_all(&directory).map_err(|error| describe(&directory, &error))?;
    let path = directory.join(format!("{id}.json"));
    let bytes = serde_json::to_vec(&document).map_err(|error| error.to_string())?;
    fs::write(&path, bytes).map_err(|error| describe(&path, &error))?;
    Ok(id)
}

/// Lists the saved replays, the most recent first. A replay that cannot be read is an error:
/// it is kept on disk for diagnosis rather than hidden.
pub fn list(app: &AppHandle) -> Result<Vec<ReplaySummary>, String> {
    let directory = replays_dir(app)?;
    let entries = match fs::read_dir(&directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(describe(&directory, &error)),
    };
    let mut summaries = Vec::new();
    for entry in entries {
        let path = entry.map_err(|error| describe(&directory, &error))?.path();
        if path.extension().and_then(|extension| extension.to_str()) != Some("json") {
            continue;
        }
        let text = fs::read_to_string(&path).map_err(|error| describe(&path, &error))?;
        summaries.push(summarize(&path, &text)?);
    }
    summaries.sort_by_key(|summary| std::cmp::Reverse(summary.created_at));
    Ok(summaries)
}

/// Returns the replay document as JSON text, for the page to parse.
pub fn load(app: &AppHandle, id: &str) -> Result<String, String> {
    if !is_valid_id(id) {
        return Err(format!("invalid replay id: {id:?}"));
    }
    let path = replays_dir(app)?.join(format!("{id}.json"));
    fs::read_to_string(&path).map_err(|error| describe(&path, &error))
}

fn summarize(path: &Path, text: &str) -> Result<ReplaySummary, String> {
    let document: Value =
        serde_json::from_str(text).map_err(|error| format!("{}: {error}", path.display()))?;
    if document.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err(format!("{} is not a SelfStar replay", path.display()));
    }
    let text_at = |value: &Value, key: &str| {
        value
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    let song = document.get("song").unwrap_or(&Value::Null);
    let names = document
        .pointer("/game/names")
        .and_then(Value::as_array)
        .map(|names| {
            names
                .iter()
                .map(|name| name.as_str().unwrap_or_default().to_owned())
                .collect()
        })
        .unwrap_or_default();
    let scores = document
        .get("results")
        .and_then(Value::as_array)
        .map(|results| {
            results
                .iter()
                .map(|result| {
                    result
                        .get("score")
                        .and_then(Value::as_u64)
                        .and_then(|score| u32::try_from(score).ok())
                        .unwrap_or_default()
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(ReplaySummary {
        id: path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or_default()
            .to_owned(),
        created_at: document
            .get("createdAt")
            .and_then(Value::as_u64)
            .unwrap_or_default(),
        title: text_at(song, "title"),
        artist: text_at(song, "artist"),
        players: names,
        scores,
    })
}

fn replays_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|directory| directory.join("replays"))
        .map_err(|error| error.to_string())
}

fn now_ms() -> Result<u64, String> {
    let elapsed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?;
    u64::try_from(elapsed.as_millis()).map_err(|error| error.to_string())
}

/// Only letters, digits, dashes and underscores, so that an id is always a plain file name.
fn is_valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 120
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn sanitize(song_id: &str) -> String {
    song_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(SONG_ID_LENGTH)
        .collect()
}

fn describe(path: &Path, error: &std::io::Error) -> String {
    format!("{}: {error}", path.display())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_names_are_valid_replay_ids() {
        assert!(is_valid_id("1767225600000-dQw4w9WgXcQ"));
        assert!(!is_valid_id(""));
        assert!(!is_valid_id("../secrets"));
        assert!(!is_valid_id("a/b"));
    }

    #[test]
    fn song_ids_are_cleaned_before_they_become_file_names() {
        assert_eq!(sanitize("ab/../cd"), "abcd");
    }
}
