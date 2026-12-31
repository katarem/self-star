from selfstar.pipeline.base import HeardWord, TimedLine
from selfstar.pipeline.lrclib import parse_lrc
from selfstar.pipeline.lyrics import align_lyrics, lines_from_transcript

TIMED = [
    TimedLine(1000, "¿Quién canta aquí?"),
    TimedLine(4000, "Todos cantan juntos hoy"),
    TimedLine(7000, ""),
]


def heard(*words: tuple[int, int, str]) -> list[HeardWord]:
    return [HeardWord(start, end, text) for start, end, text in words]


def assert_consistent(lines):
    cursor = 0
    for line in lines:
        assert line.text == "".join(word.text for word in line.words)
        assert (line.start_ms, line.end_ms) == (line.words[0].start_ms, line.words[-1].end_ms)
        for word in line.words:
            assert cursor <= word.start_ms < word.end_ms
            cursor = word.end_ms


def test_lrc_lines_may_carry_several_timestamps():
    assert parse_lrc("[ar:Band]\n[00:10.50][00:01.00] Hey  you\n[00:12.00]") == [
        TimedLine(1000, "Hey you"),
        TimedLine(10_500, "Hey you"),
        TimedLine(12_000, ""),
    ]


def test_word_timestamps_of_enhanced_lrc_are_not_shown():
    assert parse_lrc("[00:01.00] <00:01.00> Hello <00:01.50>you") == [TimedLine(1000, "Hello you")]


def test_alignment_keeps_published_text_and_corrects_the_offset():
    lines = align_lyrics(
        TIMED,
        heard(
            (6000, 6400, "quien"), (6400, 6900, "canta"), (7000, 7500, "aqui"),
            (9000, 9400, "todos"), (10_000, 10_500, "juntos"), (10_600, 11_000, "hoy"),
        ),
    )  # fmt: skip
    assert [line.text for line in lines] == ["¿Quién canta aquí?", "Todos cantan juntos hoy"]
    assert lines[0].words[1].start_ms == 6400
    missing = lines[1].words[1]
    assert (missing.start_ms, missing.end_ms) == (9400, 10_000)
    assert_consistent(lines)


def test_line_without_any_heard_word_uses_its_own_window():
    lines = align_lyrics(
        [*TIMED[:2], TimedLine(7000, "la la"), TimedLine(9000, "")],
        heard((1000, 1400, "quien"), (1400, 1900, "canta"), (2000, 2500, "aqui"),
              (4000, 4400, "todos"), (4400, 5000, "cantan"), (5000, 5500, "juntos"),
              (5600, 6000, "hoy")),
    )  # fmt: skip
    assert lines[2].start_ms == 7000
    assert lines[2].end_ms <= 9000
    assert_consistent(lines)


def test_line_does_not_start_before_its_published_time():
    timed = [TimedLine(1000, "quien canta aqui"), TimedLine(8000, "todos cantan juntos")]
    lines = align_lyrics(
        timed,
        heard((1000, 1400, "quien"), (1400, 1900, "canta"), (2000, 2500, "aqui"),
              # Stretched back over the pause.
              (2500, 8400, "todos"), (8400, 9000, "cantan"), (9000, 9500, "juntos")),
    )  # fmt: skip
    assert lines[1].start_ms == 8000
    assert_consistent(lines)


def test_word_heard_far_before_its_line_is_ignored():
    timed = [
        TimedLine(1000, "quien canta"),
        TimedLine(8000, "todos cantan juntos"),
        TimedLine(12_000, "hoy"),
    ]
    lines = align_lyrics(
        timed,
        heard((1000, 1400, "quien"), (1400, 1900, "canta"),
              (5000, 5400, "todos"), (8400, 9000, "cantan"), (9000, 9500, "juntos"),
              (12_000, 12_500, "hoy")),
    )  # fmt: skip
    assert lines[1].start_ms == 8000
    assert_consistent(lines)


def test_stretched_line_does_not_set_the_offset_when_no_two_lines_agree():
    timed = [TimedLine(10_000, "quien canta"), TimedLine(20_000, "todos cantan")]
    lines = align_lyrics(
        timed,
        heard((7000, 10_500, "quien"), (10_500, 11_000, "canta"),
              (20_000, 20_400, "todos"), (20_400, 21_000, "cantan")),
    )  # fmt: skip
    assert lines[0].start_ms == 10_000


def test_slow_last_line_keeps_the_heard_times():
    words = [f"word{i}" for i in range(20)]
    timed = [TimedLine(1000, " ".join(words))]
    slow = [(1000 + i * 500, 1400 + i * 500, word) for i, word in enumerate(words)]
    lines = align_lyrics(timed, heard(*slow))
    assert lines[0].end_ms == 10_900


def test_lyrics_of_another_song_are_rejected():
    assert align_lyrics(TIMED, heard((0, 500, "completely"), (500, 900, "different"))) is None


def test_transcript_is_split_into_short_lines():
    words = [HeardWord(i * 300, i * 300 + 250, f"word{i}") for i in range(20)]
    words.append(HeardWord(9000, 9300, "late"))
    lines = lines_from_transcript(words)
    assert all(len(line.text) <= 42 for line in lines)
    assert lines[-1].text == "late"
    assert sum(len(line.words) for line in lines) == 21
    assert_consistent(lines)
