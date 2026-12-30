// Public metadata only. Never install or run repository contents from these URLs.
import { readFileSync } from 'node:fs';
const engine = JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version;
const pkg = '@attestwire/en16931';
const dependency = text => {
  const json = JSON.parse(text);
  return json.dependencies?.[pkg] || json.devDependencies?.[pkg];
};
const sources = [
  ['Invoice Bench','ritoon/invoice-bench','typescript/package.json',dependency],
  ['Conformance matrix','kobima6813/einvoice-conformance-matrix','generators/attestwire/package.json',dependency],
  ['beleglint','strackfeldt/beleglint','packages/perf/package.json',dependency],
  ['einvoice-ts','albertfdp/einvoice-ts','docs/reference/comparison.md',s=>s.match(/@attestwire\/en16931[^\n]*?\|\s*(\d+\.\d+\.\d+)/)?.[1]],
  ['toolmenu','niksa90/toolmenu','bench/results/weekly/stdio-versions.tsv',s=>s.match(/^@attestwire\/mcp\t(\d+\.\d+\.\d+)/m)?.[1]]
];
async function get(url) {
  const res=await fetch(url,{signal:AbortSignal.timeout(20000)});
  if(!res.ok) throw Error('Unavailable');
  return res.text();
}
const mcp=JSON.parse(await get('https://registry.npmjs.org/@attestwire%2fmcp/latest')).version;
console.log('| Public version record | Recorded | Compared with | Status |\n|---|---|---|---|');
for(const [name,repo,path,read] of sources){
  const target=name==='toolmenu'?mcp:engine;
  let v;
  try { v=read(await get('https://raw.githubusercontent.com/'+repo+'/HEAD/'+path)); } catch {}
  const known=typeof v==='string' && /^\d+\.\d+\.\d+$/.test(v);
  if(!known) process.exitCode=1;
  console.log('| ['+name+'](https://github.com/'+repo+'/blob/HEAD/'+path+') | '+(known?v:'Unknown')+' | '+target+' | '+(!known?'Inspect source':v===target?'Same version':'Different version')+' |');
}
console.log('\nA version record shows what a project referenced. It cannot establish when a benchmark last ran. The toolmenu row refers to the MCP bridge.');
