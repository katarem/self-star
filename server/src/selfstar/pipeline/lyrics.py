"""Builds karaoke lines: word times come from the transcription, text from LRCLIB if it matches."""

import math
import re
import unicodedata
from dataclasses import replace
from difflib import SequenceMatcher
from statistics import median

from selfstar.models import Line, Word
from selfstar.pipeline.base import HeardWord, TimedLine

MIN_MATCH_RATIO = 0.4
MAX_OFFSET_DEVIATION_MS = 4000
GUESSED_WORD_MS = 400
MIN_WORD_MS = 40
LAST_LINE_MS = 8000
# Recognition often stretches the first word of a line back over the pause before it.
EARLY_TOLERANCE_MS = 300
LATE_TOLERANCE_MS = 1000
OFFSET_CLUSTER_MS = 300

LINE_GAP_MS = 700
MAX_LINE_CHARS = 42


def normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    return "".join(char for char in decomposed if char.isalnum())


def align_lyrics(timed: list[TimedLine], heard: list[HeardWord]) -> list[Line] | None:
    """Place the words of ``timed`` on the times of ``heard``.

    The whole song is matched at once, which tolerates a constant offset between the lyrics and
    the video. Once corrected, the published time of each line bounds the times of its words.
    Returns None if they do not look like the same song.
    """
    rows = [(index, word) for index, line in enumerate(timed) for word in line.text.split()]
    expected = [
        line.start_ms + position * GUESSED_WORD_MS
        for line in timed
        for position in range(len(line.text.split()))
    ]
    if not rows or not heard:
        return None

    matcher = SequenceMatcher(
        None, [normalize(w) for _, w in rows], [normalize(h.text) for h in heard], autojunk=False
    )
    pairs = [
        (block.a + i, heard[block.b + i])
        for block in matcher.get_matching_blocks()
        for i in range(block.size)
        if normalize(rows[block.a + i][1])
    ]
    if not pairs:
        return None
    offsets = {row: word.start_ms - expected[row] for row, word in pairs}
    typical = median(offsets.values())
    anchors = {
        row: word for row, word in pairs if abs(offsets[row] - typical) <= MAX_OFFSET_DEVIATION_MS
    }
    if len(anchors) / len(rows) < MIN_MATCH_RATIO:
        return None

    offset = _line_offset(timed, anchors, round(typical))
    lines: list[Line] = []
    cursor = 0
    row = 0
    for index, line in enumerate(timed):
        texts = line.text.split()
        if not texts:
            continue
        window_start = max(cursor, line.start_ms + offset, 0)
        window_end = (
            timed[index + 1].start_ms + offset
            if index + 1 < len(timed)
            else window_start + LAST_LINE_MS
        )
        # The last window is only a guess when nothing marks where the singing stops.
        latest = window_end if index + 1 < len(timed) else math.inf
        known = [_within(anchors.get(row + i), window_start, latest) for i in range(len(texts))]
        words = _fill_times(texts, known, window_start, window_end, cursor)
        row += len(texts)
        cursor = words[-1].end_ms
        lines.append(_to_line(words))
    return lines


def _line_offset(timed: list[TimedLine], anchors: dict[int, HeardWord], fallback: int) -> int:
    """Delay of the video over the lyrics, measured where the lyrics are exact: line starts."""
    offsets = []
    row = 0
    for line in timed:
        count = len(line.text.split())
        if count and (first := anchors.get(row)):
            offsets.append(first.start_ms - line.start_ms)
        row += count
    if not offsets:
        return fallback
    # Stretched words are early by any amount, so they would drag a median; the good ones agree.
    cluster = max(
        ([o for o in offsets if abs(o - center) <= OFFSET_CLUSTER_MS] for center in offsets),
        # On a tie the latest one wins, as stretching only makes words early.
        key=lambda candidates: (len(candidates), median(candidates)),
    )
    return round(median(cluster))


def _within(word: HeardWord | None, start: int, end: float) -> HeardWord | None:
    """Trim a heard word to the window of its line, or discard it if it belongs elsewhere."""
    if word is None:
        return None
    if word.end_ms <= start - EARLY_TOLERANCE_MS or word.start_ms >= end + LATE_TOLERANCE_MS:
        return None
    if word.start_ms >= start - EARLY_TOLERANCE_MS:
        return word
    return replace(word, start_ms=start, end_ms=max(word.end_ms, start + MIN_WORD_MS))


def _fill_times(
    texts: list[str], known: list[HeardWord | None], start: int, end: int, cursor: int
) -> list[Word]:
    """Use the known times and spread the remaining words over the gaps, by length."""
    spans: list[tuple[int, int]] = []
    index = 0
    previous_end = start
    while index < len(texts):
        word = known[index]
        if word:
            spans.append((word.start_ms, word.end_ms))
            previous_end = word.end_ms
            index += 1
            continue
        stop = index
        while stop < len(texts) and known[stop] is None:
            stop += 1
        gap_end = min(end, previous_end + GUESSED_WORD_MS * (stop - index))
        if stop < len(texts):
            following = known[stop]
            assert following is not None
            gap_end = following.start_ms
        gap = max(0, gap_end - previous_end)
        weights = [len(text) + 1 for text in texts[index:stop]]
        position = float(previous_end)
        for weight in weights:
            size = gap * weight / sum(weights)
            spans.append((round(position), round(position + size)))
            position += size
        previous_end += gap
        index = stop

    words = []
    for text, (word_start, word_end) in zip(texts, spans, strict=True):
        word_start = max(word_start, cursor)
        cursor = max(word_end, word_start + MIN_WORD_MS)
        words.append(Word(start_ms=word_start, end_ms=cursor, text=text))
    return words


def lines_from_transcript(heard: list[HeardWord]) -> list[Line]:
    """Split a transcription into lines short enough to be read while singing."""
    lines: list[Line] = []
    current: list[Word] = []
    cursor = 0
    for index, word in enumerate(heard):
        start = max(word.start_ms, cursor)
        cursor = max(word.end_ms, start + MIN_WORD_MS)
        current.append(Word(start_ms=start, end_ms=cursor, text=word.text.strip()))
        length = sum(len(w.text) + 1 for w in current)
        following = heard[index + 1] if index + 1 < len(heard) else None
        if (
            following is None
            or word.ends_segment
            or following.start_ms - cursor >= LINE_GAP_MS
            or length + len(following.text) > MAX_LINE_CHARS
            or (length > MAX_LINE_CHARS / 2 and re.search(r"[.,;:!?]$", word.text.strip()))
        ):
            lines.append(_to_line(current))
            current = []
    return lines


def _to_line(words: list[Word]) -> Line:
    """Join words; every word but the last keeps a trailing space so texts concatenate."""
    spaced = [
        word.model_copy(update={"text": word.text + ("" if word is words[-1] else " ")})
        for word in words
    ]
    return Line(
        start_ms=words[0].start_ms,
        end_ms=words[-1].end_ms,
        text="".join(word.text for word in spaced),
        words=spaced,
    )
