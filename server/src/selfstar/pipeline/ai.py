"""Neural network stages. Heavy imports are local so that the module loads without them."""

from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

from selfstar.pipeline.base import HeardWord, PipelineError, Progress, Transcript
from selfstar.pipeline.device import release_memory
from selfstar.pipeline.notes import HOP_MS

SAMPLE_RATE = 16_000
MIN_VOICE_RMS = 0.004
MIN_PERIODICITY = 0.45
PITCH_CHUNK_S = 30


def separate(
    audio: Path, vocals: Path, instrumental: Path, model: str, device: str, progress: Progress
) -> None:
    """Split a 44.1 kHz stereo file into vocals and everything else."""
    import soundfile
    import torch
    from demucs.api import Separator

    samples, rate = soundfile.read(audio, dtype="float32", always_2d=True)

    def on_chunk(info: dict[str, Any]) -> None:
        done = info["segment_offset"] / info["audio_length"]
        progress(min(1.0, (info["model_idx_in_bag"] + done) / info["models"]))

    separator = Separator(model=model, device=device, callback=on_chunk, callback_arg={})
    mix, stems = separator.separate_tensor(torch.from_numpy(samples.T).contiguous(), rate)
    voice = stems["vocals"]
    for path, stem in ((vocals, voice), (instrumental, mix - voice)):
        soundfile.write(path, stem.clamp(-1, 1).numpy().T, separator.samplerate, subtype="PCM_16")
    del separator, stems
    release_memory()


def load_mono(audio: Path) -> NDArray[np.float32]:
    """Read a 16 kHz mono file."""
    import soundfile

    samples, rate = soundfile.read(audio, dtype="float32")
    if rate != SAMPLE_RATE or samples.ndim != 1:
        raise PipelineError("Unexpected audio format for analysis")
    return np.asarray(samples)


def transcribe(
    voice: NDArray[np.float32], model: str | None, device: str, progress: Progress
) -> Transcript:
    from faster_whisper import WhisperModel

    whisper = WhisperModel(
        model or ("large-v3-turbo" if device == "cuda" else "small"),
        device=device,
        compute_type="auto" if device == "cuda" else "int8",
    )
    segments, info = whisper.transcribe(
        voice,
        word_timestamps=True,
        vad_filter=True,
        # Repeated choruses make the decoder loop when it is fed with its own output.
        condition_on_previous_text=False,
        hallucination_silence_threshold=2.0,
    )
    words: list[HeardWord] = []
    for segment in segments:
        audible = [word for word in segment.words or [] if _is_audible(voice, word)]
        words.extend(
            HeardWord(
                start_ms=round(word.start * 1000),
                end_ms=round(word.end * 1000),
                text=word.word.strip(),
                ends_segment=word is audible[-1],
            )
            for word in audible
            if word.word.strip()
        )
        progress(min(1.0, segment.end / info.duration))
    del whisper
    release_memory()
    return Transcript(language=info.language if words else None, words=words)


def _is_audible(voice: NDArray[np.float32], word: Any) -> bool:
    """Discard words invented over silence."""
    chunk = voice[int(word.start * SAMPLE_RATE) : int(word.end * SAMPLE_RATE)]
    return chunk.size > 0 and float(np.sqrt(np.mean(chunk**2))) >= MIN_VOICE_RMS


def track_pitch(voice: NDArray[np.float32], device: str, progress: Progress) -> NDArray[np.float64]:
    """Return a MIDI pitch per 10 ms hop, NaN where nobody sings."""
    import torch
    import torchcrepe

    hop = SAMPLE_RATE * HOP_MS // 1000
    chunk = PITCH_CHUNK_S * SAMPLE_RATE
    curves = []
    for start in range(0, len(voice), chunk):
        frequency, periodicity = torchcrepe.predict(
            torch.from_numpy(voice[start : start + chunk].copy())[None],
            SAMPLE_RATE,
            hop,
            fmin=65,
            fmax=1000,
            model="full" if device == "cuda" else "tiny",
            return_periodicity=True,
            batch_size=512,
            device=device,
        )
        smooth = torchcrepe.filter.median(periodicity, 3)
        curve = torchcrepe.filter.median(frequency, 5)
        midi = 69 + 12 * torch.log2(curve / 440)
        midi[smooth < MIN_PERIODICITY] = torch.nan
        # Consecutive chunks share their boundary frame.
        frames = min(chunk, len(voice) - start) // hop
        curves.append(midi[0, :frames].double().cpu().numpy())
        progress(min(1.0, (start + chunk) / len(voice)))
    pitch = np.concatenate(curves) if curves else np.empty(0)
    pitch[_frame_rms(voice, hop, len(pitch)) < MIN_VOICE_RMS] = np.nan
    release_memory()
    return pitch


def _frame_rms(voice: NDArray[np.float32], hop: int, frames: int) -> NDArray[np.float64]:
    blocks = voice[: frames * hop].reshape(frames, hop).astype(np.float64)
    rms: NDArray[np.float64] = np.sqrt(np.mean(blocks**2, axis=1))
    return rms
