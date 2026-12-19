import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validate } from "./index.js";

for (const [syntax, group] of [["ubl", "cac:AllowanceCharge"], ["cii", "ram:SpecifiedTradeAllowanceCharge"]]) {
  it("locates the failing " + syntax + " adjustment with the file's own prefixes", () => {
    const xml = readFileSync(new URL(`../fixtures/xrechnung-${syntax}-discount.xml`, import.meta.url), "utf8")
      .replace(/>1770\.00<\/(cbc:BaseAmount|ram:BasisAmount)>/, ">1870.00</$1>")
      .replaceAll(/\b(cac|ram):/g, "ag:").replace(/xmlns:(cac|ram)=/, "xmlns:ag=");
    const pos = xml.lastIndexOf("<ag:" + group!.split(":")[1] + ">", xml.indexOf(">1870.00<"));
    expect(pos).toBeGreaterThan(0);
    const err = validate(xml).errors.find(e => e.rule === "PEPPOL-EN16931-R040");
    expect(err?.location).toMatchObject({ line: xml.slice(0,pos).split("\n").length,
      column: pos - xml.lastIndexOf("\n",pos), exact: true });
    expect(err?.xpath).toBe(err?.location?.path);
    expect(err?.xpath).toContain("/ag:" + group!.split(":")[1]);
    expect(err?.message).toContain("line " + err?.location?.line);
  });
}
