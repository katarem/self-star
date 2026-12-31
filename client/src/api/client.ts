import type { Health, MediaFile, SearchResult, Song, SongPackage } from "./types";

export interface ServerConfig {
  url: string;
  token: string;
}

/** `code` is "network" when the server cannot be reached; otherwise the server's own code. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Accepts what people type, such as "192.168.1.20:8000". Returns null if it is not a URL. */
export function normalizeServerUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
    return (url.origin + url.pathname).replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export class ApiClient {
  constructor(private readonly config: ServerConfig) {}

  health = () => this.request<Health>("/health");
  songs = () => this.request<Song[]>("/songs");
  song = (id: string) => this.request<Song>(`/songs/${id}`);
  songPackage = (id: string) => this.request<SongPackage>(`/songs/${id}/song.json`);
  search = (query: string) =>
    this.request<SearchResult[]>(`/search?limit=12&q=${encodeURIComponent(query)}`);
  importSong = (videoId: string, title: string, artist: string) =>
    this.request<Song>("/songs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId, title, artist }),
    });
  retry = (id: string) => this.request<Song>(`/songs/${id}/retry`, { method: "POST" });
  remove = (id: string) => this.request<void>(`/songs/${id}`, { method: "DELETE" });

  mediaUrl = (id: string, file: MediaFile) => this.streamUrl(`/songs/${id}/media/${file}`);

  /** Reports every change of a song until it is ready or failed. Returns a cancel function. */
  watch(id: string, onChange: (song: Song) => void): () => void {
    const source = new EventSource(this.streamUrl(`/songs/${id}/events`));
    source.addEventListener("status", (event) => {
      const song: Song = JSON.parse(event.data);
      if (song.status === "ready" || song.status === "failed") source.close();
      onChange(song);
    });
    return () => source.close();
  }

  /** Media elements and EventSource cannot send headers, so the token goes in the URL. */
  private streamUrl(path: string): string {
    const query = this.config.token ? `?token=${encodeURIComponent(this.config.token)}` : "";
    return `${this.config.url}/api${path}${query}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.config.token) headers.set("Authorization", `Bearer ${this.config.token}`);
    let response: Response;
    try {
      response = await fetch(`${this.config.url}/api${path}`, { ...init, headers });
    } catch (cause) {
      throw new ApiError("network", String(cause));
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new ApiError(body?.detail?.code ?? "unexpected", body?.detail?.message ?? "");
    }
    return response.status === 204 ? (undefined as T) : response.json();
  }
}
