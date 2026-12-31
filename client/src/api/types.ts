export type SongStatus =
  "queued" | "downloading" | "separating" | "transcribing" | "analyzing" | "ready" | "failed";

export interface Song {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  status: SongStatus;
  progress: number;
  error: string | null;
  hasLyrics: boolean;
  hasNotes: boolean;
  createdAt: string;
}

export interface SearchResult {
  videoId: string;
  title: string;
  channel: string;
  track: string;
  artist: string;
  durationMs: number;
  thumbnailUrl: string;
  songId: string | null;
}

export interface Word {
  startMs: number;
  endMs: number;
  text: string;
}

export interface Note {
  startMs: number;
  endMs: number;
  midi: number;
  wordIndex: number;
}

export interface Line {
  startMs: number;
  endMs: number;
  text: string;
  words: Word[];
  notes: Note[];
}

export interface SongPackage {
  schemaVersion: 1;
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  lyricsSource: "lrclib" | "whisper" | "none";
  lines: Line[];
}

export interface Health {
  status: "ok";
  version: string;
  device: string;
  authRequired: boolean;
}

export type MediaFile = "instrumental.m4a" | "vocals.m4a" | "video.mp4" | "cover.jpg";
