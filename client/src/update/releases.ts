/** Where the releases of this project are published. Updates only come from here. */
export const RELEASES_API = "https://api.github.com/repos/katarem/self-star/releases/latest";
export const RELEASE_DOWNLOADS = "https://github.com/katarem/self-star/releases/download/";

export interface Release {
  version: string;
  /** Android package for this release, if it has one. */
  apk: { url: string; fileName: string } | null;
}

/** True when `candidate` is a later `major.minor.patch` than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const now = parseVersion(current);
  if (!next || !now) return false;
  for (let part = 0; part < 3; part++) {
    const difference = (next[part] ?? 0) - (now[part] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

function parseVersion(version: string): number[] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Reads the answer of the GitHub releases API. Anything unexpected is rejected, not guessed. */
export function parseLatestRelease(value: unknown): Release | null {
  if (!isRecord(value) || typeof value.tag_name !== "string") return null;
  const version = value.tag_name.replace(/^v/, "");
  if (!parseVersion(version)) return null;
  const apkName = `SelfStar_${version}_android.apk`;
  const assets = Array.isArray(value.assets) ? value.assets : [];
  const asset = assets.find(
    (item): item is { name: string; browser_download_url: string } =>
      isRecord(item) &&
      item.name === apkName &&
      typeof item.browser_download_url === "string" &&
      item.browser_download_url.startsWith(RELEASE_DOWNLOADS),
  );
  return {
    version,
    apk: asset ? { url: asset.browser_download_url, fileName: asset.name } : null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
