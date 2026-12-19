import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { compareInvoices, createInvoiceTracker } from "./index.js";

const good=readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml",import.meta.url),"utf8");
const missing=good.replace(/<cbc:BuyerReference>.*?<\/cbc:BuyerReference>/,"");
const first=good.replace('unitCode="HUR"','unitCode="ZZZ"');
const both=first.replace('unitCode="C62"','unitCode="ZZZ"');

test("matches strict blocking errors by occurrence without claiming acceptance",()=>{
  expect(compareInvoices(both,first)).toMatchObject({resolved:["BR-CL-23"],remaining:["BR-CL-23"],
    newIssues:[],currentValid:false,recipientAcceptance:"unknown"});
  expect(compareInvoices(first,both).newIssues).toEqual(["BR-CL-23"]);
  expect(compareInvoices(missing,good)).toMatchObject({resolved:["BR-DE-15"],previousValid:false,
    currentValid:true,recipientAcceptance:"unknown"});
  const cii=readFileSync(new URL("../fixtures/xrechnung-cii-minimal.xml",import.meta.url));
  expect(compareInvoices(cii,cii)).toMatchObject({comparable:true,previousValid:true,currentValid:true});
});

test("never counts differences on unrelated, ambiguous or unreadable documents",()=>{
  for (const [other,reason] of [
    ["<broken>","unreadable"],[good.replace("2026-000142","different"),"different_invoice"],
    [good.replace("DE987654321","DE999999999"),"different_invoice"],
    [good.replaceAll("Musterlieferant","Other seller"),"different_invoice"],
    [good.replaceAll("Bundesamt","Other buyer"),"different_invoice"],
    [good.replace("2026-000142",""),"identity_missing"],
    [good.replace("</cbc:ID>","</cbc:ID><cbc:ID>duplicate</cbc:ID>"),"identity_missing"],
    [good.replace("urn:xeinkauf.de:kosit:xrechnung_3.0","urn:fdc:peppol.eu:2017:poacc:billing:3.0"),"profile_changed"],
  ] as const) expect(compareInvoices(missing,other)).toMatchObject({
    reason,comparable:false,resolved:[],remaining:[],newIssues:[],
  });
});

test("retains only local tracker history, deduplicates and reopens regressions",()=>{
  const fetch=vi.spyOn(globalThis,"fetch").mockRejectedValue(new Error("unexpected network"));
  try {
    const t=createInvoiceTracker();
    expect(t.track(missing).comparison).toBeNull();
    expect(t.status(good)).toBeNull();
    t.track(missing);
    t.track("<broken>");
    expect(t.track(good).comparison?.resolved).toEqual(["BR-DE-15"]);
    expect(t.status(good)).toEqual({slot:1,cleared:["BR-DE-15"],open:[]});
    expect(t.report()).toMatchObject({invoices:1,corrected:1,open:0,currentlyValid:1,
      rules:[{rule:"BR-DE-15",affected:1,open:0,cleared:1}]});
    t.track(missing);
    t.track(both.replace("DE987654321","DE123456780"));
    expect(t.report()).toMatchObject({invoices:2,corrected:0,open:2});
    expect(t.status(missing)?.open).toEqual(["BR-DE-15"]);
    expect(createInvoiceTracker().status(missing)).toBeNull();
    expect(JSON.stringify([t.report(),t.status(missing),compareInvoices(missing,good)])).not.toMatch(/2026-000142|DE987654321|Musterlieferant|Bundesamt/);
    t.clear();
    expect(t.status(missing)).toBeNull();
    expect(t.report().invoices).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); }
});

test("stops at capacity and still accepts corrections to tracked invoices",()=>{
  const t=createInvoiceTracker();
  t.track(missing);
  for(let n=0;n<249;n++) t.track(good.replace("2026-000142",String(n)));
  expect(t.track(good.replace("2026-000142","extra")).reason).toBe("capacity");
  expect(t.track(good).comparison?.currentValid).toBe(true);
  expect(t.report().invoices).toBe(250);
});
