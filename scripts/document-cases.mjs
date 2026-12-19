// Synthetic mutations for document-only rules. Used by the engine tests and rule pages.
import { readFileSync } from "node:fs";

const xmlFixture = (name) => readFileSync(new URL(`../fixtures/xrechnung-${name}.xml`, import.meta.url), "utf8");
const ubl = xmlFixture("ubl-minimal");
const extension = ubl.replace(
  "xrechnung_3.0",
  "xrechnung_3.0#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0",
);
const cvd = ubl.replace("xrechnung_3.0", "xrechnung_3.0#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9");
const cii = xmlFixture("cii-minimal");
const vehicle =
  '<cac:CommodityClassification><cbc:ItemClassificationCode listID="CVD">M1</cbc:ItemClassificationCode></cac:CommodityClassification>';
const attribute =
  "<cac:AdditionalItemProperty><cbc:Name>cva</cbc:Name><cbc:Value>clean</cbc:Value></cac:AdditionalItemProperty>";
const prepaid =
  '<cac:PrepaidPayment><cbc:ID>A</cbc:ID><cbc:PaidAmount currencyID="EUR">5.00</cbc:PaidAmount><cbc:InstructionID>Grant</cbc:InstructionID></cac:PrepaidPayment>';
const payment = extension.replace("<cac:TaxTotal>", prepaid + "<cac:TaxTotal>");

