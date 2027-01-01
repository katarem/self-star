import { describe, expect, it } from "vitest";
import { assetUrl, pickDownloads, type Release } from "./downloads";

const asset = (name: string, size = 1_000_000) => ({
  name,
  size,
  browser_download_url: `https://example.test/${name}`,
});

const release: Release = {
  tag_name: "v1.2.3",
  assets: [
    asset("compose.yaml"),
    asset("SelfStar_1.2.3_amd64.AppImage"),
    asset("SelfStar_1.2.3_amd64.deb"),
    asset("SelfStar_1.2.3_android.apk", 24_600_000),
    asset("SelfStar_1.2.3_universal.dmg"),
    asset("SelfStar_1.2.3_x64_en-US.msi"),
  ],
};

describe("pickDownloads", () => {
  it("offers one installer per file type with its size in megabytes", () => {
    const downloads = pickDownloads(release);

    expect(downloads.map(({ extension }) => extension)).toEqual([
      ".apk",
      ".msi",
      ".dmg",
      ".AppImage",
      ".deb",
    ]);
    expect(downloads[0]).toMatchObject({ platform: "android", megabytes: 25 });
  });

  it("fails when the release lacks an installer", () => {
    const incomplete = { ...release, assets: release.assets.slice(0, 2) };

    expect(() => pickDownloads(incomplete)).toThrow("v1.2.3 has no .apk installer");
  });
});

describe("assetUrl", () => {
  it("returns the address of a file of the release", () => {
    expect(assetUrl(release, "compose.yaml")).toBe("https://example.test/compose.yaml");
  });

  it("fails when the file is not in the release", () => {
    expect(() => assetUrl(release, "compose.cpu.yaml")).toThrow("has no compose.cpu.yaml");
  });
});
