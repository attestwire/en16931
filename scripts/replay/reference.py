from pathlib import Path as P
from lxml import etree as E
from oracle import assess
import collections, json, sys, hashlib,re
path=P(sys.argv[1])
stats=collections.Counter()
errors=collections.defaultdict(list)
for f in path.glob('*.log'):
 if f.name=='kosit.log':continue
 for name in re.findall(r'While processing ([0-9]+\.xml):',f.read_text()):errors[name].append(f.name)
cases=json.loads((path/'manifest.json').read_text())
assert len(set(x['sha256'] for x in cases))==len(cases)
for case in cases:
 p=path/case['file']
 assert case['sha256']==hashlib.sha256(p.read_bytes()).hexdigest()
 try:stage,codes=assess(p)
 except (OSError,E.XMLSyntaxError) as exc:
  if not errors.get(p.name):raise
  stage,codes='excluded',[]
 if errors.get(p.name) and stage!='xsd':stage,codes='excluded',[]
 case.update(stage=stage,codes=codes)
 stats[p.parent.name,stage]+=1
x=(path/'kosit.log').read_text()
m=re.search('Acceptable: +([0-9]+) +Rejected: +([0-9]+)(?: +Processing errors: +([0-9]+))?',x)
assert int(m[1])==stats['XRechnung','pass']
assert int(m[3] or 0)==stats['XRechnung','excluded']
assert int(m[2])==sum(stats['XRechnung',s] for s in ['xsd','rules','excluded'])
assert all(x['stage']=='pass' for x in cases if x['action']=='renumber')
(path/'labels.json').write_text(json.dumps(cases,indent=1)+'\n')
print(path,stats)
