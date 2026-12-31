# 1. Technology stack

- Status: accepted
- Date: 2026-12-31

## Context

SelfStar needs neural networks on the server (voice removal, speech recognition, pitch tracking) and
low-latency capture of several microphones on the clients (Windows, Linux, macOS, Android). The owner
asked to put performance ahead of the usual stack (Spring Boot, React SPA, Compose Multiplatform).

## Decision

| Part | Choice | Reason |
|------|--------|--------|
| Server | Python 3.12, FastAPI, SQLite | Demucs, faster-whisper and CREPE are Python libraries. The models take nearly all the time, so a faster web framework would not be noticed. SQLite is enough for one writer and avoids a second container. |
| Client shell | Tauri 2 | One code base for every platform, using the system web view, which plays video with hardware decoding. |
| Client engine | Rust with cpal | Runs pitch detection outside the interface thread and reaches every channel of every input device, which browsers do not offer. |
| Client interface | React, TypeScript, Vite | Already part of the usual stack. |
| Repository | One for everything | Server and client share the song format and are released together. |

## Alternatives

- **Compose Multiplatform**: no common multi-device audio input, nor a common video player on desktop.
- **Web application served by the server**: browsers require HTTPS to use microphones, which is a
  burden in a home network, and they hide the channels of a device.
- **Spring Boot in front of a Python worker**: two services and a queue to serve a handful of requests.

## Consequences

- Linux uses WebKitGTK, whose video support depends on GStreamer plugins. The AppImage bundles them.
- The CUDA image is large, because it includes PyTorch and the NVIDIA libraries.
- Two languages in the client. The Rust side is limited to audio and scoring.
