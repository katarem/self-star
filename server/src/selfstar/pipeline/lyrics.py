"""Builds karaoke lines: word times come from the transcription, text from LRCLIB if it matches."""

import re
import unicodedata
from difflib import SequenceMatcher
from statistics import median

from selfstar.models import Line, Word
from selfstar.pipeline.base import HeardWord, TimedLine

MIN_MATCH_RATIO = 0.4
MAX_OFFSET_DEVIATION_MS = 4000
GUESSED_WORD_MS = 400
MIN_WORD_MS = 40
LAST_LINE_MS = 8000

LINE_GAP_MS = 700
MAX_LINE_CHARS = 42


def normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    return "".join(char for char in decomposed if char.isalnum())


def align_lyrics(timed: list[TimedLine], heard: list[HeardWord]) -> list[Line] | None:
    """Place the words of ``timed`` on the times of ``heard``.

    The whole song is matched at once, which tolerates a constant offset between the lyrics and
    the video. Returns None if they do not look like the same song.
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
    offset = round(median(offsets.values()))
    anchors = {
        row: word for row, word in pairs if abs(offsets[row] - offset) <= MAX_OFFSET_DEVIATION_MS
    }
    if len(anchors) / len(rows) < MIN_MATCH_RATIO:
        return None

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
        known = [anchors.get(row + i) for i in range(len(texts))]
        words = _fill_times(texts, known, window_start, window_end, cursor)
        row += len(texts)
        cursor = words[-1].end_ms
        lines.append(_to_line(words))
    return lines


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
