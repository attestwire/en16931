import { expect, it } from "vitest";
import { FINDING_LANGUAGES, localizeFinding } from "./localize.js";

const english = {
  rule:"BR-CO-10", field:"BT-106", receiverPrecision:true,
  message:"KoSIT may round large amounts differently.", fix:"Keep the exact amounts.",
};

it("preserves the original receiver guidance in English and unknown locales", () => {
  for (const language of ["en","en-US","zz","toString"]) {
    expect(localizeFinding(english, language)).toEqual({...english,language:"en",translated:false});
  }
});

it.each(FINDING_LANGUAGES.filter(language => language !== "en"))(
  "separates receiver precision from a real error in %s", language => {
    const translated = localizeFinding(english, language);
    expect(translated).toMatchObject({rule:english.rule,field:english.field,receiverPrecision:true,language,translated:true});
    expect(translated.message).toContain("KoSIT");
    expect(translated.message).not.toBe(english.message);
    expect(translated.fix).not.toBe(localizeFinding({...english,receiverPrecision:false},language).fix);
    expect(localizeFinding(translated,"en")).toEqual({...english,language:"en",translated:false});
    expect(localizeFinding({rule:"BR-S-08",fix:english.fix,receiverPrecision:true}, language).fix)
      .toBe(translated.message+" "+translated.fix);
  },
);

it("keeps correct CII amounts intact in a localized receiver estimate", async () => {
  const { generateCii, validate } = await import("./index.js");
  const { clean, cleanLine } = await import("./testkit.js");
  const xml = generateCii({...clean, profile:"xrechnung-cii", lines:[
    cleanLine({id:"1",quantity:-1,unitPrice:50000000000000.02}),
    cleanLine({id:"2",quantity:1,unitPrice:99.80}),
  ]});
  const result = validate(xml,{mode:"kosit"});
  expect(result.verdicts?.strictValid).toBe(true);
  const finding = result.errors.find(f => f.rule === "BR-CO-10")!;
  expect(finding.receiverPrecision).toBe(true);
  const de = localizeFinding(finding,"de-DE");
  expect(de.fix).toContain("unverändert");
  expect(de.original?.fix).toBe(finding.fix);
  expect(de.correction).toBeUndefined();
});
