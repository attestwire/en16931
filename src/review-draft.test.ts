import { readFileSync } from "node:fs";
import { expect,it } from "vitest";
import { reviewDraft } from "./index.js";
const xml=readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml",import.meta.url),"utf8");
it("separates clean format from disputed or unverified records",()=>{
  expect(reviewDraft(xml)).toMatchObject({decision:"review",formatValid:true,evidence:null,recipientAcceptance:"unknown"});
  expect(reviewDraft(xml,{unresolved:true}).decision).toBe("hold");
  const wrong=reviewDraft(xml,{facts:{buyerReference:"private-ref"}});
  expect(wrong).toMatchObject({decision:"hold",formatValid:true,evidence:{buyerReference:"mismatch"}});
  expect(JSON.stringify(wrong)).not.toContain("private-ref");
  expect(reviewDraft("<broken>").decision).toBe("hold");
});
it("keeps warnings visible and groups duplicate VAT findings without sharing amounts by default",()=>{
  const bad=xml.replace(">285.00<",">286.00<");
  const review=reviewDraft(bad);
  expect(review.items.find(i=>i.rules.includes("BR-S-09"))?.rules).toContain("BR-CO-17");
  expect(JSON.stringify(review)).not.toMatch(/286\.00|285\.00|correction|2026-000142/);
  expect(reviewDraft(bad,{includeAmounts:true}).items.find(i=>i.rules.includes("BR-S-09"))?.correction?.expected).toBe("285.00");
  const warning=reviewDraft(xml.replace(">10.0000<",">12.0000<"));
  expect(warning.formatValid).toBe(true);
  expect(warning.items.some(i=>i.severity==="warning" && i.rules.includes("PEPPOL-EN16931-R120"))).toBe(true);
});
