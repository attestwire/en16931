import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { notXml, validate } from "./validate.js";
const identify = (s: string) => notXml(new TextEncoder().encode(s))?.what;
it("recognizes HTML after complete leading comments and whitespace", () => {
  expect(identify("\uFEFF  <!-- a -->\n<!-- b -->  <HtMl lang='en'>")).toBe("an HTML page");
  expect(identify("<!-- x --> <!DOCTYPE html>")).toBe("an HTML page");
});
it("does not discard XML content or unterminated comments", () => {
  expect(identify("<!-- x --> <Invoice/>")).toBeUndefined();
  expect(identify("<!-- unfinished <html>")).toBeUndefined();
  expect(identify("<!-- x --> <Invoice><!-- y --><html>")).toBeUndefined();
  expect(identify("<!-- document metadata -->\n".repeat(20) + "<Invoice/>")).toBeUndefined();
});

it("keeps file detection within the 512-byte preview", () => {
  const tag = "<html>";
  const prefix = " ".repeat(512 - tag.length);
  expect(identify(prefix + tag)).toBe("an HTML page");
  expect(identify(" " + prefix + tag)).toBeUndefined();
  expect(identify("<!--" + " ".repeat(508) + "-->" + tag)).toBeUndefined();
});

it("gives a recovery step for a saved login page, empty file or archive", () => {
  const fix = (s: string) => validate(new TextEncoder().encode(s)).errors[0]?.fix;
  expect(fix("<!-- login --> <html>")).toContain("invoice XML or Factur-X PDF");
  expect(fix("")).toContain("larger than 0 bytes");
  expect(fix("PK\x03\x04")).toContain("Extract the archive");
});

it.each(["ubl","cii"])("preserves %s verdicts for ordinary export metadata and byte views", syntax => {
  const raw = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-minimal.xml`, import.meta.url), "utf8");
  const xml = "<!-- Exported by accounts -->\n<!-- Approved copy -->\n" + raw.replace(/^<\?xml[^?]*\?>/, "");
  const expected = validate(xml);
  expect(expected.valid).toBe(true);
  const bytes = new TextEncoder().encode(xml);
  expect(validate(bytes.buffer)).toEqual(expected);
  const view = Buffer.concat([Buffer.from("<html>"),bytes,Buffer.from("extra")]).subarray(6,6+bytes.length);
  expect(validate(view)).toEqual(expected);
});
