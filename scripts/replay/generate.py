from lxml import etree as E
from decimal import Decimal as D,ROUND_HALF_UP
from pathlib import Path as P
from copy import deepcopy
from hashlib import sha256
import random,json,sys
seed=int(sys.argv[1])
rng=random.Random(seed)
out=P(sys.argv[2]);out.mkdir()
rows=[]
def sha(b):return sha256(b).hexdigest()
def fq(e,key):return e.find('.//{*}'+key.replace('/','/{*}'))
def amount(x):return str(D(x).quantize(D('0.01'),rounding=ROUND_HALF_UP))
def child(ns,tag,text,**attrs):
 e=E.Element('{'+ns+'}'+tag,**attrs);e.text=text;return e
def save(root,family,action):
 b=E.tostring(root.getroottree(),encoding='UTF-8',pretty_print=True,xml_declaration=True)
 name=profile+'/'+str(len(rows)).zfill(4)+'.xml'
 (out/name).parent.mkdir(exist_ok=True)
 (out/name).write_bytes(b)
 rows.append(dict(file=name,source='Dolibarr-derived mixed VAT template, repriced synthetic',syntax=syntax,family=family,base_sha256=sha(raw),action=action,sha256=sha(b)))
for syntax in ('UBL','CII'):
 u=syntax=='UBL'
 raw=P('templates',syntax+'.xml').read_bytes()
 for profile in ('XRechnung',syntax):
  for run in range(4):
   token=str(rng.randrange(100000,999999))
   base=E.fromstring(raw)
   ns=base.nsmap['cbc' if u else 'ram']
   if profile!='XRechnung':
    ep=fq(base,'EndpointID' if u else 'URIUniversalCommunication/URIID')
    ep.set('schemeID','0088'); ep.text='7048197235006'
    fq(base,'CustomizationID' if u else 'GuidelineSpecifiedDocumentContextParameter/ID').text='urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0'
   fq(base,'ID' if u else 'ExchangedDocument/ID').text='INS-'+token
   fq(base,'BuyerReference').text='D-'+token
   for e in base.iter():
    if e.text and 'Demo GmbH' in e.text:e.text=e.text.replace('Demo GmbH','Fiktiv '+token+' GmbH')
   sets=[]
   for i,rate in enumerate([19,7]):
    q=D(rng.randrange(1,24))/4 if not i else D(rng.randint(1,6))
    unit=D(rng.randrange(875,17300))/100
    net=D(amount(q*unit)); vat=D(amount(net*rate/100))
    sets.append((net,vat))
    line=base.findall('.//{*}'+('InvoiceLine' if u else 'IncludedSupplyChainTradeLineItem'))[i]
    fq(line,'InvoicedQuantity' if u else 'BilledQuantity').text=str(q)
    fq(line,'PriceAmount' if u else 'ChargeAmount').text=amount(unit)
    fq(line,'Item/Name' if u else 'SpecifiedTradeProduct/Name').text=(['Wartung','Handbuch'][i]+' Δ'+token)
    fq(line,'LineExtensionAmount' if u else 'LineTotalAmount').text=amount(net)
    tax=base.findall('.//{*}TaxSubtotal' if u else './/{*}ApplicableHeaderTradeSettlement/{*}ApplicableTradeTax')[i]
    fq(tax,'TaxableAmount' if u else 'BasisAmount').text=amount(net)
    fq(tax,'TaxAmount' if u else 'CalculatedAmount').text=amount(vat)
   net,vat=map(sum,zip(*sets))
   gross=net+vat
   prepaid=[0,D('3.72'),gross,D('0.01')][run]
   hdr=fq(base,'LegalMonetaryTotal' if u else 'SpecifiedTradeSettlementHeaderMonetarySummation')
   for field,val in [('LineExtensionAmount' if u else 'LineTotalAmount',net),('TaxExclusiveAmount' if u else 'TaxBasisTotalAmount',net),('TaxInclusiveAmount' if u else 'GrandTotalAmount',gross),('PayableAmount' if u else 'DuePayableAmount',gross-prepaid)]:fq(hdr,field).text=amount(val)
   fq(base,'TaxTotal/TaxAmount' if u else 'TaxTotalAmount').text=amount(vat)
   if prepaid:fq(hdr,'PayableAmount' if u else 'DuePayableAmount').addprevious(child(ns,'PrepaidAmount' if u else 'TotalPrepaidAmount',amount(prepaid),**({'currencyID':'EUR'} if u else {})))
   save(base,'control','renumber')
   actions=['payment memo','charge per ten','escaped name','wrong quantity unit','phone omitted','contact name omitted','reference omitted','scheme omitted','malformed routing','repeat heading','wrong subtotal currency','VAT stale','payment stale','taxable stale','orphan line quantity','VAT group absent','arithmetic tolerance','two issues','reference whitespace','buyer address removed','buyer missing scheme','buyer address duplicated','buyer blank scheme','leap day','impossible day','invoice date removed','foreign order reference','document comments','numeric extension','second line unit absent','mixed VAT group payment mismatch','invoice note','currency omitted']
   for action in actions:
    x=deepcopy(base)
    def f(a,b):return fq(x,a if u else b)
    def drop(e):e.getparent().remove(e)
    if action=='payment memo':
     if u:f('PaymentMeansCode','').addnext(child(ns,'PaymentID','PAY-'+token))
     else:f('','InvoiceCurrencyCode').addprevious(child(ns,'PaymentReference','PAY-'+token))
    if action=='charge per ten':
     p=f('PriceAmount','ChargeAmount');p.text=amount(D(p.text)*10);p.addnext(child(ns,'BaseQuantity' if u else 'BasisQuantity','10',unitCode='HUR'))
    if action=='escaped name':f('Item/Name','SpecifiedTradeProduct/Name').text='München & Køge <12> — 横浜'
    if action=='wrong quantity unit':f('InvoicedQuantity','BilledQuantity').set('unitCode','HALF')
    if action=='phone omitted':drop(f('Telephone','TelephoneUniversalCommunication'))
    if action=='contact name omitted':drop(f('Contact/Name','DefinedTradeContact/PersonName'))
    if action in ('reference omitted','two issues'):drop(f('BuyerReference','BuyerReference'))
    if action=='scheme omitted':del f('EndpointID','URIUniversalCommunication/URIID').attrib['schemeID']
    if action=='malformed routing':f('EndpointID','URIUniversalCommunication/URIID').set('schemeID','999X')
    if action=='repeat heading':
     ref=f('BuyerReference','BuyerReference');ref.addnext(deepcopy(ref))
    if action=='wrong subtotal currency':f('TaxTotal/TaxAmount','TaxTotalAmount').set('currencyID','CHF')
    if action=='VAT stale':f('TaxTotal/TaxAmount','TaxTotalAmount').text=amount(vat+D('0.12'))
    if action in ('payment stale','two issues'):f('PayableAmount','DuePayableAmount').text=amount(gross-prepaid+D('1.31'))
    if action=='taxable stale':f('TaxableAmount','BasisAmount').text=amount(sets[0][0]+D('3.33'))
    if action=='orphan line quantity':drop(f('InvoicedQuantity','BilledQuantity'))
    if action=='VAT group absent':drop(f('TaxSubtotal','ApplicableHeaderTradeSettlement/ApplicableTradeTax'))
    if action=='arithmetic tolerance':
     p=f('PriceAmount','ChargeAmount');quantity=D(f('InvoicedQuantity','BilledQuantity').text)
     p.text=str((D(p.text)+D(['0.001','0.009','0.023','0.061'][run])/quantity).quantize(D('0.000001')))
    if action=='reference whitespace':f('BuyerReference','BuyerReference').text='  D-'+token+'  '
    if action.startswith('buyer '):
     party=f('AccountingCustomerParty','BuyerTradeParty')
     address=fq(party,'EndpointID' if u else 'URIUniversalCommunication/URIID')
     group=address if u else address.getparent()
     if action=='buyer address removed':drop(group)
     if action=='buyer missing scheme':address.attrib.pop('schemeID',None)
     if action=='buyer address duplicated':group.addnext(deepcopy(group))
     if action=='buyer blank scheme':address.set('schemeID',' ')
    if action in ('leap day','impossible day'):
     date='2024-02-29' if action=='leap day' else '2026-02-29'
     f('IssueDate','IssueDateTime/DateTimeString').text=date if u else date.replace('-','')
    if action=='invoice date removed':drop(f('IssueDate','IssueDateTime'))
    if action=='foreign order reference':f('BuyerReference','BuyerReference').text='D-'+token[::-1]+'B'
    if action=='document comments':
     x.addprevious(E.Comment(' Synthetic order '+token+' '))
     x.addprevious(E.Comment(' Exported from accounting '))
    if action=='numeric extension':
     p=f('PriceAmount','ChargeAmount');p.text=p.text+'00'
    if action=='second line unit absent':
     x.findall('.//{*}'+('InvoicedQuantity' if u else 'BilledQuantity'))[1].attrib.pop('unitCode')
    if action=='mixed VAT group payment mismatch':f('PayableAmount','DuePayableAmount').text=amount(gross-prepaid-sets[1][1])
    if action=='invoice note':
     if u:f('InvoiceTypeCode','').addnext(child(ns,'Note','Check PO '+token))
     else:
      note=E.SubElement(f('','ExchangedDocument'),'{'+ns+'}IncludedNote')
      note.append(child(ns,'Content','Check PO '+token))
    if action=='currency omitted':drop(f('DocumentCurrencyCode','InvoiceCurrencyCode'))
    save(x,'scenario-'+str(run),action)
assert len({r['sha256'] for r in rows})==len(rows)
(out/'manifest.json').write_text(json.dumps(rows,indent=1)+'\n')
