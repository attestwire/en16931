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
    ('XRechnung', 'UBL', ['01.02', '01.03', '01.05', '01.09', '01.12']),
    ('XRechnung', 'CII', ['01.04', '01.06', '01.07', '01.08', '01.11']),
    ('UBL', 'UBL', ['01.10', '01.14', '01.18', '01.19', '03.03']),
    ('CII', 'CII', ['01.13', '01.17', '01.20', '01.21', '03.06']),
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
        digits = '7061738210' + str(j).zfill(2)
        ep.text = digits + str((-sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(digits))) % 10)
        ep.set('schemeID', '0088')


def generate(group, syntax, name, source, rows, seen):
    rng = random.Random('bench-21f-55:' + name)
    ubl = syntax == 'UBL'
    root = E.fromstring(source)
    if group != 'XRechnung':
        adapt_peppol(root, ubl)
    invoice = root.find('{*}ID' if ubl else '{*}ExchangedDocument/{*}ID')
    invoice.text = 'Q21-' + sha((group + name).encode())[:12].upper()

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
    postcode = lambda n: named('PostcodeCode', 'PostalZone')(n) and inside('DeliveryLocation', 'ShipToTradeParty')(n)
    rate = named('Percent', 'RateApplicablePercent')
    address = named('CountryID', 'IdentificationCode')
    save('control', 'renumber', root)
    edit('control', 'foreign punctuation', lambda n: local(n) == 'Name' and local(n.getparent()) in ('Item', 'SpecifiedTradeProduct'), set_text('Crème · קפה · кофе (試料)'))
    edit('control', 'arbitrary Latin line ID', lambda n: local(n) == 'LineID' or (local(n) == 'ID' and local(n.getparent()) == 'InvoiceLine'), set_text('L-88-V2'))
    edit('control', 'alternate order number', named('BuyerReference'), set_text('04011000-1234512345-06'))
    edit('control', 'leading decimal zeros', price, lambda n: setattr(n,'text','00'+n.text))
    edit('control', 'quantity with trailing zeros', qty, lambda n: setattr(n,'text',n.text+('' if '.' in n.text else '.')+'000'))
    edit('transfer', 'remove leaf', leaf, remove)
    edit('transfer', 'duplicate leaf', leaf, lambda n: n.addnext(copy.deepcopy(n)))
    edit('transfer', 'blank leaf', leaf, set_text('  '))
    edit('transfer', 'drop attribute', lambda n: leaf(n) and n.attrib, lambda n: n.attrib.pop(rng.choice(list(n.attrib))))
    edit('transfer', 'amount drift', amount, offset('2.61'))
    edit('transfer', 'unknown unit', qty, lambda n: n.set('unitCode','FICTIVE'))
    edit('transfer', 'wrong currency attribute', lambda n: amount(n) and 'currencyID' in n.attrib, lambda n:n.set('currencyID','AUD'))
    edit('transfer', 'incorrect tax scheme in line', lambda n: scheme(n) and line(n), set_text('TAX'))
    edit('transfer', 'incorrect tax scheme in totals', lambda n: scheme(n) and not line(n), set_text('GST'))
    edit('transfer', 'delivery postcode removed', postcode, remove)
    edit('transfer', 'price drift', price, offset('0.58'))
    edit('novel', 'tax scheme casing', scheme, set_text('vAt'))
    edit('novel', 'tax scheme suffix', scheme, set_text('VAT-U'))
    edit('novel', 'delivery postcode blank', postcode, set_text(' \t '))
    edit('novel', 'delivery city removed', lambda n:local(n)=='CityName' and inside('DeliveryLocation','ShipToTradeParty')(n), remove)
    edit('novel', 'unlisted postal country', address, set_text('PQ'))
    edit('novel', 'country lowercase', address, lambda n:setattr(n,'text',n.text.lower()))
    edit('novel', 'VAT rate below zero', rate, set_text('-2.75'))
    edit('novel', 'missing item name', lambda n: local(n)=='Name' and local(n.getparent()) in ('Item','SpecifiedTradeProduct'), remove)
    edit('novel', 'payment code outside list', lambda n:local(n)=='PaymentMeansCode' or (local(n)=='TypeCode' and local(n.getparent())=='SpecifiedTradeSettlementPaymentMeans'), set_text('87777'))
    edit('novel', 'payment reference repeated', named('PaymentID','PaymentReference'), lambda n:n.addnext(copy.deepcopy(n)))
    edit('novel', 'currency lowercase attribute', lambda n:amount(n) and 'currencyID' in n.attrib, lambda n:n.set('currencyID',n.get('currencyID').lower()))
    edit('novel', 'negative unit price', price, set_text('-12.60'))
    edit('novel', 'minute rounding difference', named('PayableAmount','DuePayableAmount'), offset('0.01'))
    edit('novel', 'remove contact email', lambda n:local(n)=='ElectronicMail' or (local(n)=='URIID' and local(n.getparent())=='EmailURIUniversalCommunication'), remove)
    edit('novel', 'remove entire line', named('InvoiceLine','IncludedSupplyChainTradeLineItem'), remove)
    edit('novel', 'signed quantity', qty, lambda n:setattr(n,'text','+'+n.text))
    edit('novel', 'displaced unit attribute', qty, lambda n:n.set('unitID',n.attrib.pop('unitCode')))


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
