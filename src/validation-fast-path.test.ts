import { validateInput, type InvoiceInput } from "./index.js";
import { expect, test } from "vitest";
import { records } from "./schema-data.js";
import { parseXml } from "./xml-parse.js";
import { round2, roundTo } from "./totals.js";

test("schema shapes have unique local names within each parent", () => {
  for (const row of records) {
    if (!/^(sequence|choice) /.test(row)) continue;
    const names = row.split(" ").slice(1).map(field => /^\d+:(\w+)[!?+*]\d+$/.exec(field)![1]);
    expect(new Set(names).size, row).toEqual(names.length);
  }
});

test("repeated names resolve only in the current namespace scope", () => {
  const xml = '<r xmlns:p="a"><p:x/><s xmlns:p="b"><p:x>v</p:x></s><p:x>z</p:x></r>';
  const [first, nested, last] = parseXml(xml).children;
  expect(first!.namespace).toBe("a");
  expect(nested!.children[0]!.namespace).toBe("b");
  expect(last!.namespace).toBe("a");
  expect(() => parseXml('<r><s xmlns:p="a"><p:x/></s><p:x></p:x></r>')).toThrow(/never declared/);
  expect(() => parseXml('<r><x/><x a="1" a="2"/></r>')).toThrow(/twice/);
  expect(() => parseXml('<r><x/><x></x></r>', { maxElements: 2 })).toThrow(/more than 2 elements/);
});

test("line endings, path indexes, leaf whitespace and split text survive repeated nodes", () => {
  for (const br of ["\n", "\r\n", "\r"]) {
    const xml = '<r>' + (br + '  <a> </a><b/>').repeat(10) + '<a> A<!--x--><![CDATA[B]]>&amp;</a></r>';
    const root = parseXml(xml);
    expect(root.children[18]).toMatchObject({ line: 11, column: 3, path: "/r/a[10]", text: " " });
    expect(root.children[20]).toMatchObject({ path: "/r/a[11]", text: " AB&" });
    expect(Reflect.ownKeys(root).every(key => typeof key === "string")).toBe(true);
  }
  expect(() => parseXml('<r>  <a/> \t<![CDATA[x]]></r>')).toThrow(/both child elements/);
});

test("scaled integers use decimal rounding for large monetary inputs and legacy rounding elsewhere", () => {
  for (const digits of [0, 2, 4, 6]) {
    const factor = 10 ** digits;
    for (const n of [0, 1, 123, 1e14 - 1, 1e15 - 1, 1e15, 1e15 + 4, 1e16]) {
      for (const offset of [-0.5, 0, 0.5]) for (const sign of [1, -1]) {
        const value = sign * (n + offset) / factor;
        // 15-significant-digit normalization destroys supported cents here.
        // Use the third digit of the original decimal as the rounding oracle.
        const [whole, fraction = ""] = String(Math.abs(value)).split(".");
        const money = Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2)) +
          (Number(fraction[2]) >= 5 ? 1 : 0);
        const expected = digits === 2 && Math.abs(value) >= 1e12 && Math.abs(value) < 2 ** 46
          ? Math.sign(value) * money / 100 : value === 0 ? 0 :
          Math.sign(value) * Math.round(Number((Math.abs(value) * factor).toPrecision(15))) / factor;
        expect(roundTo(value, digits)).toBe(expected);
        if (digits === 2) expect(round2(value)).toBe(expected);
      }
    }
  }
});

test("model findings keep distinct source paths while visiting aliased lists only once", () => {
  const shared = [{ amount: "bad" }];
  const inv = { lines: [
    { allowances: shared }, { charges: shared }, { charges: [{ amount: "wrong" }] }, { quantity: "abc" },
  ] } as unknown as InvoiceInput;
  const fields = validateInput(inv).errors.filter(f => f.rule === "ATW-INPUT-TYPE")
    .map(f => [f.field, f.message.split(" ")[0]]);
  expect(fields).toEqual([
    ["BG-27", "lines[0].allowances[0].amount"],
    ["BG-28", "lines[2].charges[0].amount"],
    ["BG-25", "lines[3].quantity"],
  ]);
});

test("each sibling gets fresh counts, text and path, public lists stay independent", () => {
  const block = "<g><t>a<![CDATA[b]]>c</t>" + "<t/>".repeat(9) + "</g>";
  const root = parseXml("<r>" + block + block + "<g>x</g></r>");
  expect(root.children[1]!.children[0]).toMatchObject({ path: "/r/g[2]/t", text: "abc" });
  expect(root.children[1]!.children[9]!.path).toBe("/r/g[2]/t[10]");
  expect(root.children[2]!.text).toBe("x");
  const [a,b] = root.children[0]!.children;
  expect(a!.attributes).not.toBe(b!.attributes);
  expect(a!.children).not.toBe(b!.children);
});
