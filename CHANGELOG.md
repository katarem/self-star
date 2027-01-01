# Changelog

## 0.3.0 - 2027-01-01

### Features

- **client:** add replays, phone microphones and in-app updates (#6)

### Bug fixes

- **ci:** name the updater bundles the way Tauri 2 writes them (#7)

## 0.2.0 - 2027-01-01

### Features

- **client:** correct each singer's pitch with a reference tone (#4)

### Bug fixes

- **client:** wait for the guide before starting the song (#3)

## 0.1.1 - 2027-01-01

### Bug fixes

- **client:** keep the original voice audible when it is turned up mid-song
- **server:** stop lyric lines from starting before their published time
- **server:** merge notes too short to sing
- **client:** draw what is sung as lines instead of dots
- **server:** handle tied line offsets and slow closing lines

## 0.1.0 - 2026-12-31

### Features

- **server:** import YouTube songs and prepare them for karaoke
- **engine:** detect pitch and score several microphones
- **client:** add library, song creation, karaoke and scoring screens
- **client:** run microphone commands in order and document the song format

### Bug fixes

- address review findings in worker, navigation, signing and release
