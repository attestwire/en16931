import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {validate as engine} from '@attestwire/en16931';
import {validate as old} from 'prior';
import {validate as conformo} from '@conformo/validate';
const base=process.argv[2]+'/cases/';
const cases=[];
for(const line of fs.readFileSync(base+'cases.tsv','utf8').trimEnd().split('\n').slice(1)){
 const [suite,file,syntax,hash,verdict]=line.split('\t');
 if(!['invalid','valid'].includes(verdict)||file.startsWith('external/')||!file.startsWith(suite+'/'))continue;
 const bytes=fs.readFileSync(base+file);
 if(!createHash('sha256').update(bytes).digest('hex').startsWith(hash))throw Error('Digest mismatch');
 cases.push({file,xml:bytes.toString('utf8'),valid:verdict==='valid'});
}
const all={node:process.version,platform:process.platform,arch:process.arch,n:cases.length,valid:cases.filter(c=>c.valid).length,results:[]};
for(const [name,check] of [['Attestwire 1.5.0',x=>engine(x).valid],['Attestwire 0.14.1',x=>old(x).valid],['Conformo 0.2.3',async x=>{const r=await conformo(x);return !r.results.some(z=>['fatal','error'].includes(z.severity))&&!r.xsd?.errors?.length}]]){
 let times=[],accepted=[],rejected=[],errors=[];
 for(const c of cases.slice(0,5))await check(c.xml);
 for(const {file,xml,valid} of cases){
  try{const start=performance.now(),ok=await check(xml);times.push(performance.now()-start);
  if(ok!==valid)(ok?accepted:rejected).push(file)}catch{errors.push(file)}
 }
 times.sort((a,b)=>a-b);const pct=p=>Number(times[Math.floor(p*times.length)].toFixed(3));
 all.results.push({name,falseAccept:accepted.length,falseReject:rejected.length,exceptions:errors.length,medianMs:pct(.5),p95Ms:pct(.95),accepted,rejected,errors});
}
console.log(JSON.stringify(all,null,2));
