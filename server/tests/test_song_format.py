"""The song format is a contract with the clients: changing it must be a conscious decision."""

import json
from pathlib import Path

from selfstar.models import SongPackage

SCHEMA_DIR = Path(__file__).parents[2] / "docs" / "schema"


def test_published_schema_is_up_to_date():
    # To update it: uv run python -m tests.test_song_format
    assert json.loads((SCHEMA_DIR / "song.schema.json").read_text()) == _schema()


def test_sample_is_a_valid_song():
    text = (SCHEMA_DIR / "song.sample.json").read_text()
    package = SongPackage.model_validate_json(text)
    assert package.model_dump(by_alias=True, mode="json") == json.loads(text)


def _schema() -> dict:
    return SongPackage.model_json_schema(by_alias=True)


if __name__ == "__main__":
    (SCHEMA_DIR / "song.schema.json").write_text(json.dumps(_schema(), indent=2) + "\n")
