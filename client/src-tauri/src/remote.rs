//! Phones on the local network that send their pitch to this machine as microphones.
//!
//! A phone connects over TCP, proves that it knows the pairing code and then sends one JSON
//! line per pitch frame, the same frames that a local microphone produces. This side accepts
//! them and hands them to the running session as if they came from a local device.

use std::collections::BTreeSet;
use std::hash::{BuildHasher, Hasher};
use std::io::{BufRead, BufReader, Write};
use std::net::{Shutdown, TcpListener, TcpStream, UdpSocket};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;

use selfstar_engine::Frame;
use serde::{Deserialize, Serialize};
use serde_json::json;

/// Port the desktop listens on for phones.
pub const DEFAULT_PORT: u16 = 47800;
/// Prefix of the device ids that stand for phones in the microphone lists.
pub const DEVICE_PREFIX: &str = "remote:";
const MAX_NAME_CHARS: usize = 32;

/// Receives the frames of one phone: its device id and the frame.
type Sink = Box<dyn Fn(&str, Frame) + Send + Sync>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub addresses: Vec<String>,
    pub port: u16,
    pub code: String,
}

#[derive(Debug, Deserialize)]
struct Hello {
    name: String,
    code: String,
}

#[derive(Default)]
struct State {
    host: Option<HostInfo>,
    phones: BTreeSet<String>,
    sink: Option<Sink>,
}

#[derive(Default)]
pub struct Hub {
    state: Arc<Mutex<State>>,
}

impl Hub {
    /// Starts accepting phones, once. Returns what a phone needs to connect.
    pub fn listen(&self, port: u16) -> Result<HostInfo, String> {
        let mut state = lock(&self.state);
        if let Some(host) = &state.host {
            return Ok(host.clone());
        }
        let listener = TcpListener::bind(("0.0.0.0", port))
            .map_err(|error| format!("port {port}: {error}"))?;
        let bound = listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .port();
        let host = HostInfo {
            addresses: local_addresses(),
            port: bound,
            code: new_code(),
        };
        let state_handle = Arc::clone(&self.state);
        let code = host.code.clone();
        thread::spawn(move || accept(&listener, &state_handle, &code));
        state.host = Some(host.clone());
        Ok(host)
    }

    /// Names of the phones that are connected right now.
    pub fn phones(&self) -> Vec<String> {
        lock(&self.state).phones.iter().cloned().collect()
    }

    /// Sends the frames of every phone to `sink` until `detach`.
    pub fn attach(&self, sink: Sink) {
        lock(&self.state).sink = Some(sink);
    }

    pub fn detach(&self) {
        lock(&self.state).sink = None;
    }
}

fn accept(listener: &TcpListener, state: &Arc<Mutex<State>>, code: &str) {
    for connection in listener.incoming() {
        match connection {
            Ok(stream) => {
                let state = Arc::clone(state);
                let code = code.to_owned();
                thread::spawn(move || serve(stream, &state, &code));
            }
            Err(error) => eprintln!("a phone could not connect: {error}"),
        }
    }
}

/// Handles one phone until it disconnects.
fn serve(stream: TcpStream, state: &Arc<Mutex<State>>, code: &str) {
    let Ok(mut reply) = stream.try_clone() else {
        return;
    };
    let mut lines = BufReader::new(stream).lines();
    let Some(Ok(first)) = lines.next() else {
        return;
    };
    let name = match check_hello(&first, code) {
        Ok(name) => name,
        Err(reason) => {
            let _ = writeln!(reply, "{}", json!({ "error": reason }));
            return;
        }
    };
    if !register(state, &name) {
        let _ = writeln!(reply, "{}", json!({ "error": "name in use" }));
        return;
    }
    if writeln!(reply, "{}", json!({ "ok": true })).is_ok() {
        for line in lines {
            let Ok(text) = line else { break };
            let Ok(frame) = serde_json::from_str::<Frame>(&text) else {
                break;
            };
            dispatch(state, &name, frame);
        }
    }
    unregister(state, &name);
    let _ = reply.shutdown(Shutdown::Both);
}

fn check_hello(line: &str, code: &str) -> Result<String, &'static str> {
    let hello: Hello = serde_json::from_str(line).map_err(|_| "invalid hello")?;
    if hello.code.trim() != code {
        return Err("wrong code");
    }
    let name = hello.name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
        return Err("invalid name");
    }
    Ok(name.to_owned())
}

