"""Local pilot for trusted files. Keep native parsers outside the request worker."""
import argparse
import json
import os
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

from lxml import etree as ET
import pikepdf as pdf

FX = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#'
RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
NS = {'rdf': RDF, 'fx': FX, 'pdfaExtension': 'http://www.aiim.org/pdfa/ns/extension/',
      'pdfaSchema': 'http://www.aiim.org/pdfa/ns/schema#',
      'pdfaProperty': 'http://www.aiim.org/pdfa/ns/property#'}
ATTACHMENT = 'factur-x.xml'


def parse(data):
    tree = ET.fromstring(data, ET.XMLParser(resolve_entities=False, no_network=True))
    if tree.getroottree().docinfo.doctype:
        raise ValueError('Unexpected document type declaration')
    return tree


def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, timeout=90).stdout


def check_pdf(path):
    report = run('java', '-Xmx512m', '-jar', os.environ['VERAPDF_JAR'],
                 '--format', 'xml', '--flavour', '3b', path)
    results = parse(report).findall('.//{*}validationReport')
    if len(results) != 1 or results[0].get('isCompliant') != 'true':
        raise ValueError('veraPDF did not confirm PDF/A-3b')


def check_xml(data, tmp):
    parse(data)  # Reject DTDs before handing the document to an external parser.
    config = Path(os.environ['KOSIT_CONFIG']).resolve()
    invoice = tmp / 'invoice.xml'
    invoice.write_bytes(data)
    run('java', '-Xmx512m', '-jar', os.environ['KOSIT_JAR'], '-s',
        config / 'scenarios.xml', '-r', config, '-o', tmp, invoice)
    root = parse((tmp / 'invoice-report.xml').read_bytes())
    if root.find('.//{http://www.xoev.de/de/validator/varl/1}accept') is None:
        raise ValueError('KoSIT did not accept the document')


def add_metadata(doc):
    raw = doc.Root.Metadata.read_bytes()
    tree = parse(raw)
    rdf = tree.find('{%s}RDF' % RDF)
    if rdf is None or FX.encode() in raw or rdf.find('.//{*}schemas') is not None:
        raise ValueError('Expected a simple PDF/A-3b source with no existing extension schema')
    def element(parent, tag, value=None, **attrs):
        prefix, local = tag.split(':')
        child = ET.SubElement(parent, ET.QName(NS[prefix], local), nsmap=NS,
                              attrib={ET.QName(RDF, k): v for k, v in attrs.items()})
        child.text = value
        return child
    desc = element(rdf, 'rdf:Description', about='')
    bag = element(element(desc, 'pdfaExtension:schemas'), 'rdf:Bag')
    schema = element(bag, 'rdf:li', parseType='Resource')
    element(schema, 'pdfaSchema:schema', 'Factur-X PDFA Extension Schema')
    element(schema, 'pdfaSchema:namespaceURI', FX)
    element(schema, 'pdfaSchema:prefix', 'fx')
    seq = element(element(schema, 'pdfaSchema:property'), 'rdf:Seq')
    for key, value in [('DocumentType', 'INVOICE'), ('DocumentFileName', ATTACHMENT),
                       ('Version', '1.0'), ('ConformanceLevel', 'EN 16931')]:
        element(desc, 'fx:' + key, value)
        prop = element(seq, 'rdf:li', parseType='Resource')
        element(prop, 'pdfaProperty:name', key)
        element(prop, 'pdfaProperty:valueType', 'Text')
        element(prop, 'pdfaProperty:category', 'external')
        element(prop, 'pdfaProperty:description', 'Factur-X ' + key)
    doc.Root.Metadata.write(ET.tostring(tree.getroottree(), encoding='UTF-8'))


