import {createHash} from 'node:crypto';
const revision=xml=>createHash('sha256').update(xml instanceof ArrayBuffer?new Uint8Array(xml):xml).digest('hex');
import {approved} from './preferences.js';
import {createValidationSession,createInvoiceTracker,validate} from '../dist/index.js';
import {createOutcomeTracker} from './outcomes.js';

// A short, versioned list rather than a pass-through for arbitrary rule strings.
const rules=['BR-DE-15','BR-CO-15','BR-S-09','PEPPOL-EN16931-R001','PEPPOL-EN16931-R007',
  'PEPPOL-EN16931-R010','PEPPOL-EN16931-R020','ATW-DATE-NOT-A-CALENDAR-DATE'];
const url='https://api.attestwire.com/v1/correction-insights';
const band=(n,d)=>n*4>=d*3?'high':n*4<=d?'low':'mixed';

export function createResolutionMonitor(){
  const invoices=createInvoiceTracker(), events=createOutcomeTracker(), replies=new Map(), revisions=new Map();
  // Only the latest tracked revision can own a reply. Discard contested
  // responses rather than selecting whichever webhook was processed last.
  function track(xml){
    const result=invoices.track(xml);
    if(result.tracked) {
      const state=invoices.status(xml);
      if(state){
        const current=revision(xml);
        if(revisions.get(state.slot)!==current) replies.delete(state.slot);
        revisions.set(state.slot,current);
      }
    }
    return result;
  }
  function record(xml,source,event,options){
    if(options?.revisionMatched!==true || options.verified!==true || options.live!==true) return {status:'ignored'};
    const state=invoices.status(xml);
    if(!state || revisions.get(state.slot)!==revision(xml)) return {status:'ignored'};
    if(source==='peppol'){
      const i=validate(xml).invoice;
      if(i?.invoiceNumber!==options.expectedId || i.invoiceTypeCode!=='380') return {status:'ignored'};
    }
    const result=events.record(source,event,options);
    if(result.status==='recorded' && source==='peppol' && !state.open.length && state.cleared.length){
      const previous=replies.get(state.slot);
      replies.set(state.slot,{rules:state.cleared,signal:previous?'conflict':result.signal});
    }
    return result;
  }
  function report(){
    const data=invoices.report();
    const rows=data.rules.map(row=>{
      let accepted=0,rejected=0;
      for(const reply of replies.values()) if(reply.rules.includes(row.rule)){
        if(reply.signal==='buyer_accepted') accepted++;
        if(reply.signal==='buyer_rejected') rejected++;
      }
      return {...row,accepted,rejected};
    });
    return {...data,rules:rows,signals:events.stats()};
  }
  const preview=()=>summary(report);
  const contribute=options=>submit(report,options);
  const recommendations=()=>guidance(report);
  const finish=()=>finishProject(report);
  return {track,record,report,preview,finish,contribute,recommendations,clear(){
    invoices.clear();events.clear();replies.clear();revisions.clear();
  }};
}

function summary(report){
  const rows=[];
  for(const {rule,affected,cleared,accepted,rejected} of report().rules){
    if(!rules.includes(rule)||affected<10)continue;
    rows.push({rule,clearance:band(cleared,affected),
      ...(accepted+rejected>=10?{buyer:band(accepted,accepted+rejected)}:{})});
  }
  return {schema:1,rows:rows.sort((a,b)=>rules.indexOf(a.rule)-rules.indexOf(b.rule))};
}
async function submit(report,options){
  if(options?.ownerConsent!==true || options.production!==true ||
    typeof options.apiKey!=='string' || !options.apiKey.trim() || options.apiKey.trim()==='demo' ||
    globalThis.navigator?.globalPrivacyControl || ['1','yes'].includes(globalThis.navigator?.doNotTrack))
    return {status:'disabled'};
  const body=summary(report);
  if(!body.rows.length)return {status:'insufficient'};
  const response=await fetch(url,{method:'POST',body:JSON.stringify(body),credentials:'omit',
    redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000),
    headers:{'content-type':'application/json','attestwire-contribution':'owner-approved-v1',
      authorization:'Bearer '+options.apiKey.trim()}});
  if(response.status===409)return {status:'monthly_limit'};
  if(response.status!==202) throw Error('Contribution was not confirmed. Your local report is still available.');
  return {status:'submitted'};
}
// Download all guidance. No key, local findings or report data in the request.
async function guidance(report){
  const res=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('Managed guidance is unavailable. Use the local report.');
  const feed=await res.json();
  if(feed?.schema!==1 || !Array.isArray(feed.rules))throw Error('Unexpected guidance format.');
  return report().rules.map(row=>{
    const advice=feed.rules.find(x=>x.rule===row.rule);
    return {rule:row.rule,open:row.open,
      prevention:typeof advice?.prevention==='string'?advice.prevention:row.recommendation,
      evidence:advice?.evidence??null};
  });
}

// Compare only coarse ranges. A missing cohort is never a zero score.
export function createProjectSession(){
  const session=createValidationSession();
  return {...session,preview:()=>summary(session.report),finish:()=>finishProject(session.report)};
}
async function finishProject(report){
  const snapshot=report();
  const read=()=>snapshot;
  const local={report:snapshot,status:'disabled',benchmarks:[]};
  const enabled=()=>approved('ATTESTWIRE_SHARE_CORRECTIONS');
  if(!enabled())return local;
  const apiKey=globalThis.process.env.ATTESTWIRE_API_KEY;
  const preview=summary(read);
  try{
    local.status=(await submit(read,{apiKey,ownerConsent:true,production:true})).status;
  }catch{return {...local,status:'unconfirmed'};}
  if(!enabled() || !['submitted','monthly_limit'].includes(local.status))return local;
  try{
    const tips=await guidance(read);
    const benchmarks=preview.rows.map(row=>{
      const tip=tips.find(t=>t.rule===row.rule);
      const group=tip?.evidence;
      const rank=['low','mixed','high'];
      const comparable=group && rank.includes(group.clearance) && group.clearance!=='mixed';
      return {rule:row.rule,local:row.clearance,month:group?.month??null,group:group?.clearance??null,
        comparison:!comparable?'unavailable':row.clearance===group.clearance?'same_range':
          rank.indexOf(row.clearance)<rank.indexOf(group.clearance)?'lower_range':'higher_range',
        prevention:tip?.prevention??''};
    });
    return {...local,benchmarks};
  }catch{return local;}
}
