import { describe, expect, it } from "vitest";
import { isNewerVersion, parseLatestRelease } from "./releases";

describe("isNewerVersion", () => {
  it("compares numbers, not text", () => {
    expect(isNewerVersion("0.10.0", "0.9.3")).toBe(true);
    expect(isNewerVersion("0.3.0", "0.3.0")).toBe(false);
    expect(isNewerVersion("0.2.9", "0.3.0")).toBe(false);
  });

  it("refuses versions it cannot read instead of guessing", () => {
    expect(isNewerVersion("0.3.0-rc.1", "0.2.0")).toBe(false);
    expect(isNewerVersion("0.3.0", "dev")).toBe(false);
  });
});

describe("parseLatestRelease", () => {
  const apkUrl =
    "https://github.com/katarem/self-star/releases/download/v0.3.0/SelfStar_0.3.0_android.apk";

  it("finds the APK of the release by its name", () => {
    const release = parseLatestRelease({
      tag_name: "v0.3.0",
      assets: [
        { name: "SelfStar_0.3.0_android.apk", browser_download_url: apkUrl },
        { name: "SHA256SUMS", browser_download_url: apkUrl },
      ],
    });
    expect(release).toEqual({
      version: "0.3.0",
      apk: { url: apkUrl, fileName: "SelfStar_0.3.0_android.apk" },
    });
  });

  it("ignores downloads that do not come from this project", () => {
    const release = parseLatestRelease({
      tag_name: "v0.3.0",
      assets: [
        {
          name: "SelfStar_0.3.0_android.apk",
          browser_download_url: "https://example.com/SelfStar_0.3.0_android.apk",
        },
      ],
    });
    expect(release?.apk).toBeNull();
  });

  it("rejects answers without a version", () => {
    expect(parseLatestRelease({ message: "Not Found" })).toBeNull();
    expect(parseLatestRelease({ tag_name: "latest" })).toBeNull();
  });
});
