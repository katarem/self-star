#!/usr/bin/env bash
# Prints the next SemVer version according to the Conventional Commits since the last tag, or
# nothing if none of them is worth a release.
set -euo pipefail

last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)
range=${last:+$last..}HEAD
subjects=$(git log --format=%s "$range")
bodies=$(git log --format=%b "$range")

if grep -qE '^[a-z]+(\([^)]*\))?!:' <<<"$subjects" || grep -qE '^BREAKING[ -]CHANGE: ' <<<"$bodies"; then
  bump=major
elif grep -qE '^feat(\([^)]*\))?:' <<<"$subjects"; then
  bump=minor
elif grep -qE '^(fix|perf)(\([^)]*\))?:' <<<"$subjects"; then
  bump=patch
else
  exit 0
fi

if [[ -z $last ]]; then
  echo 0.1.0
  exit 0
fi
IFS=. read -r major minor patch <<<"${last#v}"
# Before 1.0.0 a breaking change only raises the minor version.
if [[ $bump == major && $major == 0 ]]; then
  bump=minor
fi
case $bump in
  major) echo "$((major + 1)).0.0" ;;
  minor) echo "$major.$((minor + 1)).0" ;;
  patch) echo "$major.$minor.$((patch + 1))" ;;
esac
