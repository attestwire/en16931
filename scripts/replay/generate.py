"""Regenerate benchmark XML locally from a pinned public KoSIT archive."""
import copy
import hashlib
import json
import random
import tarfile
from decimal import Decimal
from pathlib import Path
from lxml import etree as E

REVISION = '44c3905c69ca236aa3b94c04be1b7e9bd066ba03'
ROOT = f'xrechnung-testsuite-{REVISION}/src/test/business-cases/standard'
PANEL = Path('blind')
TEMPLATES = [
    ('XRechnung', 'UBL', ['01.04', '01.11', '02.01', '02.03', '03.05']),
    ('XRechnung', 'CII', ['01.01', '01.09', '01.18', '02.02', '03.04']),
    ('UBL', 'UBL', ['01.06', '01.08', '01.15', '02.05', '03.02']),
    ('CII', 'CII', ['01.03', '01.12', '01.14', '02.04', '03.01']),
]


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def local(node):
    return E.QName(node).localname


def adapt_peppol(base, ubl):
    spec = base.find('{*}CustomizationID' if ubl else '{*}ExchangedDocumentContext/{*}GuidelineSpecifiedDocumentContextParameter/{*}ID')
    spec.text = 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0'
    for note in base.findall('{*}Note' if ubl else '{*}ExchangedDocument/{*}IncludedNote'):
        note.getparent().remove(note)
    for j, ep in enumerate(base.findall('.//{*}EndpointID' if ubl else './/{*}URIUniversalCommunication/{*}URIID')):
        digits = '7048197235' + str(j).zfill(2)
        ep.text = digits + str((-sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(digits))) % 10)
        ep.set('schemeID', '0088')


