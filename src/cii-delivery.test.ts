import { expect, test } from "vitest";
import { generateCii, validate } from "./index.js";
import { clean } from "./testkit.js";

const group = "<ram:ApplicableHeaderTradeDelivery/>";
const marker = "<ram:ApplicableHeaderTradeSettlement>";
const issue = expect.objectContaining({ rule: "ATW-XSD-CII-SEQUENCE", field: "BG-13" });

test.each(["en16931", "facturx-en16931"] as const)(
  "%s CII needs one delivery wrapper even if no details apply", profile => {
    const xml = generateCii({ ...clean, profile });
    const missing = xml.replace(/<ram:ApplicableHeaderTradeDelivery(?:\s*\/>|>[\s\S]*?<\/ram:ApplicableHeaderTradeDelivery>)/, "");
    expect(missing).not.toEqual(xml);
    expect(validate(xml).valid).toBe(true);
    expect(validate(missing).errors).toContainEqual(issue);
    expect(validate(missing.replace(marker, group + marker)).valid).toBe(true);
    expect(validate(missing.replace(marker, group + group + marker)).errors).toContainEqual(issue);
    expect(validate(missing.replace("</ram:ApplicableHeaderTradeSettlement>", "$&" + group)).errors).toContainEqual(issue);
    expect(validate(missing.replace(marker, '<a:ApplicableHeaderTradeDelivery xmlns:a="urn:example"/>' + marker)).errors).toContainEqual(issue);
    const otherProfile = missing.replace("urn:cen.eu:en16931:2017", "urn:example:other");
    expect(validate(otherProfile, { profile }).errors).not.toContainEqual(issue);
  },
);
