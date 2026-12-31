import numpy as np

from selfstar.models import Line, Word
from selfstar.pipeline.notes import add_notes


def line(*words: tuple[int, int]) -> Line:
    items = [Word(start_ms=start, end_ms=end, text="la ") for start, end in words]
    return Line(start_ms=words[0][0], end_ms=words[-1][1], text="la " * len(words), words=items)


def curve(length: int, *parts: tuple[int, int, float]) -> np.ndarray:
    pitch = np.full(length, np.nan)
    for start, end, midi in parts:
        pitch[start:end] = midi
    return pitch


def notes_of(result: Line) -> list[tuple[int, int, int, int]]:
    return [(n.start_ms, n.end_ms, n.midi, n.word_index) for n in result.notes]


def test_each_word_gets_its_own_note():
    result = add_notes([line((0, 500), (500, 1000))], curve(100, (0, 100, 60.2)))[0]
    assert notes_of(result) == [(0, 500, 60, 0), (500, 1000, 60, 1)]


def test_pitch_change_splits_a_word():
    result = add_notes([line((0, 1000))], curve(100, (0, 50, 60), (50, 100, 64)))[0]
    assert notes_of(result) == [(0, 500, 60, 0), (500, 1000, 64, 0)]


def test_vibrato_does_not_split_a_note():
    pitch = 60 + 0.6 * np.sin(np.arange(100))
    assert len(add_notes([line((0, 1000))], pitch)[0].notes) == 1


def test_held_note_extends_past_the_recognised_word():
    result = add_notes([line((0, 300))], curve(200, (0, 120, 62)))[0]
    assert notes_of(result) == [(0, 1200, 62, 0)]
    assert result.end_ms == 1200


def test_short_blips_and_silence_produce_no_notes():
    assert add_notes([line((0, 1000))], curve(100, (10, 14, 60)))[0].notes == []


def test_short_slide_joins_the_note_it_leads_to():
    result = add_notes([line((0, 1000))], curve(100, (0, 10, 59), (10, 100, 60)))[0]
    assert notes_of(result) == [(0, 1000, 60, 0)]


def test_short_notes_are_absorbed_by_the_longest_neighbour():
    pitch = curve(100, (0, 40, 60), (40, 52, 65), (52, 100, 62))
    result = add_notes([line((0, 1000))], pitch)[0]
    assert notes_of(result) == [(0, 400, 60, 0), (400, 1000, 62, 0)]


def test_isolated_short_note_is_dropped_when_the_word_has_others():
    result = add_notes([line((0, 1000))], curve(100, (0, 50, 60), (70, 80, 67)))[0]
    assert notes_of(result) == [(0, 500, 60, 0)]


def test_short_word_keeps_its_only_note():
    result = add_notes([line((0, 150))], curve(15, (0, 15, 60)))[0]
    assert notes_of(result) == [(0, 150, 60, 0)]