def match_layout(path, data):
    root = parse(data)
    if (root.findtext('./{*}ExchangedDocumentContext/{*}GuidelineSpecifiedDocumentContextParameter/{*}ID')
            != 'urn:cen.eu:en16931:2017' or root.findtext('./{*}ExchangedDocument/{*}TypeCode') != '380'):
        raise ValueError('Layout pilot requires EN 16931 CII invoice type 380')
    text = ' '.join(run('pdftotext', '-layout', path, '-').decode().split())
    for tag in ['./{*}ExchangedDocument/{*}ID', './/{*}InvoiceCurrencyCode',
                './/{*}SellerTradeParty/{*}Name', './/{*}BuyerTradeParty/{*}Name']:
        value = ' '.join((root.findtext(tag) or '').split())
        if not value or not re.search(r'(?<!\w)' + re.escape(value) + r'(?!\w)', text):
            raise ValueError('Cannot match visible ' + tag)
    for tag in ['GrandTotalAmount', 'DuePayableAmount']:
        amount = Decimal(root.findtext('.//{*}' + tag))
        formats = {format(amount, '.2f'), format(amount, ',.2f'), format(amount, ',.2f').replace(',', ' ')}
        formats |= {s.translate(str.maketrans('.,', ',.')) for s in formats}
        if not any(re.search(r'(?<![\d.,+-])' + re.escape(s) + r'(?![\d.,])', text) for s in formats):
            raise ValueError('Cannot match visible ' + tag)


def attach(source, data, target):
    check_pdf(source)
    match_layout(source, data)
    with pdf.open(source) as doc:
        if (doc.is_encrypted or doc.attachments or '/AF' in doc.Root or
                '/Perms' in doc.Root or '/AcroForm' in doc.Root or
                any(isinstance(o, pdf.Dictionary) and o.get('/Type') == pdf.Name.Sig for o in doc.objects)):
            raise ValueError('Use an unsigned, unencrypted source without forms or attachments')
        add_metadata(doc)
        stamp = datetime.now(timezone.utc).strftime('D:%Y%m%d%H%M%SZ')
        spec = pdf.AttachedFileSpec(doc, data, filename=ATTACHMENT, mime_type='text/xml',
                                    description='Factur-X EN 16931 invoice', mod_date=stamp,
                                    relationship=pdf.Name.Alternative)
        doc.attachments[ATTACHMENT] = spec
        doc.Root.AF = pdf.Array([spec.obj])
        doc.save(target, preserve_pdfa=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file', type=Path, help='Factur-X PDF or standalone XML')
    parser.add_argument('--layout', type=Path, help='Original unsigned PDF/A-3b for this XML')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if bool(args.layout) != bool(args.output):
        parser.error('Use --layout and --output together')
    with TemporaryDirectory() as folder:
        tmp = Path(folder)
        path = args.file.resolve()
        if args.layout:
            data = path.read_bytes()
            check_xml(data, tmp)
            path = tmp / 'hybrid.pdf'
            attach(args.layout.resolve(), data, path)
        elif path.suffix.lower() == '.xml':
            check_xml(path.read_bytes(), tmp)
            print(json.dumps({'kosit': 'accepted'}))
            return
        check_pdf(path)
        with pdf.open(path) as doc:
            spec = doc.attachments[ATTACHMENT]
            if spec.relationship != pdf.Name.Alternative or not any(
                    obj.objgen == spec.obj.objgen for obj in doc.Root.get('/AF', [])):
                raise ValueError('Missing Alternative association')
            embedded = spec.get_file().read_bytes()
            if args.layout:
                if embedded != data:
                    raise ValueError('Attachment changed')
            else:
                check_xml(embedded, tmp)
        if args.output:
            with args.output.open('xb') as out:
                out.write(path.read_bytes())
        print(json.dumps({'kosit': 'accepted', 'veraPDF': 'PDF/A-3b', 'attachment': ATTACHMENT}))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.SubprocessError, pdf.PdfError, ET.XMLSyntaxError) as exc:
        sys.exit('Verification failed: ' + str(exc))
