import type { Release } from "./downloads";

export const REPOSITORY_URL = "https://github.com/katarem/self-star";
const LATEST_RELEASE_URL = "https://api.github.com/repos/katarem/self-star/releases/latest";

let latest: Promise<Release> | undefined;

async function fetchLatestRelease(): Promise<Release> {
  const token = process.env.GITHUB_TOKEN;
  const response = await fetch(LATEST_RELEASE_URL, {
    headers: {
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} for ${LATEST_RELEASE_URL}`);
  }
  return (await response.json()) as Release;
}

/** Read at build time, once for all the pages. */
export function latestRelease(): Promise<Release> {
  latest ??= fetchLatestRelease();
  return latest;
}
