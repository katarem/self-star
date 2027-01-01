export interface ReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

export interface Release {
  tag_name: string;
  assets: ReleaseAsset[];
}

export type Platform = "android" | "windows" | "macos" | "linux";

export interface Download {
  platform: Platform;
  extension: string;
  url: string;
  megabytes: number;
}

const INSTALLERS: ReadonlyArray<{ platform: Platform; extension: string }> = [
  { platform: "android", extension: ".apk" },
  { platform: "windows", extension: ".msi" },
  { platform: "macos", extension: ".dmg" },
  { platform: "linux", extension: ".AppImage" },
  { platform: "linux", extension: ".deb" },
];

/** Fails when an installer is missing, so that a broken page is never published. */
export function pickDownloads(release: Release): Download[] {
  return INSTALLERS.map(({ platform, extension }) => {
    const asset = release.assets.find(({ name }) => name.endsWith(extension));
    if (!asset) {
      throw new Error(`Release ${release.tag_name} has no ${extension} installer`);
    }
    return {
      platform,
      extension,
      url: asset.browser_download_url,
      megabytes: Math.round(asset.size / 1_000_000),
    };
  });
}

export function assetUrl(release: Release, fileName: string): string {
  const asset = release.assets.find(({ name }) => name === fileName);
  if (!asset) {
    throw new Error(`Release ${release.tag_name} has no ${fileName}`);
  }
  return asset.browser_download_url;
}
