import { expect, it } from "vitest";
import sample from "../../../docs/schema/song.sample.json";
import type { SongPackage } from "./types";

it("matches the sample song", () => {
  // The type annotation is part of the test: a change in the format breaks the type check.
  const { lines }: Pick<SongPackage, "lines"> = sample;
  expect(lines[0]?.words.map((word) => word.text).join("")).toBe(lines[0]?.text);
});
