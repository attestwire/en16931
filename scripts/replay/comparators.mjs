import {validate} from '@attestwire/en16931';
import {validateInvoice as summand} from '@sweberdev/summand';
import {validateInvoice as kontor,isErrorLevel} from '@kontor-mcp/core';
import {EInvoice,ValidationLevel} from '@fin.cx/einvoice';
import {validate as conformo} from '@conformo/validate';

const result=rules=>({valid:!rules.length,errors:rules.map(rule=>({rule}))});
export function load(){
  return new Map([
    [0,b=>validate(b,{mode:'strict'})],
    [1,b=>validate(b,{mode:'kosit'})],
    [4,b=>result(summand(b).errors.map(e=>e.id))],
    [5,async b=>result((await kontor(b)).findings.filter(f=>f.source!=='plausibility' && isErrorLevel(f)).map(f=>f.ruleId))],
    [6,async b=>{
      const invoice=await EInvoice.fromXml(b.toString('utf8'));
      const r=await invoice.validate(ValidationLevel.BUSINESS,{featureFlags:['EN16931_BUSINESS_RULES','CODE_LIST_VALIDATION']});
      return result(r.errors.map(e=>e.code));
    }],
    [7,async b=>{
      const r=await conformo(b.toString('utf8'));
      const errors=r.results.filter(e=>e.severity==='error'||e.severity==='fatal');
      return result([...(r.xsd?.errors??[]).map(()=>'XSD'),...errors.map(e=>e.ruleId)]);
    }]
  ]);
}
