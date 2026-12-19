import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {verify} from './blind-gate.mjs';
const json = file => JSON.parse(readFileSync(new URL(file,import.meta.url)));
const {version} = json('../package.json');
const history = json('./blind/1.19.0.json');
const panel = json('./blind/'+version+'.json');
const checks = [
  ['wrong version', p=>p.version='0.0.0'],
  ['different build', p=>p.methods[2].digest='0'.repeat(64)],
  ['missing comparison', p=>p.methods.pop()],
  ['reused input', p=>p.cases[0][0]=history.cases[0][0]],
  ['duplicate', p=>p.cases.push(p.cases[0])],
  ['missing reference decisions', p=>p.cases.forEach(c=>c[3]='excluded')],
  ['new missed errors', p=>p.cases.forEach(c=>c[4]='RRPPPPPP')],
  ['new false alarms', p=>p.cases.forEach(c=>c[4]='PPRRPPPP')],
  ['lost rule matches', p=>p.cases.forEach(c=>c[4]='MMRRRRRR')],
];
const prior=[{...history,version:panel.methods[0].version}];
test('accepts current frozen results',()=>verify(panel,prior));
for(const [label,mutate] of checks) test('blocks '+label,()=>{
  const data=structuredClone(panel);
  mutate(data);
  assert.throws(()=>verify(data,prior));
});
