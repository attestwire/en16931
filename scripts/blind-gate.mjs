// Release-only check. Evidence contains hashes and classifications, never XML.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const scripts = fileURLToPath(new URL('.',import.meta.url));
const dir = join(scripts,'blind');
const read = path => JSON.parse(readFileSync(path));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const methods = ['old-strict','old-kosit','candidate-strict','candidate-kosit',
  'summand','kontor','fincx','conformo-both'];
const names = ['@sweberdev/summand','@kontor-mcp/core','@fin.cx/einvoice','@conformo/validate'];
const engine = '@attestwire/en16931';
const version = read(join(scripts,'../package.json')).version;
const dist = join(scripts,'../dist');
const files = readdirSync(dist,{recursive:true}).filter(x => x.endsWith('.js')).sort();
const digest = sha(files.map(k => k+' '+sha(readFileSync(join(dist,k)))).join('\n'));

// Each outcome is pass, reject, reject with a matching rule, or exception.
function outcome(r, label) {
  if (r.error) return 'E';
  assert.equal(typeof r.valid,'boolean');
  if (r.valid) return 'P';
  return label.codes.some(code => r.errors.includes(code)) ? 'M' : 'R';
}
async function collect(panel, manifest, labelsHash) {
  const load = name => read(join(panel,name+'.json'));
  for (const [name,sum] of [['manifest',manifest],['labels',labelsHash]]) {
    assert.equal(sha(readFileSync(join(panel,name+'.json'))),sum,'Panel lock changed');
  }
  const scores = methods.map(load);
  const labels = load('labels');
  const entries = load('manifest');
  assert.equal(entries.length,labels.length);
  assert.deepEqual(entries.map(r=>[r.file,r.sha256]),labels.map(r=>[r.file,r.sha256]));
  const maps = scores.map(s => {
    assert.equal(s.results.length,labels.length);
    return new Map(s.results.map(row => [row.file,row]));
  });
  const {validate} = await import('../dist/index.js');
  const cases = labels.map(label => {
    const {file,sha256,stage,syntax} = label;
    assert.match(file,/^(XRechnung|UBL|CII)\/[\w.-]+\.xml$/);
    const bytes = readFileSync(join(panel,file));
    assert.equal(sha(bytes),sha256);
    const results = maps.map(m => outcome(m.get(file),label));
    for (const [i,mode] of ['strict','kosit'].entries()) {
      const v = validate(bytes,{mode});
      const errors = v.errors.map(e=>e.rule);
      assert.deepEqual(errors,maps[i+2].get(file).errors);
      assert.equal(outcome({valid:v.valid,errors},label),results[i+2]);
    }
    return [sha256,file.startsWith('XRechnung/')?'XRechnung':'Peppol',syntax,stage,results.join('')];
  });
  return {version,manifest,labelsHash,methods:scores.map(({pkg,version,digest})=>({pkg,version,digest})),cases};
}

export function verify(data, prior = []) {
  assert.equal(data.version,version);
  assert.match(data.manifest,hex);
  assert.match(data.labelsHash,hex);
  const seen = new Set();
  for (const old of prior) {
    assert.notEqual(data.manifest,old.manifest,'Reused blind panel');
    assert.notEqual(data.labelsHash,old.labelsHash,'Reused labels');
    for (const [hash] of old.cases) seen.add(hash);
  }
  assert(prior.length>0,'Missing previous release history');
  const previous = prior.map(p=>p.version).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1);
  assert.equal(data.methods.length,methods.length);
  assert.equal(data.methods[0].version,previous,'Compare against last release');
  assert.equal(data.methods[0].digest,data.methods[1].digest);
  data.methods.forEach((m,i)=>{
    assert.equal(m.pkg,i<4?engine:names[i-4]);
    assert.match(m.version,/^\d+\.\d+\.\d+/);
    if (i<2) {
      assert.notEqual(m.version,version);
      assert.equal(m.version,data.methods[0].version);
      assert.match(m.digest,hex);
      assert.notEqual(m.digest,digest);
    } else if (i<4) {
      assert.equal(m.version,version);
      assert.equal(m.digest,digest,'Candidate changed after blind evaluation');
    }
  });
  for (const [hash,profile,syntax,stage,results] of data.cases) {
    assert.match(hash,hex);
    assert(!seen.has(hash),'Repeated case or earlier release input');
    seen.add(hash);
    assert(['XRechnung','Peppol'].includes(profile));
    assert(['UBL','CII'].includes(syntax));
    assert(['pass','rules','xsd','excluded'].includes(stage));
    assert.match(results,/^[PMR]{4}[PMRE]{4}$/);
  }
  for (const profile of ['XRechnung','Peppol']) {
    const all = data.cases.filter(c=>c[1]===profile);
    const rows = all.filter(c=>c[3]!=='excluded');
    assert(rows.length>=100 && rows.length>=all.length*0.95,'Insufficient reference decisions');
    for(const syntax of ['UBL','CII']) {
      const part = rows.filter(c=>c[2]===syntax);
      assert(part.some(c=>c[3]==='pass') && part.some(c=>c[3]!=='pass'),'Missing controls or rejections');
    }
    const counts = methods.map((_,i)=>{
      const count = f => rows.filter(c=>f(c[3],c[4][i])).length;
      return {miss:count((s,r)=>s!=='pass' && r==='P'),extra:count((s,r)=>s==='pass' && r!=='P'),
        reason:count((s,r)=>s==='rules' && r==='M'),errors:count((s,r)=>r==='E')};
    });
    for (const i of [0,1]) {
      const prev=counts[i], next=counts[i+2];
      assert(next.miss<=prev.miss && next.extra<=prev.extra && next.reason>=prev.reason,
        profile+' '+methods[i+2]+' regression '+JSON.stringify({prev,next}));
    }
    assert(counts.every(c=>c.errors<rows.length),'Missing comparator');
    console.log(profile,rows.length,'decisions',JSON.stringify(counts.slice(2,4)));
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const path = join(dir,version+'.json');
  const prior = readdirSync(dir).filter(f=>f.endsWith('.json') && join(dir,f)!==path).map(f=>read(join(dir,f)));
  if(process.argv[2]==='--record') {
    const data=await collect(...process.argv.slice(3));
    verify(data,prior);
    writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  } else {
    verify(read(path),prior);
  }
}
