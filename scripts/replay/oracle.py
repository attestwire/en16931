from pathlib import Path as P
from lxml import etree as E
xsdroot=P('../official/resources')
schemas={k:E.XMLSchema(E.parse(str(xsdroot/p))) for k,p in [('Invoice','ubl/2.1/xsd/maindoc/UBL-Invoice-2.1.xsd'),('CreditNote','ubl/2.1/xsd/maindoc/UBL-CreditNote-2.1.xsd'),('CrossIndustryInvoice','cii/16b/xsd/CrossIndustryInvoice_100pD16B.xsd')]}
def assess(path):
 profile=path.parent.name
 rootdir=path.parent.parent
 if profile=='XRechnung':
  out=rootdir/'official'/(path.stem+'-report.xml')
  b=out.read_bytes()
  tree=E.fromstring(b)
  verdict=tree.find('{*}assessment')[0].tag.rsplit('}',1)[-1]
  codes=sorted(set(e.get('code','?') for e in tree.findall('.//{*}message') if e.get('level')=='error'))
  xsd=any(e.get('id')=='val-xsd' and e.get('valid')=='false' for e in tree.findall('.//{*}validationStepResult'))
  if b'Error is ' in b or verdict not in ('accept','reject') or tree.find('{*}scenarioMatched') is None:return ('excluded',[])
  if verdict=='reject' and not codes:return ('excluded',[])
  return ('pass' if verdict=='accept' else 'xsd' if xsd else 'rules',codes)
 else:
  t=E.parse(str(path))
  if not schemas[E.QName(t.getroot()).localname].validate(t):return ('xsd',['XSD'])
  codes=set()
  for name in ['PEPPOL','CEN']:
   x=E.parse(str(rootdir/(profile+'_'+name)/path.name))
   if not x.findall('.//{*}fired-rule'):return ('excluded',[])
   codes.update(e.get('id','?') for e in x.findall('.//{*}failed-assert') if e.get('flag') in ['fatal','error'])
  return ('rules' if codes else 'pass',sorted(codes))
if __name__=='__main__':
 for kind in ['XRechnung','CII','UBL']:
  passed=[]
  for p in sorted(P('bases',kind).glob('*.xml')):
   r,c=assess(p)
   if r=='pass':passed.append(p.stem)
   elif kind=='UBL':print(p.stem,r,c[:4])
  print(kind,len(passed),','.join(passed)[:180])