fn register(state: &Arc<Mutex<State>>, name: &str) -> bool {
    lock(state).phones.insert(name.to_owned())
}

fn unregister(state: &Arc<Mutex<State>>, name: &str) {
    lock(state).phones.remove(name);
}

fn dispatch(state: &Arc<Mutex<State>>, name: &str, frame: Frame) {
    let guard = lock(state);
    if let Some(sink) = &guard.sink {
        sink(&format!("{DEVICE_PREFIX}{name}"), frame);
    }
}

/// The address this machine uses on the local network, if it has one.
fn local_addresses() -> Vec<String> {
    // Connecting a UDP socket sends nothing; it only asks the system which route it would use.
    let address = UdpSocket::bind("0.0.0.0:0").and_then(|socket| {
        socket.connect("192.0.2.1:9")?;
        socket.local_addr()
    });
    address
        .map(|address| vec![address.ip().to_string()])
        .unwrap_or_default()
}

/// Six digits from the random seed of the standard hasher, which the system provides.
fn new_code() -> String {
    let seed = std::collections::hash_map::RandomState::new()
        .build_hasher()
        .finish();
    format!("{:06}", seed % 1_000_000)
}

/// Connects a phone to a desktop and returns the stream that carries its frames.
pub fn connect(address: &str, code: &str, name: &str) -> Result<TcpStream, String> {
    let stream = TcpStream::connect(address).map_err(|error| format!("{address}: {error}"))?;
    let mut writer = stream.try_clone().map_err(|error| error.to_string())?;
    writeln!(writer, "{}", json!({ "name": name, "code": code }))
        .map_err(|error| error.to_string())?;
    let mut reply = String::new();
    BufReader::new(&stream)
        .read_line(&mut reply)
        .map_err(|error| error.to_string())?;
    let answer: serde_json::Value =
        serde_json::from_str(reply.trim()).map_err(|_| "the desktop did not answer".to_owned())?;
    match answer.get("error").and_then(serde_json::Value::as_str) {
        Some(reason) => Err(reason.to_owned()),
        None => Ok(stream),
    }
}

/// Writes every frame of `frames` to the desktop, one JSON line each, until the channel closes.
pub fn forward(mut stream: TcpStream, frames: std::sync::mpsc::Receiver<Frame>) {
    thread::spawn(move || {
        for frame in frames {
            let Ok(line) = serde_json::to_string(&frame) else {
                break;
            };
            if writeln!(stream, "{line}").is_err() {
                break;
            }
        }
        let _ = stream.shutdown(Shutdown::Both);
    });
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    fn frame() -> Frame {
        Frame {
            level: 0.1,
            midi: Some(60.0),
            age_ms: 5.0,
        }
    }

    #[test]
    fn a_phone_with_the_code_sends_frames_to_the_sink() {
        let hub = Hub::default();
        let host = hub.listen(0).unwrap_or_else(|error| panic!("{error}"));
        let (seen, received) = mpsc::channel();
        hub.attach(Box::new(move |device, frame| {
            let _ = seen.send((device.to_owned(), frame));
        }));
        let address = format!("127.0.0.1:{}", host.port);
        let stream = connect(&address, &host.code, "Ana").unwrap_or_else(|error| panic!("{error}"));
        let (frames, rx) = mpsc::channel();
        forward(stream, rx);
        frames
            .send(frame())
            .unwrap_or_else(|error| panic!("{error}"));

        let (device, got) = received
            .recv_timeout(Duration::from_secs(5))
            .unwrap_or_else(|error| panic!("{error}"));
        assert_eq!(device, "remote:Ana");
        assert_eq!(got, frame());
        assert_eq!(hub.phones(), vec!["Ana".to_owned()]);
    }

    #[test]
    fn a_wrong_code_is_refused() {
        let hub = Hub::default();
        let host = hub.listen(0).unwrap_or_else(|error| panic!("{error}"));
        let address = format!("127.0.0.1:{}", host.port);
        let wrong = if host.code == "000000" {
            "111111"
        } else {
            "000000"
        };
        assert_eq!(
            connect(&address, wrong, "Ana").err().as_deref(),
            Some("wrong code")
        );
    }
}