def generate(group, syntax, name, source, rows, seen):
    rng = random.Random('blind22:dcdc26:' + name)
    ubl = syntax == 'UBL'
    root = E.fromstring(source)
    if group != 'XRechnung':
        adapt_peppol(root, ubl)
    invoice = root.find('{*}ID' if ubl else '{*}ExchangedDocument/{*}ID')
    invoice.text = 'AI22-' + sha((group + name).encode())[:12].upper()

    def save(family, action, doc):
        blob = E.tostring(doc, encoding='UTF-8', xml_declaration=True)
        digest = sha(blob)
        if digest in seen:
            return
        seen.add(digest)
        file = f'{group}/{len(rows):04}.xml'
        (PANEL / file).write_bytes(blob)
        rows.append(dict(file=file, source=name, base_sha256=sha(source), syntax=syntax,
                         family=family, action=action, sha256=digest))

    def edit(family, action, select, change):
        doc = copy.deepcopy(root)
        nodes = [n for n in doc.iter() if isinstance(n.tag, str) and n.getparent() is not None and select(n)]
        if nodes:
            change(rng.choice(nodes))
            save(family, action, doc)

    def named(*names):
        return lambda n: local(n) in names

    def leaf(n):
        return not len(n) and n.text and n.text.strip() and 'urn:' not in n.text and len(n.text) < 200

    def price(n):
        return local(n) == 'PriceAmount' or (local(n) == 'ChargeAmount' and local(n.getparent()) == 'NetPriceProductTradePrice')

    def amount(n):
        return leaf(n) and local(n).endswith('Amount')

    def inside(*names):
        return lambda n: any(local(parent) in names for parent in n.iterancestors())

    def scheme(n):
        return (local(n) == 'ID' and local(n.getparent()) == 'TaxScheme' and
                local(n.getparent().getparent()) in ('TaxCategory', 'ClassifiedTaxCategory')) or (
                local(n) == 'TypeCode' and local(n.getparent()) == 'ApplicableTradeTax')

    def set_text(value):
        return lambda n: setattr(n, 'text', value)

    def offset(value):
        return lambda n: setattr(n, 'text', str(Decimal(n.text) + Decimal(value)))

    def remove(n):
        n.getparent().remove(n)

    qty = named('InvoicedQuantity', 'CreditedQuantity', 'BilledQuantity')
    line = inside('InvoiceLine', 'CreditNoteLine', 'IncludedSupplyChainTradeLineItem')

    seller = inside('AccountingSupplierParty','SellerTradeParty')
    buyer = inside('AccountingCustomerParty','BuyerTradeParty')
    delivery = inside('DeliveryLocation','ShipToTradeParty')
    email = lambda n: local(n)=='ElectronicMail' or (local(n)=='URIID' and local(n.getparent())=='EmailURIUniversalCommunication')
    postcode = named('PostalZone','PostcodeCode')
    party_address = named('PostalAddress','PostalTradeAddress')
    item = lambda n: local(n)=='Name' and local(n.getparent()) in ('Item','SpecifiedTradeProduct')
    endpoint = lambda n: local(n)=='EndpointID' or (local(n)=='URIID' and local(n.getparent())=='URIUniversalCommunication')
    kind = lambda n: local(n)=='InvoiceTypeCode' or (local(n)=='TypeCode' and local(n.getparent())=='ExchangedDocument')
    payment_ref = named('PaymentID','PaymentReference')
    def duplicate(n):
        n.addnext(copy.deepcopy(n))
    def second_ref(n):
        other = copy.deepcopy(n)
        other.text = 'AR2026-12-B'
        n.addnext(other)

    save('control','renumber',root)
    edit('control','entity escapes in description',item,set_text('Table > 450 mm & < 850 mm, édition 4'))
    edit('control','buyer reference punctuation',named('BuyerReference'),set_text('AP / 0043.92+9'))
    edit('control','two more fractional price places',price,lambda n:setattr(n,'text',n.text+('' if '.' in n.text else '.')+'00'))
    edit('control','leading quantity zero',qty,lambda n:setattr(n,'text',str(Decimal(n.text)).replace('-','-0') if n.text.startswith('-') else '0'+n.text))
    edit('control','payment reference with spaces',payment_ref,set_text('POOL B 773 045'))
    edit('control','email address plus alias',email,set_text('orders+accounts@example.org'))
    edit('control','unicode location',named('CityName'),set_text('Lübeck Süd'))
    edit('transfer','drop data element',leaf,remove)
    edit('transfer','duplicate data element',leaf,duplicate)
    edit('transfer','missing attribute',lambda n:leaf(n) and n.attrib,lambda n:n.attrib.pop(rng.choice(list(n.attrib))))
    edit('transfer','line amount changed',lambda n:line(n) and amount(n),offset('1.17'))
    edit('transfer','seller email missing',lambda n:seller(n) and email(n),remove)
    edit('transfer','buyer postcode missing',lambda n:buyer(n) and postcode(n),remove)
    edit('transfer','delivery city missing',lambda n:delivery(n) and local(n)=='CityName',remove)
    edit('transfer','another payment reference',payment_ref,second_ref)
    edit('transfer','line amount mixed currency case',lambda n:line(n) and amount(n) and 'currencyID' in n.attrib,lambda n:n.set('currencyID',n.get('currencyID').title()))
    edit('transfer','quantity unknown unit',qty,lambda n:n.set('unitCode','QQQ0'))
    edit('transfer','self billed invoice code',kind,set_text('389'))
    edit('transfer','non VAT scheme',scheme,set_text('IVA'))
    edit('transfer','omit invoice line',named('InvoiceLine','IncludedSupplyChainTradeLineItem'),remove)
    edit('novel','progress invoice type',kind,set_text('326'))
    edit('novel','fractional cent due',named('PayableAmount','DuePayableAmount'),offset('0.004'))
    edit('novel','negative quantity',qty,set_text('-0.25'))
    edit('novel','missing seller address block',lambda n:seller(n) and party_address(n),remove)
    edit('novel','buyer email missing',lambda n:buyer(n) and email(n),remove)
    edit('novel','seller telephone absent',lambda n:seller(n) and local(n) in ('Telephone','TelephoneUniversalCommunication'),remove)
    edit('novel','delivery street absent',lambda n:delivery(n) and local(n) in ('StreetName','LineOne'),remove)
    edit('novel','buyer city absent',lambda n:buyer(n) and local(n)=='CityName',remove)
    edit('novel','missing seller contact block',lambda n:seller(n) and local(n) in ('Contact','DefinedTradeContact'),remove)
    edit('novel','different currency on tax total',lambda n:local(n)=='TaxTotalAmount' or (local(n)=='TaxAmount' and local(n.getparent())=='TaxTotal'),lambda n:n.set('currencyID','CHF'))
    edit('novel','unknown electronic address scheme',endpoint,lambda n:n.set('schemeID','NON-EAS'))
    edit('novel','non numeric GLN',endpoint,lambda n:(n.set('schemeID','0088'),set_text('AT12345678901')(n)))
    edit('novel','missing endpoint scheme',endpoint,lambda n:n.attrib.pop('schemeID',None))
    edit('novel','payment account removed',named('PayeeFinancialAccount','PayeePartyCreditorFinancialAccount'),remove)
    edit('novel','missing VAT breakdown',lambda n:not line(n) and local(n) in ('TaxSubtotal','ApplicableTradeTax'),remove)
    edit('novel','unknown line VAT code',lambda n:line(n) and (local(n)=='CategoryCode' or (local(n)=='ID' and local(n.getparent())=='ClassifiedTaxCategory')),set_text('QQ'))
    edit('novel','gross amount reduced',named('TaxInclusiveAmount','GrandTotalAmount'),offset('-0.80'))
    edit('novel','tax exclusive total duplicated',named('TaxExclusiveAmount','TaxBasisTotalAmount'),duplicate)


def main():
    rows, seen = [], set()
    with tarfile.open('../kosit.tar.gz') as archive:
        for group, syntax, samples in TEMPLATES:
            (PANEL / group).mkdir(exist_ok=True, parents=True)
            for number in samples:
                name = number + 'a-INVOICE_' + ('ubl' if syntax == 'UBL' else 'uncefact') + '.xml'
                source = archive.extractfile(f'{ROOT}/{name}').read()
                generate(group, syntax, name, source, rows, seen)
    manifest = PANEL / 'manifest.json'
    manifest.write_text(json.dumps(rows, indent=1) + '\n')
    print(len(rows), sha(manifest.read_bytes()))


if __name__ == '__main__':
    main()
