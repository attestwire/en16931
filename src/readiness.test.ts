import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { deliveryReadiness, validate, createValidationSession } from "./index.js";
const xml = readFileSync(new URL("../fixtures/xrechnung-ubl-minimal.xml",import.meta.url),"utf8");
test("an address and a passing check never prove routing, delivery, payment or acceptance",()=>{
  expect(deliveryReadiness(validate(xml))).toMatchObject({
    buyerAddress:"present", registration:"unchecked", delivery:"unknown", recipientAcceptance:"unknown", payment:"unknown"
  });
  expect(deliveryReadiness(validate(""))).toMatchObject({document:"blocked",buyerAddress:"unknown"});
  const session=createValidationSession({mode:"kosit"});
  const info=session.check(xml.replace('unitCode="HUR"', 'unitCode="BAD-UNIT"'));
  expect(info.valid).toBe(true);
  expect(info.readiness.document).toBe("blocked");
  expect(info.verdicts).not.toHaveProperty("explanation");
});
test("only a single CII format 102 delivery date can use the calendar estimate",()=>{
  const cii = readFileSync(new URL("../fixtures/xrechnung-cii-minimal.xml",import.meta.url),"utf8");
  const source = '<udt:DateTimeString format="102">20260807</udt:DateTimeString>';
  for (const date of ["20260229","20260431","20280931"]) {
    const value=source.replace("20260807",date);
    const changed=cii.replace(source,value);
    expect(validate(changed).valid).toBe(false);
    const result=validate(changed,{mode:"kosit"});
    expect(result.verdicts).toMatchObject({strictValid:false,kositAccepted:true});
    expect(result.warnings.some(w=>w.field==="BT-72")).toBe(true);
    expect(validate(cii.replace(source,value+value),{mode:"kosit"}).valid).toBe(false);
  }
});
