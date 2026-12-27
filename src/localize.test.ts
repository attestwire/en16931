import {describe,it,expect} from 'vitest';
import {localizeFinding, FINDING_LANGUAGES, validateInput} from './index.js';
import {clean} from './testkit.js';

describe("offline finding guidance",()=>{
  it.each(FINDING_LANGUAGES.slice(1))("explains the calendar limit and preserves the technical diagnosis in %s", lang=>{
    const issue=validateInput({...clean,issueDate:"2026-02-29"}).errors.find(e=>e.rule==="ATW-DATE-NOT-A-CALENDAR-DATE")!;
    const result=localizeFinding(Object.freeze(issue),lang.toUpperCase()+"-CH");
    expect(result.language).toBe(lang);
    expect(result.translated).toBe(true);
    expect(result.shortMessage).toContain("02/2026: 28");
    expect(result.original?.message).toBe(issue.message);
    expect(result.inputPath).toBe("issueDate");
    expect(result.rule).toBe(issue.rule);
    expect(result.fix).not.toBe(issue.fix);
    expect(issue.shortMessage).toContain("February");
  });
  it("gives the buyer reference step without needing an invoice",()=>{
    const f=localizeFinding({rule:"BR-DE-15",fix:"Ask your client."},"de-DE");
    expect(f.fix).toContain("Die Käuferreferenz fehlt.");
    expect(f.fix).toContain("Fragen Sie den Käufer");
    expect(f).not.toHaveProperty("message");
  });
  it("keeps the original text when a rule or language is unavailable",()=>{
    for(const [rule,lang] of [["BR-02","en"],["BR-02","zz"],["BR-02","de!"],["__proto__","de"],["constructor","de"],["unknown","fr"]]){
      const input={rule:rule!,fix:"Do this.",message:"An issue."};
      expect(localizeFinding(input,lang)).toEqual({...input,language:"en",translated:false});
    }
  });
  it("keeps payment review and location details intact",()=>{
    const input={rule:"BR-CO-16",fix:"Verify.",message:"Check.",correction:{actual:"0.10",expected:"1.20",reviewRequired:true},location:{line:5,column:8}};
    expect(localizeFinding(input,"fr")).toMatchObject({translated:true,language:"fr",correction:input.correction,location:input.location,rule:input.rule});
  });
});

it("specifies letters rather than digits for German currency and country checks",()=>{
  expect(localizeFinding({rule:"BR-05",fix:"Check."},"de").fix).toContain("drei Buchstaben");
  expect(localizeFinding({rule:"BR-09",fix:"Check."},"de").fix).toContain("zwei Buchstaben");
});

it.each(FINDING_LANGUAGES.slice(1))("distinguishes the specification from the process profile in %s",lang=>{
  const {fix}=localizeFinding({rule:"BR-01",fix:"Check."},lang);
  expect(fix).toContain("BT-24");
  expect(fix).toContain("CustomizationID");
  expect(fix).not.toContain("ProfileID");
});

it.each(FINDING_LANGUAGES.slice(1))("keeps payment, code list and date conventions specific in %s",lang=>{
  const display=(rule:string,fix="Check.")=>localizeFinding({rule,fix},lang).fix;
  expect(display("BR-DE-19")).toContain("IBAN");
  expect(display("BR-DE-19")).toContain("SEPA");
  expect(display("BR-CL-04")).toContain("ISO 4217");
  expect(display("BR-CL-14")).toContain("ISO 3166-1 alpha-2");
  expect(display("BR-03","Use YYYYMMDD.")).not.toContain("YYYY-MM-DD");
  expect(display("BR-03","Use YYYY-MM-DD.")).toContain("YYYY-MM-DD");
});

import {validate} from './index.js';
import {readFileSync} from 'node:fs';
it.each(FINDING_LANGUAGES)('validates files and invoice data with a single locale option in %s',lang=>{
 const xml=readFileSync(new URL('../fixtures/xrechnung-ubl-minimal.xml',import.meta.url),'utf8').replace(/<cbc:BuyerReference>.*?<\/cbc:BuyerReference>/,'');
 const input={...clean,issueDate:'2026-02-29'};
 for(const [english,requested] of [[validate(xml),validate(xml,{locale:lang})],[validateInput(input),validateInput(input,{locale:lang})]] as const){
   expect(requested.valid).toBe(english.valid);
   expect(requested.errors.map(f=>f.rule)).toEqual(english.errors.map(f=>f.rule));
   if(lang==='en') expect(requested).toEqual(english);
   else expect(requested.errors.some(f=>f.language===lang && f.original?.message)).toBe(true);
 }
});

it("keeps English evidence when switching languages repeatedly",()=>{
 const initial=validateInput({...clean,issueDate:'2026-02-29'}).errors.find(f=>f.rule==='ATW-DATE-NOT-A-CALENDAR-DATE')!;
 const french=localizeFinding(initial,'fr');
 const german=localizeFinding(french,'de');
 expect(german).toEqual(localizeFinding(initial,'de'));
 expect(localizeFinding(german,'en')).toEqual({...initial,translated:false,language:'en'});
 expect(localizeFinding(german,'zz')).toEqual(localizeFinding(initial,'en'));
});

import {TRANSLATED_RULES} from './translations.js';
it('covers all catalog rules with two display strings, keeping rich English data on a repeated switch',()=>{
 expect(TRANSLATED_RULES.filter(rule=>!rule.startsWith('AW-'))).toHaveLength(454);
 expect(TRANSLATED_RULES).toHaveLength(466);
 for (const rule of TRANSLATED_RULES) {
   const original={rule, message:"Original message", fix:"Original step"};
   for(const lang of FINDING_LANGUAGES.slice(1)) {
     const f=localizeFinding(original,lang);
     expect(f.language).toEqual(lang);
     expect(f.message.trim().length).toBeGreaterThan(3);
     expect(f.fix.trim().length).toBeGreaterThan(5);
     expect(localizeFinding(f,'en').message).toBe(original.message);
   }
 }
});

it("preserves the exact reason why a file did not open",()=>{
 for (const source of ['%PDF-1.7', '<html></html>', '']) {
   const baseline = validate(source).errors[0]!;
   for (const locale of FINDING_LANGUAGES.slice(1)) {
     const issue = validate(source,{locale}).errors[0]!;
     expect(issue.language).toBe(locale);
     expect(issue.original?.fix).toBe(baseline.fix);
     expect(issue.original?.message).toBe(baseline.message);
   }
 }
});
