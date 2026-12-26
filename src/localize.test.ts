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
  expect(display("BR-DE-19")).toMatch(/IBAN.*SEPA/);
  expect(display("BR-CL-04")).toContain("ISO 4217");
  expect(display("BR-CL-14")).toContain("ISO 3166-1 alpha-2");
  expect(display("BR-03","Use YYYYMMDD.")).not.toContain("YYYY-MM-DD");
  expect(display("BR-03","Use YYYY-MM-DD.")).toContain("YYYY-MM-DD");
});
