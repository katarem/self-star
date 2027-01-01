import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { isNewerVersion, parseLatestRelease, RELEASES_API } from "./releases";

export type UpdateCheck =
  | { status: "current"; version: string }
  | { status: "available"; version: string; install: () => Promise<void> };

/** Phones cannot replace themselves with the updater, so they download the APK themselves. */
export const isAndroid = () => /Android/i.test(navigator.userAgent);

/** Looks for a newer release than the running one and says how to install it. */
export async function checkForUpdate(): Promise<UpdateCheck> {
  const current = await getVersion();
  return isAndroid() ? checkAndroid(current) : checkDesktop(current);
}

async function checkDesktop(current: string): Promise<UpdateCheck> {
  const update = await check();
  if (!update || !isNewerVersion(update.version, current)) {
    return { status: "current", version: current };
  }
  return {
    status: "available",
    version: update.version,
    install: async () => {
      await update.downloadAndInstall();
      await relaunch();
    },
  };
}

async function checkAndroid(current: string): Promise<UpdateCheck> {
  const response = await fetch(RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`the releases answered ${response.status}`);
  const release = parseLatestRelease(await response.json());
  if (!release) throw new Error("the latest release has no readable version");
  if (!isNewerVersion(release.version, current) || !release.apk) {
    return { status: "current", version: current };
  }
  const apk = release.apk;
  return {
    status: "available",
    version: release.version,
    install: () =>
      invoke<void>("plugin:app-install|install", { url: apk.url, fileName: apk.fileName }),
  };
}
