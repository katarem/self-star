import { expect, it } from "vitest";
import en from "./en.json";
import es from "./es.json";

function texts(value: object, prefix = ""): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, child]) =>
      typeof child === "string"
        ? [[prefix + key, child]]
        : Object.entries(texts(child, `${prefix}${key}.`)),
    ),
  );
}
const placeholders = (text: string) => (text.match(/{{\w+}}/g) ?? []).sort();

it("has the same keys and placeholders in every language", () => {
  const [spanish, english] = [texts(es), texts(en)];
  expect(Object.keys(spanish).sort()).toEqual(Object.keys(english).sort());
  for (const [key, text] of Object.entries(spanish)) {
    expect(text, key).not.toBe("");
    expect(placeholders(text), key).toEqual(placeholders(english[key] ?? ""));
  }
});
