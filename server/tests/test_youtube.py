import pytest

from selfstar.pipeline.youtube import guess_metadata


@pytest.mark.parametrize(
    ("title", "channel", "expected"),
    [
        ("Band - Tune (Official Video)", "BandVEVO", ("Tune", "Band")),
        ("Band \u2013 Tune [Letra] (Remastered 2011)", "x", ("Tune", "Band")),
        ("Tune", "Band - Topic", ("Tune", "Band")),
        ("Tune (feat. Friend)", "BandVEVO", ("Tune (feat. Friend)", "Band")),
        ("Band - Tune | Official Audio", "x", ("Tune", "Band")),
        ('Band - "Tune" (Live)', "x", ("Tune (Live)", "Band")),
    ],
)
def test_metadata_is_guessed_from_the_title(title, channel, expected):
    assert guess_metadata(title, channel) == expected
