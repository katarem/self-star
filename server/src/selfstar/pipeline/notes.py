"""Turns the pitch curve of the vocals into the notes that players must sing."""

import numpy as np
from numpy.typing import NDArray

from selfstar.models import Line, Note

HOP_MS = 10
MAX_GAP_FRAMES = 6
MIN_NOTE_FRAMES = 8
SPLIT_SEMITONES = 0.75
SPLIT_FRAMES = 4
# Shorter neighbours one semitone away are slides, not notes that a player could aim at.
ORNAMENT_MS = 160
# Anything shorter cannot be aimed at and is drawn as a dot.
MIN_AIMABLE_MS = 250
MAX_NOTE_GAP_MS = 120
# Held notes usually outlast the end that speech recognition gives to a word.
MAX_TAIL_MS = 1500


def add_notes(lines: list[Line], pitch: NDArray[np.float64]) -> list[Line]:
    """Return the lines with their notes. ``pitch`` holds a MIDI value per hop, NaN if unvoiced."""
    result = []
    for index, line in enumerate(lines):
        limit = lines[index + 1].start_ms if index + 1 < len(lines) else len(pitch) * HOP_MS
        words = []
        notes: list[Note] = []
        for position, word in enumerate(line.words):
            next_start = (
                line.words[position + 1].start_ms if position + 1 < len(line.words) else limit
            )
            stop_ms = max(word.end_ms, min(next_start, word.end_ms + MAX_TAIL_MS))
            segments = _segments(
                pitch,
                word.start_ms // HOP_MS,
                word.end_ms // HOP_MS,
                min(stop_ms // HOP_MS, len(pitch)),
            )
            found = [
                Note(
                    start_ms=first * HOP_MS,
                    end_ms=last * HOP_MS,
                    midi=round(float(np.nanmedian(pitch[first:last]))),
                    word_index=position,
                )
                for first, last in segments
            ]
            end = max([word.end_ms, *(note.end_ms for note in found)])
            words.append(word.model_copy(update={"end_ms": end}))
            notes.extend(_absorb_short(_merge(found)))
        result.append(
            line.model_copy(update={"words": words, "notes": notes, "end_ms": words[-1].end_ms})
        )
    return result


def _segments(
    pitch: NDArray[np.float64], start: int, word_end: int, stop: int
) -> list[tuple[int, int]]:
    """Find stretches of stable pitch as half-open frame ranges."""
    segments: list[tuple[int, int]] = []
    first = last = -1  # current segment, "last" being its latest voiced frame
    deviating = 0

    def close(end: int) -> None:
        if first >= 0 and end - first >= MIN_NOTE_FRAMES:
            segments.append((first, end))

    for frame in range(start, stop):
        if np.isnan(pitch[frame]):
            if first >= 0 and frame - last > MAX_GAP_FRAMES:
                close(last + 1)
                first, deviating = -1, 0
            if first < 0 and frame >= word_end:
                return segments
            continue
        if first < 0:
            if frame >= word_end:
                return segments
            first, deviating = frame, 0
        elif frame - first >= SPLIT_FRAMES:
            center = np.nanmedian(pitch[first : frame - deviating])
            deviating = deviating + 1 if abs(pitch[frame] - center) >= SPLIT_SEMITONES else 0
            if deviating >= SPLIT_FRAMES:
                close(frame - deviating + 1)
                first, deviating = frame - deviating + 1, 0
        last = frame
    close(last + 1)
    return segments


def _merge(notes: list[Note]) -> list[Note]:
    """Join touching notes of the same pitch, and short slides into the longer note beside them."""
    merged: list[Note] = []
    for note in notes:
        previous = merged[-1] if merged else None
        if previous and note.start_ms - previous.end_ms <= MAX_GAP_FRAMES * HOP_MS:
            longest, shortest = sorted((previous, note), key=_duration, reverse=True)
            distance = abs(previous.midi - note.midi)
            if distance == 0 or (distance == 1 and _duration(shortest) < ORNAMENT_MS):
                merged[-1] = previous.model_copy(
                    update={"end_ms": note.end_ms, "midi": longest.midi}
                )
                continue
        merged.append(note)
    return merged


def _absorb_short(notes: list[Note]) -> list[Note]:
    """Give the time of the notes too short to sing to the longest note beside them.

    A short note with silence around it is dropped, unless it is all its word has.
    """
    remaining = list(notes)
    while len(remaining) > 1:
        index = min(range(len(remaining)), key=lambda i: _duration(remaining[i]))
        short = remaining[index]
        if _duration(short) >= MIN_AIMABLE_MS:
            break
        beside = [
            position
            for position in (index - 1, index + 1)
            if 0 <= position < len(remaining)
            and _gap(remaining[position], short) <= MAX_NOTE_GAP_MS
        ]
        if beside:
            target = max(beside, key=lambda i: _duration(remaining[i]))
            remaining[target] = remaining[target].model_copy(
                update={
                    "start_ms": min(short.start_ms, remaining[target].start_ms),
                    "end_ms": max(short.end_ms, remaining[target].end_ms),
                }
            )
        del remaining[index]
    # Absorbing may leave two notes of the same pitch side by side.
    return _merge(remaining)


def _gap(a: Note, b: Note) -> int:
    return max(a.start_ms, b.start_ms) - min(a.end_ms, b.end_ms)


def _duration(note: Note) -> int:
    return note.end_ms - note.start_ms