const peppolDiscount = xmlFixture("ubl-discount").replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const domestic = ubl.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0");
const documentCases = [
  domestic.replace(/<cbc:ElectronicMail>[^<]*<\/cbc:ElectronicMail>/, ""),
  domestic.replace("<cbc:PostalZone>80331</cbc:PostalZone>", ""),
  domestic.replace("</cac:Delivery>", "<cac:DeliveryLocation><cac:Address><cbc:PostalZone>53111</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:Address></cac:DeliveryLocation>$&"),
  domestic
    .replace("</cac:Delivery>", "<cac:DeliveryLocation><cac:Address><cbc:CityName>Bonn</cbc:CityName><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:Address></cac:DeliveryLocation>$&"),
  peppolDiscount.replace('<cbc:PriceAmount currencyID="EUR">', '<cbc:PriceAmount currencyID="USD">'),
  peppolDiscount.replace(/<cac:TaxTotal>[\s\S]*?<\/cac:TaxTotal>/, "$&$&"),
  peppolDiscount.replace("<cbc:AllowanceChargeReasonCode>95", "<cbc:AllowanceChargeReasonCode>FC"),
  peppolDiscount.replace("<cbc:AllowanceChargeReasonCode>FC", "<cbc:AllowanceChargeReasonCode>95"),
  ubl.replace("urn:xeinkauf.de:kosit:xrechnung_3.0", "urn:fdc:peppol.eu:2017:poacc:billing:3.0")
    .replace("poacc:billing:01:1.0", "poacc:billing:99:1.0"),
  cii.replace(/<ram:ApplicableTradeTax>[\s\S]*?<\/ram:ApplicableTradeTax>/, "$&$&"),
  ubl.replace(
    "<cac:AccountingSupplierParty>",
    "<cac:OrderReference><cbc:ID>1</cbc:ID><cbc:SalesOrderID/></cac:OrderReference><cac:AccountingSupplierParty>",
  ),
  ubl.replace(/<cbc:ProfileID>.*?<\/cbc:ProfileID>/, ""),
  ubl.replace("<cac:TaxTotal>", "<cac:TaxTotal/><cac:TaxTotal>"),
  ubl.replace(
    "<cac:Price>",
    "<cac:Price><cac:AllowanceCharge><cbc:ChargeIndicator>1</cbc:ChargeIndicator></cac:AllowanceCharge>",
  ),
  cii.replace(
    "<ram:NetPriceProductTradePrice>",
    "<ram:GrossPriceProductTradePrice><ram:AppliedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>1</udt:Indicator></ram:ChargeIndicator></ram:AppliedTradeAllowanceCharge></ram:GrossPriceProductTradePrice><ram:NetPriceProductTradePrice>",
  ),
  xmlFixture("cii-discount").replace(/<udt:Indicator>.*?<\/udt:Indicator>/g, "<udt:Indicator>0</udt:Indicator>"),
  cvd.replace("</cac:Item>", vehicle.replace("M1", "L1") + "</cac:Item>"),
  cvd.replace("</cac:Item>", attribute.replace("clean", "diesel") + "</cac:Item>"),
  payment.replace(prepaid, "<cac:PrepaidPayment/>"),
  payment.replace("5.00</cbc:PaidAmount>", "5.001</cbc:PaidAmount>"),
  xmlFixture("ubl-credit-note").replace("<cbc:IssueDate>", "<cbc:DueDate>2026-08-10</cbc:DueDate><cbc:IssueDate>"),
  ubl.replace('<cbc:LineExtensionAmount currencyID="EUR">', "<cbc:LineExtensionAmount>"),
  cii.replace(
    "<ram:InvoiceCurrencyCode>",
    "<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:InvoiceCurrencyCode>",
  ),
  extension.replace(
    "</cac:InvoiceLine>",
    "<cac:SubInvoiceLine><cac:Item/></cac:SubInvoiceLine></cac:InvoiceLine>",
  ),
  extension.replace(
    'schemeID="0204">04011000-1234512345-06</cbc:EndpointID>',
    'schemeID="0204">04011000-1234512345-06</cbc:EndpointID><cac:PartyIdentification><cbc:ID schemeID="SEPA">123</cbc:ID></cac:PartyIdentification>',
  ),
  ubl.replace(
    "<cac:AccountingSupplierParty>",
    "<cac:AdditionalDocumentReference><cbc:ID>D</cbc:ID><cac:Attachment><cac:ExternalReference><cbc:URI>relative</cbc:URI></cac:ExternalReference></cac:Attachment></cac:AdditionalDocumentReference><cac:AccountingSupplierParty>",
  ),
  cii.replace(
    "<ram:NetPriceProductTradePrice>",
    "<ram:GrossPriceProductTradePrice><ram:BasisQuantity>2</ram:BasisQuantity></ram:GrossPriceProductTradePrice><ram:NetPriceProductTradePrice><ram:BasisQuantity>1</ram:BasisQuantity>",
  ),
  cii
    .replace("xrechnung_3.0", "xrechnung_3.0#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0")
    .replace(
      "</ram:ApplicableHeaderTradeAgreement>",
      "<ram:AdditionalReferencedDocument><ram:AttachmentBinaryObject>YQ==</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument></ram:ApplicableHeaderTradeAgreement>",
    ),
  ubl
    .replace(
      "<cac:InvoiceLine>",
      "<cac:InvoiceLine><cac:DocumentReference><cbc:ID>A</cbc:ID></cac:DocumentReference>",
    )
    .replace("</cac:Price>", '<cbc:BaseQuantity unitCode="KGM">1</cbc:BaseQuantity></cac:Price>'),
  ubl.replace(
    "<cac:PaymentMeans>",
    '<cac:PaymentMeans><cbc:PaymentMeansCode name="Cash">10</cbc:PaymentMeansCode><cbc:PaymentID>A</cbc:PaymentID></cac:PaymentMeans><cac:PaymentMeans><cbc:PaymentID>B</cbc:PaymentID>',
  ),
  ubl
    .replace("<cac:PostalAddress>", "<cac:PostalAddress><cac:AddressLine/><cac:AddressLine/>")
    .replace("</cac:Item>", "<cac:ClassifiedTaxCategory/></cac:Item>"),
  ubl.replace(
    "<cac:TaxTotal>",
    "<cac:PaymentTerms><cbc:Note>A</cbc:Note><cbc:Note>B</cbc:Note></cac:PaymentTerms><cac:TaxTotal>",
  ),
  ubl.replace(
    "<cac:AccountingSupplierParty>",
    '<cac:AdditionalDocumentReference><cbc:ID schemeID="AAA">A</cbc:ID></cac:AdditionalDocumentReference>' +
      "<cac:AdditionalDocumentReference><cbc:ID>B</cbc:ID><cbc:DocumentTypeCode>130</cbc:DocumentTypeCode><cbc:DocumentDescription>Receipt</cbc:DocumentDescription><cac:Attachment/></cac:AdditionalDocumentReference>".repeat(
        2,
      ) +
      "<cac:AccountingSupplierParty>",
  ),
  ubl.replace("</cac:InvoiceLine>", "<cac:SubInvoiceLine/></cac:InvoiceLine>"),
  cii.replace("20260809", "2026-08-09").replace("<ram:LineTotalAmount>", '<ram:LineTotalAmount currencyID="EUR">'),
  ubl.replace("<cac:TaxTotal>", "<cac:PayeeParty><cac:PartyName><cbc:Name>Musterlieferant GmbH</cbc:Name></cac:PartyName></cac:PayeeParty><cac:TaxTotal>"),
  extension.replace('schemeID="9930"', 'schemeID="BAD"')
    .replace("<cac:PartyLegalEntity>", '<cac:PartyLegalEntity><cbc:CompanyID schemeID="BAD">1</cbc:CompanyID>')
    .replace("</cac:Item>", '<cac:StandardItemIdentification><cbc:ID schemeID="BAD">X</cbc:ID></cac:StandardItemIdentification></cac:Item>')
    .replace("</cac:Delivery>", '<cac:DeliveryLocation><cbc:ID schemeID="9999">Y</cbc:ID></cac:DeliveryLocation></cac:Delivery>'),
  cvd.replace("</cac:Item>", vehicle.replace('listID="CVD"', 'listID="BAD"') + "</cac:Item>"),
  ubl.replace("<cbc:CompanyID>DE123456789</cbc:CompanyID>", ""),
  ubl.replace(/<cbc:PaymentID>[^<]+<\/cbc:PaymentID>/, "$&$&"),
  ...["true", "false"].map(flag => ubl.replace("<cac:TaxTotal>",
    `<cac:AllowanceCharge><cbc:ChargeIndicator>${flag}</cbc:ChargeIndicator>` +
    "<cbc:AllowanceChargeReason>First</cbc:AllowanceChargeReason><cbc:AllowanceChargeReason>Second</cbc:AllowanceChargeReason>" +
    '<cbc:Amount currencyID="EUR">1</cbc:Amount></cac:AllowanceCharge>$&')),
  ubl.replace("<cac:TaxCategory>", "$&<cbc:TaxExemptionReason>First</cbc:TaxExemptionReason><cbc:TaxExemptionReason>Second</cbc:TaxExemptionReason>"),
  ubl.replace("<cac:AccountingSupplierParty>",
    "<cac:AdditionalDocumentReference><cbc:ID>A</cbc:ID><cbc:DocumentDescription>One</cbc:DocumentDescription>" +
    '<cbc:DocumentDescription>Two</cbc:DocumentDescription><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf">AQ==</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>$&'),
  ubl.replace("<cac:InvoiceLine>", "$&<cbc:Note>One</cbc:Note><cbc:Note>Two</cbc:Note>"),
  ubl.replace(/<cbc:Description>[^<]+<\/cbc:Description>/, "$&$&"),
  cii.replace("</ram:SpecifiedTradeProduct>", "<ram:ApplicableProductCharacteristic>" +
    "<ram:Description>Size</ram:Description><ram:Description>Width</ram:Description>" +
    "<ram:Value>10</ram:Value><ram:Value>20</ram:Value></ram:ApplicableProductCharacteristic><ram:OriginTradeCountry/>$&"),
  cii.replace("<ram:NetPriceProductTradePrice>", "<ram:GrossPriceProductTradePrice><ram:AppliedTradeAllowanceCharge>" +
    "<ram:ActualAmount>1</ram:ActualAmount><ram:ActualAmount>2</ram:ActualAmount></ram:AppliedTradeAllowanceCharge></ram:GrossPriceProductTradePrice>$&"),
  cii.replace("<ram:SpecifiedTradePaymentTerms>", "<ram:SpecifiedTradePaymentTerms><ram:Description>Due today</ram:Description></ram:SpecifiedTradePaymentTerms>$&"),
  cii.replace("<ram:SpecifiedTradeSettlementPaymentMeans>",
    "<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>30</ram:TypeCode><ram:Information>Transfer</ram:Information></ram:SpecifiedTradeSettlementPaymentMeans>$&")
    .replace("<ram:TypeCode>58</ram:TypeCode>", "$&<ram:Information>SEPA</ram:Information>"),
  cii.replace(/<ram:PaymentReference>[^<]+<\/ram:PaymentReference>/, "$&$&"),
  cii.replace("</ram:ApplicableHeaderTradeAgreement>",
    "<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>1</ram:IssuerAssignedID><ram:URIID>https://example.org</ram:URIID>" +
    "<ram:TypeCode>999</ram:TypeCode></ram:AdditionalReferencedDocument>$&"),
  cii.replace("</ram:ApplicableHeaderTradeAgreement>",
    "<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>1</ram:IssuerAssignedID><ram:Name>Receipt</ram:Name>" +
    '<ram:AttachmentBinaryObject mimeCode="application/pdf" filename="receipt.pdf">AQ==</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument>$&'),
  cii.replace("<ram:TypeCode>VAT</ram:TypeCode>", "<ram:TypeCode>TAX</ram:TypeCode>"),
];

export { documentCases, extension, ubl, cii, payment };
