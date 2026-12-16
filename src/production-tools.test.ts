import { it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'attestwire-tools-'));
const cli=(...args:string[])=>spawnSync(process.execPath,['dist/bin.js',...args],{encoding:'utf8'});
const fixture='fixtures/xrechnung-ubl-minimal.xml';
afterAll(()=>rmSync(dir,{recursive:true,force:true}));
it('checks readiness with the bundled validator and an explicitly trusted adapter',()=>{
  const ready=JSON.parse(cli('readiness').stdout);
  expect(ready.passed).toBe(8);
  const adapter=join(dir,'adapter.mjs');
  writeFileSync(adapter,'export default async () => true');
  expect(cli('readiness','--adapter',adapter).status).toBe(1);
});
it('writes synthetic tests and refuses to overwrite them',()=>{
  const bad=join(dir,'private.xml'),out=join(dir,'safe.test.mjs');
  writeFileSync(bad,readFileSync(fixture,'utf8').replace('2026-000142','PRIVATEID').replace('2026-08-09','2026-02-29'));
  expect(cli('regression',bad,fixture,out).status).toBe(0);
  const text=readFileSync(out,'utf8');
  expect(text).not.toContain('PRIVATEID');
  expect(text).toContain('ATW-DATE-NOT-A-CALENDAR-DATE');
  expect(cli('regression',bad,fixture,out).status).toBe(2);
});
it('reports rule drift by position and never runs migration snippets',()=>{
  const code=join(dir,'code.js');
  writeFileSync(code,"throw Error('secret'); require('pdf-lib')");
  const result=cli('migrate','pdf-lib',code,fixture,'invalid');
  expect(result.status).toBe(1);
  expect(result.stdout).not.toContain('secret');
  expect(JSON.parse(result.stdout).same).toBe(false);
  expect(JSON.parse(cli('impact','.',fixture).stdout).changed).toEqual([]);
});
