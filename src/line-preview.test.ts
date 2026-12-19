import {readFileSync} from "node:fs";
import {expect,it} from "vitest";
import {validate} from "./index.js";
const source=readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml",import.meta.url),"utf8");
const draft=source.replace(">10.0000<",">11.5000<")
  .replace('<cbc:PayableAmount currencyID="EUR">1891.79','<cbc:PrepaidAmount currencyID="EUR">90.00</cbc:PrepaidAmount><cbc:PayableAmount currencyID="EUR">1801.79');
function preview(xml:string){
  const r=validate(xml);
  return [...r.errors,...r.warnings].find(f=>f.rule==="PEPPOL-EN16931-R120")?.correction;
}
it("previews the complete effect of a confirmed line change without losing advances",()=>{
  expect(preview(draft)).toMatchObject({index:0,reviewRequired:true,expected:"1725.00",groupTaxableIfConfirmed:"1725.00",groupVatIfConfirmed:"327.75",
    totalsIfConfirmed:{excludingVat:"1824.80",vat:"334.74",includingVat:"2159.54",due:"2069.54"}});
});
it("withholds previews for competing errors, ambiguous bases and uncertain rounding",()=>{
  for(const xml of [draft.replace(">4.0000<",">7.0000<"),draft.replace(">1801.79<",">1900.00<"),
    draft.replace(">11.5000<",">11.5001<"), draft.replace(">11.5000<",">11.5100<"),
    draft.replace(">150.00<",">150.00001<"),
    draft.replace("</cac:Price>",'<cbc:BaseQuantity unitCode="HUR">2</cbc:BaseQuantity></cac:Price>'),
    draft.replace(">90.00<",">90.01<")]) expect(preview(xml)?.totalsIfConfirmed).toBeUndefined();
});
