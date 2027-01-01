#!/usr/bin/env python3
"""Writes latest.json, the manifest that installed desktop versions read to find an update.

Usage: updater-manifest.py <version> <owner/repo> <directory>

The directory holds the release assets. Every platform needs exactly one updater bundle and the
signature that the build made for it (`<bundle>.sig`). A release without one of them is refused,
because the installed apps of that platform would never find it.
"""

import datetime
import json
import pathlib
import sys

# Updater bundle of each platform. Windows and Linux update with the installer itself; the
# macOS bundle is a compressed .app and is universal, so it serves both Macs.
PLATFORMS = {
    "windows-x86_64": ".msi",
    "linux-x86_64": ".AppImage",
    "darwin-aarch64": ".app.tar.gz",
    "darwin-x86_64": ".app.tar.gz",
}


def find_bundle(directory: pathlib.Path, suffix: str) -> pathlib.Path:
    matches = [path for path in directory.iterdir() if path.name.endswith(suffix)]
    if len(matches) != 1:
        sys.exit(f"expected one *{suffix} in {directory}, found {len(matches)}")
    return matches[0]


def build_manifest(version: str, repository: str, directory: pathlib.Path) -> dict[str, object]:
    platforms = {}
    for platform, suffix in PLATFORMS.items():
        bundle = find_bundle(directory, suffix)
        signature_file = bundle.with_name(bundle.name + ".sig")
        if not signature_file.is_file():
            sys.exit(f"missing signature {signature_file.name}")
        platforms[platform] = {
            "signature": signature_file.read_text(encoding="utf-8").strip(),
            "url": f"https://github.com/{repository}/releases/download/v{version}/{bundle.name}",
        }
    published = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "version": version,
        "notes": f"https://github.com/{repository}/releases/tag/v{version}",
        "pub_date": published,
        "platforms": platforms,
    }


def main(arguments: list[str]) -> None:
    if len(arguments) != 3:
        sys.exit(__doc__)
    version, repository, directory = arguments[0], arguments[1], pathlib.Path(arguments[2])
    manifest = build_manifest(version, repository, directory)
    (directory / "latest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1:])
