# SelfStar

Self-hosted karaoke. Search for a song on YouTube, let your server remove the voice and time the
lyrics, and sing it from your computer or Android device, with SingStar-like scoring for up to four
players.

**Download it from [katarem.github.io/self-star](https://katarem.github.io/self-star/).**

## Features

- **Create songs** from a YouTube search inside the app.
- **Karaoke mode**: the voice is removed and the original video plays in the background.
- **Lyrics timed word by word**, from [LRCLIB](https://lrclib.net) when available and otherwise
  transcribed from the song.
- **Scoring** by pitch, in any octave, with three difficulties.
- **Local multiplayer**, with one microphone per player or a single one shared by turns.
- **Library** with every song you have created, ready to sing again.

## Server

Requirements: Docker and, for the default image, an NVIDIA graphics card with the
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html).

```bash
docker compose up -d                        # NVIDIA graphics card
docker compose -f compose.cpu.yaml up -d    # without it: works too, but songs take longer
```

The server listens on port 8000. The first song takes longer, because the models are downloaded to the
data volume. `curl http://localhost:8000/api/health` tells whether it is using `cuda` or `cpu`.

Copy `.env.example` to `.env` to change the settings. If the server can be reached from outside your
home, set `SELFSTAR_ACCESS_TOKEN` and put it behind a reverse proxy with HTTPS.

### If YouTube asks to confirm that you are not a bot

Export the cookies of a YouTube session to a `cookies.txt` file, mount it in the container and set
`SELFSTAR_YOUTUBE_COOKIES_FILE` to its path. YouTube changes often: updating the image also updates
yt-dlp.

## Apps

Download the one for your system from the releases page. On first run it asks for the address of the
server, for example `192.168.1.20:8000`.

| System | File |
|--------|------|
| Windows | `.msi` |
| Linux | `.AppImage` or `.deb` |
| macOS | `.dmg` |
| Android 8 or later | `.apk` |

The Windows and macOS installers are not signed by a registered developer, so the system blocks them the
first time. On Windows choose *More info > Run anyway*; on macOS, *Open Anyway* in *System Settings >
Privacy & Security*.

### Microphones

- Every channel of every input is a microphone. Receivers with two microphones, such as SingStar's, show
  up as channels 1 and 2 of the same device.
- On Android, using several USB microphones at once depends on the device.
- If you sing well but do not score, measure the delay in *Settings*.
- Loud speakers next to the microphone can score by themselves: keep the microphone close to your mouth.

## Development

| Path | Content |
|------|---------|
| `server/` | API and song pipeline (Python) |
| `client/src/` | Interface (React) |
| `client/src-tauri/` | Desktop and Android shell (Tauri) |
| `client/crates/engine/` | Pitch detection and scoring, free of hardware |
| `client/crates/audio/` | Microphone capture |
| `site/` | Download page, published on GitHub Pages (Astro) |
| `docs/` | Decisions and song format |

```bash
cd server
uv sync --extra cpu && uv run --extra cpu selfstar      # http://localhost:8000
uv run --extra cpu pytest

cd client
pnpm install && pnpm tauri dev
pnpm lint && pnpm test && cargo test --workspace

cd site
pnpm install && pnpm dev                                # http://localhost:4321/self-star/
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Merging to `main` publishes a release if there is any `feat`, `fix` or `perf` commit. Add the
`installers` label to a pull request to build every installer before merging.

To sign the APK, add these repository secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`
and `ANDROID_KEY_ALIAS`. Without them each release is signed with a different temporary key, and Android
requires uninstalling the previous one first.

## Legal

SelfStar is meant for personal use at home. Downloading videos may be against YouTube's terms of service,
and songs are protected by copyright: you are responsible for what you import.
