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
   def variants():
    for shift in ('-0.11','-0.021','-0.01','0.01','0.019','0.11'):
     yield 'price delta '+shift
    for shift in ('-0.02','-0.01','0.01','0.02'):
     yield 'tax delta '+shift
    for d in ('2000-02-29','2100-02-29','2027-04-30','2027-04-31'):
     yield 'date '+d
    for k in ('tax','net','gross','due','unit','name','quantity'):
     yield 'omit '+k
    for code in ('',' ','0088','EM','0204','ZZZ9'):
     yield 'scheme '+repr(code)
    for k in ('right','wrong','absent','both','credit'):
     yield 'registration '+k
    for k in ('allowance','charge'):
     for m in ('complete','omitted','extra'):
      yield 'adjust '+k+' '+m
    yield 'padded order id'
    yield 'second line Unicode'
    yield 'decomposed text'
    yield 'broken currency'
    yield 'deep discount'
    yield 'duplicate tax total'
    yield 'zero base'
    yield 'fractional base'
    yield 'missing midpoint tax'
   for action in variants():
    x=deepcopy(base)
    def f(a,b):return fq(x,a if u else b)
    def drop(e):e.getparent().remove(e)
    line=x.findall('.//{*}'+('InvoiceLine' if u else 'IncludedSupplyChainTradeLineItem'))[1]
    q=fq(line,'InvoicedQuantity' if u else 'BilledQuantity')
    price=fq(line,'PriceAmount' if u else 'ChargeAmount')
    tb=f('TaxTotal/TaxAmount','TaxTotalAmount')
    seller=f('AccountingSupplierParty','SellerTradeParty')
    buyer=f('AccountingCustomerParty','BuyerTradeParty')
    if action.startswith('price delta '):
     price.text=str((D(price.text)+D(action.split()[-1])/D(q.text)).quantize(D('0.00000001')))
    elif action.startswith('tax delta '):
     tb.text=amount(vat+D(action.split()[-1]))
    elif action.startswith('date '):
     d=action.split()[-1]
     f('IssueDate','IssueDateTime/DateTimeString').text=d if u else d.replace('-','')
    elif action.startswith('omit '):
     k=action.split()[-1]
     if k=='unit':q.attrib.pop('unitCode')
     else:drop({'net':fq(line,'LineExtensionAmount' if u else 'LineTotalAmount'),'gross':f('TaxInclusiveAmount','GrandTotalAmount'),'due':f('PayableAmount','DuePayableAmount'),'quantity':q,'name':fq(line,'Item/Name' if u else 'SpecifiedTradeProduct/Name'),'tax':tb}[k])
    elif action.startswith('scheme '):
     a=fq(buyer,'PartyLegalEntity' if u else 'BuyerTradeParty')
     id=child(ns,'CompanyID' if u else 'ID','12345678',schemeID=action.split("'")[1])
     if u:a.append(id)
     else:
      entity=E.Element('{'+ns+'}SpecifiedLegalOrganization')
      entity.append(id)
      fq(buyer,'Name').addnext(entity)
    elif action.startswith('registration '):
     k=action.split()[-1]
     for idx,party in enumerate([seller,buyer]):
      fq(party,'IdentificationCode' if u else 'CountryID').text='NL'
      if idx==0:fq(party,'CompanyID' if u else 'SpecifiedTaxRegistration/ID').text='NL123456782B01'
      if k=='absent' or (idx==1 and k=='wrong'):continue
      id=child(ns,'CompanyID' if u else 'ID',str(31001230+idx),schemeID='0106' if k!='wrong' else '0002')
      if u:fq(party,'PartyLegalEntity').append(id)
      else:
       entity=E.Element('{'+ns+'}SpecifiedLegalOrganization')
       entity.append(id)
       fq(party,'Name').addnext(entity)
     if k=='both':drop(fq(buyer,'PostalZone' if u else 'PostcodeCode'))
     if k=='right':fq(seller,'CityName').text='Rotterdam'
     if k=='credit':f('PaymentMeansCode','SpecifiedTradeSettlementPaymentMeans/TypeCode').text='10'
    elif action.startswith('adjust '):
     _,kind,edit=action.split()
     ch=kind=='charge'
     if u:
      money=child(ns,('Charge' if ch else 'Allowance')+'TotalAmount','0.00',currencyID='EUR')
      adjustment=E.Element('{'+base.nsmap['cac']+'}AllowanceCharge')
      adjustment.append(child(ns,'ChargeIndicator','true' if ch else 'false'))
      adjustment.append(child(ns,'AllowanceChargeReason','Credit '+token))
      adjustment.append(child(ns,'Amount','0.00',currencyID='EUR'))
      adjustment.append(deepcopy(f('TaxSubtotal/TaxCategory','')))
      f('TaxTotal','').addprevious(adjustment)
      if edit!='omitted':f('TaxInclusiveAmount','').addnext(money)
     else:
      money=child(ns,('Charge' if ch else 'Allowance')+'TotalAmount','0.00')
      adjustment=E.Element('{'+ns+'}SpecifiedTradeAllowanceCharge')
      ind=E.SubElement(adjustment,'{'+ns+'}ChargeIndicator')
      ind.append(child(base.nsmap['udt'],'Indicator','true' if ch else 'false'))
      adjustment.append(child(ns,'ActualAmount','0.00'))
      adjustment.append(child(ns,'Reason','Credit '+token))
      tax=E.SubElement(adjustment,'{'+ns+'}CategoryTradeTax')
      for t,v in [('TypeCode','VAT'),('CategoryCode','S'),('RateApplicablePercent','19')]:tax.append(child(ns,t,v))
      f('','SpecifiedTradePaymentTerms').addprevious(adjustment)
      if edit!='omitted':f('','TaxBasisTotalAmount').addprevious(money)
     if edit=='extra':money.text='0.05'
    elif action=='padded order id':f('BuyerReference','BuyerReference').text=' '+token+' \n'
    elif action=='second line Unicode':fq(line,'Item/Name' if u else 'SpecifiedTradeProduct/Name').text='Büro & Řeč 🛠 '+token
    elif action=='decomposed text':fq(line,'Item/Name' if u else 'SpecifiedTradeProduct/Name').text='Ge\u0301ne\u0301ration '+token
    elif action=='broken currency':f('DocumentCurrencyCode','InvoiceCurrencyCode').text='ZZ0'
    elif action=='deep discount':price.text='-0.001'
    elif action=='duplicate tax total':tb.addnext(deepcopy(tb))
    elif action in ['zero base','fractional base']:
     price.addnext(child(ns,'BaseQuantity' if u else 'BasisQuantity','0' if action=='zero base' else '1.00',unitCode='C62'))
    elif action=='missing midpoint tax':drop(x.findall('.//{*}TaxSubtotal' if u else './/{*}ApplicableHeaderTradeSettlement/{*}ApplicableTradeTax')[1])
    else:raise AssertionError(action)
    save(x,'scenario-'+str(run),action)
assert len({r['sha256'] for r in rows})==len(rows)
(out/'manifest.json').write_text(json.dumps(rows,indent=1)+'\n')
print(len(rows))
