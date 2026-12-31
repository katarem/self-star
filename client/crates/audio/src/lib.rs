//! Captures several microphones at once. A microphone is one channel of one input device.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::thread;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{DeviceId, SampleFormat, StreamConfig};
use selfstar_engine::{ChannelAnalyzer, Frame};
use serde::{Deserialize, Serialize};

/// Blocks waiting for analysis. Beyond this the computer cannot keep up and audio is dropped.
const MAX_PENDING_BLOCKS: usize = 64;

#[derive(Debug, thiserror::Error)]
pub enum AudioError {
    #[error("microphone not found: {0}")]
    DeviceNotFound(String),
    #[error("device {device} has no channel {channel}")]
    ChannelNotFound { device: String, channel: usize },
    #[error(transparent)]
    Backend(#[from] cpal::Error),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputDevice {
    pub id: String,
    pub name: String,
    pub channels: usize,
    pub is_default: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Microphone {
    pub device_id: String,
    pub channel: usize,
}

pub enum CaptureEvent {
    /// Audio analysed from the microphone at this index; `captured` is when its block arrived.
    Frame {
        microphone: usize,
        frame: Frame,
        captured: Instant,
    },
    /// A device stopped working, for example because it was unplugged.
    Failed(String),
}

struct Block {
    samples: Vec<f32>,
    captured: Instant,
}

/// Running capture. Dropping it closes the devices and ends the analysis threads.
pub struct Capture {
    _streams: Vec<cpal::Stream>,
}

pub fn list_inputs() -> Result<Vec<InputDevice>, AudioError> {
    let host = cpal::default_host();
    let default = host.default_input_device().and_then(|d| d.id().ok());
    let mut inputs = Vec::new();
    for device in host.input_devices()? {
        // Devices that cannot be queried (unplugged, exclusive use) are not selectable.
        let (Ok(id), Ok(description), Ok(config)) = (
            device.id(),
            device.description(),
            device.default_input_config(),
        ) else {
            continue;
        };
        inputs.push(InputDevice {
            is_default: Some(&id) == default.as_ref(),
            id: id.to_string(),
            name: description.name().to_owned(),
            channels: usize::from(config.channels()),
        });
    }
    inputs.sort_by_key(|input| !input.is_default);
    Ok(inputs)
}

impl Capture {
    /// Opens every device needed by `microphones` once and reports through `on_event`, which is
    /// called from one analysis thread per device.
    pub fn start(
        microphones: &[Microphone],
        on_event: impl Fn(CaptureEvent) + Send + Sync + 'static,
    ) -> Result<Self, AudioError> {
        let on_event = Arc::new(on_event);
        let mut by_device: BTreeMap<&str, Vec<(usize, usize)>> = BTreeMap::new();
        for (index, microphone) in microphones.iter().enumerate() {
            by_device
                .entry(&microphone.device_id)
                .or_default()
                .push((index, microphone.channel));
        }
        let streams = by_device
            .into_iter()
            .map(|(device_id, channels)| open_device(device_id, &channels, &on_event))
            .collect::<Result<_, _>>()?;
        Ok(Self { _streams: streams })
    }
}

fn open_device<F>(
    device_id: &str,
    microphones: &[(usize, usize)],
    on_event: &Arc<F>,
) -> Result<cpal::Stream, AudioError>
where
    F: Fn(CaptureEvent) + Send + Sync + 'static,
{
    let not_found = || AudioError::DeviceNotFound(device_id.to_owned());
    let id: DeviceId = device_id.parse().map_err(|_| not_found())?;
    let device = cpal::default_host()
        .device_by_id(&id)
        .ok_or_else(not_found)?;
    let supported = device.default_input_config()?;
    let channels = usize::from(supported.channels());
    if let Some((_, channel)) = microphones.iter().find(|(_, channel)| *channel >= channels) {
        return Err(AudioError::ChannelNotFound {
            device: device_id.to_owned(),
            channel: *channel,
        });
    }

    let analyzers: Vec<_> = microphones
        .iter()
        .map(|(index, channel)| {
            let analyzer = ChannelAnalyzer::new(supported.sample_rate(), channels, *channel);
            (*index, analyzer)
        })
        .collect();
    let (sender, receiver) = sync_channel(MAX_PENDING_BLOCKS);
    let stream = build_stream(
        &device,
        supported.sample_format(),
        supported.config(),
        sender,
        {
            let on_event = Arc::clone(on_event);
            move |message| on_event(CaptureEvent::Failed(message))
        },
    )?;
    let on_event = Arc::clone(on_event);
    thread::spawn(move || analyze(&receiver, analyzers, &*on_event));
    stream.play()?;
    Ok(stream)
}

/// Runs outside the audio callback, which must return quickly. Ends when the stream is dropped.
fn analyze(
    blocks: &Receiver<Block>,
    mut analyzers: Vec<(usize, ChannelAnalyzer)>,
    on_event: &impl Fn(CaptureEvent),
) {
    while let Ok(block) = blocks.recv() {
        for (microphone, analyzer) in &mut analyzers {
            analyzer.process(&block.samples, |frame| {
                on_event(CaptureEvent::Frame {
                    microphone: *microphone,
                    frame,
                    captured: block.captured,
                });
            });
        }
    }
}

fn build_stream(
    device: &cpal::Device,
    format: SampleFormat,
    config: StreamConfig,
    sender: SyncSender<Block>,
    on_failure: impl Fn(String) + Send + 'static,
) -> Result<cpal::Stream, cpal::Error> {
    let on_error = move |error: cpal::Error| {
        use cpal::ErrorKind::{DeviceChanged, RealtimeDenied, Xrun};
        if !matches!(error.kind(), DeviceChanged | RealtimeDenied | Xrun) {
            on_failure(error.to_string());
        }
    };
    device.build_input_stream_raw(
        config,
        format,
        move |data, _| {
            // A full queue means the analysis is late: skipping audio is better than blocking.
            let _ = sender.try_send(Block {
                samples: to_f32(data),
                captured: Instant::now(),
            });
        },
        on_error,
        Some(Duration::from_secs(5)),
    )
}

fn to_f32(data: &cpal::Data) -> Vec<f32> {
    fn convert<T: cpal::SizedSample>(data: &cpal::Data) -> Vec<f32>
    where
        f32: cpal::FromSample<T>,
    {
        use cpal::Sample;
        data.as_slice::<T>()
            .unwrap_or_default()
            .iter()
            .map(|sample| f32::from_sample(*sample))
            .collect()
    }
    match data.sample_format() {
        SampleFormat::I8 => convert::<i8>(data),
        SampleFormat::I16 => convert::<i16>(data),
        SampleFormat::I24 => convert::<cpal::I24>(data),
        SampleFormat::I32 => convert::<i32>(data),
        SampleFormat::I64 => convert::<i64>(data),
        SampleFormat::U8 => convert::<u8>(data),
        SampleFormat::U16 => convert::<u16>(data),
        SampleFormat::U24 => convert::<cpal::U24>(data),
        SampleFormat::U32 => convert::<u32>(data),
        SampleFormat::U64 => convert::<u64>(data),
        SampleFormat::F32 => convert::<f32>(data),
        SampleFormat::F64 => convert::<f64>(data),
        _ => Vec::new(),
    }
}
