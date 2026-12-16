import { test, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const path=fileURLToPath(new URL("../examples/native/first-check.mjs",import.meta.url));
function run(scenario:string,...args:string[]) {
  const stub=`
    globalThis.fetch=async (url,options)=>{
      console.error('sent:'+((options.headers.authorization==='Bearer demo')?'demo':'personal'));
      if('${scenario}'==='offline')throw Error("this should stay private");
      return Response.json({error:'${scenario}',message:'this should stay private'},
        {status:429,headers:{'Retry-After':'2'}});
    };`
  const r=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),path,...args],{
    encoding:'utf8',env:{...process.env,ATTESTWIRE_API_KEY:'test-only-secret'}});
  const output=r.stdout+r.stderr;
  expect(output).not.toMatch(/this should stay private|test-only-secret|at file:|AttestwireError/);
  expect(output.match(/sent:/g)?.length??0).toBeLessThanOrEqual(1);
  return {output,code:r.status};
}
test('daily demo exhaustion gives a reset, offline option and free key without switching credentials',()=>{
  const {output,code}=run('quota_exceeded');
  expect(code).toBe(1);
  expect(output).toContain('sent:demo');
  expect(output).toContain('00:00 UTC');
  expect(output).toContain('--local');
  expect(output).toContain('#keyform');
});
test('short throttle and personal limits are separate from the daily demo',()=>{
  expect(run('rate_limited').output).toContain('2 seconds');
  const {output}=run('quota_exceeded','--use-key');
  expect(output).toContain('sent:personal');
  expect(output).not.toContain('00:00 UTC');
  expect(output).toContain('#upgrade');
  expect(run('offline').output).toContain('confirm the result');
});
test('local example and conflicting flags send nothing',()=>{
 const local=run('offline','--local');
 expect(local.code).toBe(0);
 expect(local.output).toContain('valid: true');
 expect(local.output).not.toContain('sent:');
 for(const flags of [['--use-key','--local'],['--typo']]){
   const r=run('offline',...flags);
   expect(r.code).toBe(1);
   expect(r.output).not.toContain('sent:');
 }
});
