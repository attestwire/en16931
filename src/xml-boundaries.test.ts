import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseXml } from "./xml-parse.js";
import { schemaError } from "./schema.js";
import { validate } from "./index.js";

const sample = (name: string) =>
  readFileSync(new URL("../fixtures/xrechnung-" + name + ".xml", import.meta.url), "utf8");

test("XML punctuation, declarations and namespace bindings cannot silently change the invoice", () => {
  for (const input of [
    '<r a="1"b="2"/>', '<r a="1"\u00a0b="2"/>', "<r/>\u2003", "<r>\u2028<b/></r>",
    "<r>]]></r>", "<r>&#X31;</r>", "<r>\ud800</r>", "<r>\udc00</r>", "<??><r/>",
    '<?xml encoding="UTF-8"?><r/>', '<?XML version="1.0"?><r/>', '<r><?xml version="1.0"?></r>',
    '<r xmlns:xml="urn:other"/>', '<r xmlns:xmlns="urn:other"/>', '<xmlns:r/>',
    '<r xmlns:p="http://www.w3.org/XML/1998/namespace"/>', '<r xmlns="http://www.w3.org/2000/xmlns/"/>',
  ]) expect(() => parseXml(input),input).toThrow();
  const root = parseXml('\ufeff<?xml version="1.0" encoding="utf-8" standalone="yes"?><?π ok?><α:r xmlns:α="urn:a">😀&#x31;\u00a0</α:r>');
  expect([root.namespace,root.text]).toEqual(["urn:a","😀1\u00a0"]);
});

test("unknown declared versions cannot pass a byte-level invoice check", () => {
  const source = sample("ubl-minimal");
  for (const version of ["1.0", "1.1", "1.02", "1.4", "1.30", "2.0"]) {
    const bytes = Buffer.from(source.replace('version="1.0"', 'version="' + version + '"'));
    expect(validate(bytes).valid, version).toBe(["1.0", "1.1"].includes(version));
  }
});

test("shmoo XML whitespace against type, side, invoice kind and syntax", () => {
  const spaces = [" ", "\t", "\r", "\n", "&#9;", "&#xD;"];
  const other = ["\u00a0", "\u2009", "\u2028", "\ufeff", "\u3000", "&#160;"];
  for (const name of ["ubl-minimal","ubl-credit-note","cii-minimal","cii-credit-note"]) {
    const xml = sample(name);
    for (const tag of name.startsWith("ubl")
      ? ["cbc:IssueDate","cbc:PriceAmount","cbc:Percent"]
      : ["ram:ChargeAmount","ram:RateApplicablePercent","ram:BilledQuantity"]) {
      const slot = new RegExp("(<"+tag+"[^>]*>)([^<]+)");
      expect(xml).toMatch(slot);
      for (const pad of [...spaces,...other]) for (const before of [true,false]) {
        const changed = xml.replace(slot,(_,open,value)=>open+(before?pad+value:value+pad));
        const bad = other.includes(pad);
        expect(Boolean(schemaError(parseXml(changed),null)),JSON.stringify({name,tag,pad,before})).toBe(bad);
        if (bad) expect(validate(changed).valid).toBe(false);
      }
    }
  }
});

test("seeded fuzz keeps the verdict across equivalent XML representations", () => {
  let state = 0x1a23b;
  function random(n:number) {
    state = (Math.imul(state,1664525)+1013904223) >>> 0;
    return state % n;
  }
  for (const name of ["ubl-minimal","cii-minimal","ubl-credit-note","cii-credit-note"]) {
    const xml = sample(name);
    expect(validate(xml).valid).toBe(true);
    for (let i = 0; i < 48; i++) {
      const prefix = name.startsWith("ubl") ? "cbc" : "ram";
      const replacement = ["α","test","xmlValue","商品","prefix"][random(5)]! + i;
      const variant = xml.replaceAll("xmlns:"+prefix+"=", "xmlns:"+replacement+"=")
        .replaceAll("<"+prefix+":","<"+replacement+":").replaceAll("</"+prefix+":","</"+replacement+":")
        .replace(/>([0-9]+)/g,(_,v:string)=>random(3) ? ">"+v : ">&#"+v.charCodeAt(0)+";"+v.slice(1))
        .replace(/>\s+</g,()=>[">\r\n<",">\t<","><!-- QA --><","><"][random(4)]!);
      expect(validate(variant).valid,name+" iteration "+i).toBe(true);
    }
  }
});
