//! The engine reads the song format documented in `docs/schema`.

use selfstar_engine::Song;

#[test]
fn reads_the_sample_song() {
    let song: Song =
        serde_json::from_str(include_str!("../../../../docs/schema/song.sample.json")).unwrap();
    assert_eq!(song.lines[0].notes[1].midi, 67);
    assert_eq!(song.lines[0].notes[1].start_ms, 1000);
}
