import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { createValidator, createValidationSession, validate } from "./index.js";

const good = readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml", import.meta.url), "utf8");
const missing = good.replace(/<cbc:BuyerReference>.*?<\/cbc:BuyerReference>/, "");
const badDate = good.replace("2026-08-09", "2026-02-29");
const other = (text: string) => text.replace("2026-000142", "another-id");

test("caller keeps the ordinary validation result and sees the change on the next call", () => {
  const check = createValidator({insights: true});
  const {insights, ...result} = check(missing);
  expect(result).toEqual(validate(missing));
  expect(insights).toMatchObject({valid:false, checks:1, comparison:null, tracked:true,
    issues:[{rule:"BR-DE-15", field:"BT-10", severity:"fatal", fix:expect.stringContaining("reference")}]});
  const fixed = check(Buffer.from(good));
  expect(fixed.valid).toBe(true);
  expect(fixed.insights).toMatchObject({valid:true, checks:2, recipientAcceptance:"unknown",
    comparison:{resolved:["BR-DE-15"], remaining:[], newIssues:[]}});
  expect(check.report()).toMatchObject({invoices:1, corrected:1, currentlyValid:1, open:0, checks:2, rechecks:1});
  check.clear();
  expect(check(good).insights.checks).toBe(1);
  expect(()=>createValidator({insights:"true" as unknown as true})).toThrow(/insights/);
});

test("one call compares only the matching history and reports newly introduced errors", () => {
  const s = createValidationSession();
  s.check(missing);
  expect(s.check(other(good)).comparison).toBeNull();
  expect(s.check(badDate)).toMatchObject({
    valid:false, checks:2, errorCount:1, issues:[{rule:"ATW-DATE-NOT-A-CALENDAR-DATE", field:"BT-2", line:6}],
    comparison:{resolved:["BR-DE-15"], newIssues:["ATW-DATE-NOT-A-CALENDAR-DATE"]},
  });
  expect(s.check(good).comparison?.resolved).toEqual(["ATW-DATE-NOT-A-CALENDAR-DATE"]);
  expect(s.check(missing).comparison?.newIssues).toEqual(["BR-DE-15"]);
  expect(s.report()).toMatchObject({invoices:2, checks:5, rechecks:3, corrected:0, open:1, untracked:0});
  expect(createValidationSession().check(good).comparison).toBeNull();
  s.clear();
  expect(s.report()).toMatchObject({invoices:0, checks:0, rechecks:0, rules:[], priority:null});
});

test("recurring rule priority requires distinct invoices, survives reopened errors and ignores mutated results", () => {
  const s = createValidationSession();
  s.check(missing);
  s.check(missing);
  expect(s.report().priority).toBeNull();
  s.check(other(missing));
  expect(s.report().priority).toMatchObject({rule:"BR-DE-15", affected:2, open:2});
  s.check(other(good));
  const report = s.report();
  expect(report.priority).toMatchObject({affected:2, open:1});
  report.rules[0]!.affected = -1;
  expect(s.report().rules[0]?.affected).toBe(2);
  s.check(other(missing));
  expect(s.report().priority?.open).toBe(2);
});

test("a refused comparison preserves history and explains why", () => {
  const s = createValidationSession();
  s.check(missing);
  for (const [input,reason] of [
    ["<broken>", "unreadable"],
    [good.replace("2026-000142",""), "identity_missing"],
    [good.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0"), "profile_changed"],
  ] as const) {
    expect(s.check(input)).toMatchObject({tracked:false, checks:null, comparison:null, reason, trackingNote:expect.any(String)});
  }
  expect(s.check(good).comparison?.resolved).toEqual(["BR-DE-15"]);
  expect(s.report()).toMatchObject({invoices:1, untracked:3, checks:5, rechecks:1});
});

test("session summaries omit invoice values, private prefixes and parser detail even on failure", () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected network"));
  try {
    const s = createValidationSession();
    const doc = other(badDate).replaceAll("cbc:", "privatePrefix:").replace("xmlns:cbc=", "xmlns:privatePrefix=");
    const output = [s.check(doc), s.check(other(good)), s.check("<secret><unclosed>"), s.report()];
    expect(output[0]).toMatchObject({tracked:true, valid:false});
    expect(output[1]).toMatchObject({tracked:true, valid:true});
    expect(JSON.stringify(output)).not.toMatch(/privatePrefix|secret|unclosed|another-id|Musterlieferant|DE987654321|2026-02-29|04011000/);
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); }
});

test("large changes retain accurate totals and cap every displayed list", () => {
  const line = good.match(/<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/)![0];
  const repeated = good.replace(line, line.replace('unitCode="HUR"', 'unitCode="ZZZ"').repeat(60));
  const s = createValidationSession();
  const first = s.check(repeated);
  expect(first.issues).toHaveLength(50);
  expect(first.errorCount).toBeGreaterThan(50);
  expect(first.truncated).toBe(true);
  const second = s.check(good);
  expect(second.comparison?.resolved).toHaveLength(50);
  expect(second.truncated).toBe(true);
  expect(second.valid).toBe(true);
});

test("capacity does not block validation or further checks of existing invoices", () => {
  const s = createValidationSession();
  s.check(missing);
  for(let i=0;i<249;i++) s.check(good.replace("2026-000142",String(i)));
  expect(s.check(other(good))).toMatchObject({valid:true, reason:"capacity", checks:null, tracked:false});
  expect(s.report()).toMatchObject({untracked:1, invoices:250, checks:251});
  expect(s.check(good).comparison?.resolved).toEqual(["BR-DE-15"]);
});

test("separates warning deltas from blocking corrections without matching different invoices", () => {
  const session = createValidationSession();
  const rule = "PEPPOL-EN16931-R120";
  const warning = good.replace(">4.0000<",">5.0000<");
  session.check(good);
  expect(session.check(warning)).toMatchObject({valid:true,comparison:{
    newIssues:[], warnings:{newIssues:[rule],resolved:[],remaining:[]}}});
  expect(session.check(other(good)).comparison).toBeNull();
  expect(session.check(warning).comparison?.warnings?.remaining).toEqual([rule]);
  expect(session.check(good).comparison).toMatchObject({resolved:[],
    warnings:{resolved:[rule],remaining:[],newIssues:[]}});
});
