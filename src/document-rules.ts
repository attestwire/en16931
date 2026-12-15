import { sequenceError } from "./cii-order.js";
import {
  CREDIT_NOTE_TYPE_CODES_CL_SET,
  INVOICE_TYPE_CODES_SET,
  NOTE_SUBJECT_CODES_SET,
} from "./codelists/index.js";
// Constraints on the received XML, before the model loses cardinality and lexical forms.
// KoSIT xrechnung-schematron v2.6.0, common.sch, UBL/CII rules and peppol-into-xr.xsl.
import { CII_NAMESPACES } from "./generate-cii.js";
import { isXr3Document, isPeppol, isXrCvd, isXrExtension, type RuleContext } from "./rule-kit.js";
import type { BusinessTerm, InvoiceInput, TeachingError } from "./types.js";
import { attr, childrenNamed, firstChild, type XmlElement } from "./xml-parse.js";

const CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const { ram, udt, rsm } = CII_NAMESPACES;

// BR-DEX-09 uses the signed sum of third-party payments in addition to BT-113.
export function thirdPartyPayments(inv: InvoiceInput, ctx?: RuleContext): number | undefined {
  if (!ctx?.document || !isXrExtension(inv, ctx) || ctx.document.root.local !== "Invoice") return;
  const payments = childrenNamed(ctx.document.root, CAC, "PrepaidPayment");
  let sum = 0;
  for (const payment of payments) {
    const raw = firstChild(payment, CBC, "PaidAmount")?.text.trim();
    if (!raw || !/^[+-]?(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)$/.test(raw)) return NaN;
    sum += Number(raw);
  }
  return sum;
}

export function documentRules(inv: InvoiceInput, root: XmlElement, ctx: RuleContext): TeachingError[] {
  const errors: TeachingError[] = [];
  function fail(rule: string, field: BusinessTerm, message: string, fix: string) {
    errors.push({ rule, field, severity: "fatal", message, fix, docsUrl: `https://attestwire.com/rules/${rule}` });
  }
  const cii = root.namespace === rsm;
  if (!cii && root.local === "CreditNote" && firstChild(root, CBC, "DueDate")) {
    fail(
      "ATW-XSD-UBL-DUE-DATE",
      "BT-9",
      "A UBL 2.1 credit note cannot carry DueDate at its root.",
      "Move the date to PaymentMeans/PaymentDueDate on the credit note.",
    );
  }
  const xr = isXr3Document(inv, ctx);
  // Check sibling cardinality on the source tree. A mapped model keeps
  // only one value and allows the caller to omit a type on JSON input.
  function singleton(parent: XmlElement, ns: string, name: string, field: BusinessTerm) {
    const duplicate = childrenNamed(parent, ns, name)[1];
    if (duplicate) fail(cii ? "ATW-XSD-CII-SEQUENCE" : "ATW-XSD-UBL-STRUCTURE", field,
      `Repeated ${name} under ${parent.local} at line ${duplicate.line}.`,
      `Keep only one ${name} in this element.`);
  }
  if (cii) {
    const header = firstChild(root, rsm, "ExchangedDocument");
    if (!header || !firstChild(header, ram, "TypeCode")?.text.trim())
      fail("BR-04", "BT-3", "Missing CII document type.", "Set ram:TypeCode in rsm:ExchangedDocument.");
    if (header) {
      singleton(header, ram, "TypeCode", "BT-3");
      singleton(header, ram, "IssueDateTime", "BT-2");
    }
  } else {
    singleton(root, CBC, "BuyerReference", "BT-10");
    singleton(root, CBC, "IssueDate", "BT-2");
    singleton(root, CBC, root.local === "CreditNote" ? "CreditNoteTypeCode" : "InvoiceTypeCode", "BT-3");
  }
  const network = xr || isPeppol(inv);
  const child = (node: XmlElement, name: string) => firstChild(node, cii ? ram : CBC, name);
  const values = (nodes: XmlElement[], name: string) => nodes.flatMap((n) => childrenNamed(n, CBC, name));
  const url = (uri: string) => {
    if (xr && !/^[a-z][a-z0-9+.-]+:/i.test(uri))
      fail(
        "BR-TMP-2",
        "BT-124",
        "The external document location is not an absolute URL.",
        "Include a scheme such as https:// in the document URL.",
      );
  };
  const lineReference = (ref: XmlElement) => {
    if (network && child(ref, cii ? "TypeCode" : "DocumentTypeCode")?.text !== "130")
      fail(
        "PEPPOL-EN16931-R101",
        "BT-128",
        "The line reference is not an invoiced object.",
        "Use type 130 for a line object. Move supporting documents to the header.",
      );
  };
  function visit(node: XmlElement, parent: XmlElement) {
    const { namespace: ns, local, text } = node;
    if (network && cii && ns === ram && local === "ID" && parent.local === "BusinessProcessSpecifiedDocumentContextParameter" && !text.trim())
      fail("PEPPOL-EN16931-R008", "BT-23", "The business process identifier is empty.", "Supply the process identifier.");
    if (network && ((!cii && ns === CBC && local === "BaseQuantity") ||
        (cii && ns === ram && local === "BasisQuantity" && parent.local === "NetPriceProductTradePrice")) &&
        text.trim() && Number(text) <= 0 && !isPeppol(inv))
      fail("PEPPOL-EN16931-R121", "BT-149", "The price base quantity must be positive.", "Use the positive quantity to which the price applies.");
    if (cii && ns === ram) {
      if (local === "ApplicableHeaderTradeAgreement") singleton(node, ram, "BuyerReference", "BT-10");
      if (xr && local === "SpecifiedLineTradeSettlement" && childrenNamed(node, ram, "ApplicableTradeTax").length > 1)
        fail("CII-SR-454", "BT-151", "Multiple tax groups on one XRechnung line.",
          "Keep one ApplicableTradeTax per line. Put the tax breakdowns in the header settlement.");
      if (local === "ApplicableTradeTax" && child(node, "TypeCode")?.text.trim() === "VAT") {
        const cat = child(node, "CategoryCode")?.text.trim();
        if (
          parent.local === "SpecifiedLineTradeSettlement" &&
          cat === "L" &&
          !(Number(child(node, "RateApplicablePercent")?.text) > 0)
        )
          fail(
            "BR-AF-05",
            "BT-152",
            "CII requires a positive IGIC rate on the line.",
            "Check the rate and category against the transaction.",
          );
        if (
          parent.local === "ApplicableHeaderTradeSettlement" &&
          (cat === "O" || cat === "AE") &&
          !child(node, "ExemptionReason") &&
          !child(node, "ExemptionReasonCode")
        )
          fail(
            cat === "O" ? "BR-O-10" : "BR-AE-10",
            "BT-120",
            "The VAT breakdown is missing its exemption reason.",
            "Provide an exemption reason or code on the VAT breakdown.",
          );
      }
      if (local === "SpecifiedTradeAllowanceCharge" && parent.local === "ApplicableHeaderTradeSettlement") {
        const flag = child(node, "ChargeIndicator");
        const charge = flag && firstChild(flag, udt, "Indicator")?.text === "true";
        for (const field of ["BasisAmount", "ActualAmount"]) {
          const amount = child(node, field)?.text.trim();
          if (amount && (amount.split(".")[1]?.length ?? 0) > 2)
            fail(
              field === "BasisAmount" ? (charge ? "BR-DEC-06" : "BR-DEC-02") : charge ? "BR-DEC-05" : "BR-DEC-01",
              field === "BasisAmount" ? (charge ? "BT-100" : "BT-93") : charge ? "BT-99" : "BT-92",
              `${field} has more than two decimal places.`,
              "Write the document charge or allowance with at most two decimal places, including trailing zeros.",
            );
        }
      }
      const bad = sequenceError(node);
      if (bad)
        fail(
          "ATW-XSD-CII-SEQUENCE",
          "BG-1",
          `Unexpected or misplaced ${bad.local} in ${local} at line ${bad.line}.`,
          "Check the element order, namespace and permitted repetitions in the CII D16B schema.",
        );
      if (
        (network || ctx.document?.customizationId === "urn:cen.eu:en16931:2017") &&
        local.endsWith("Amount") &&
        local !== "TaxTotalAmount" &&
        attr(node, "currencyID") !== undefined
      )
        fail(
          "CII-DT-031",
          "BT-5",
          `${local} must not carry currencyID in CII.`,
          "Remove currencyID here and keep the currency on TaxTotalAmount.",
        );
      if (local === "AdditionalReferencedDocument") {
        if (parent.local === "SpecifiedLineTradeSettlement") lineReference(node);
        const uri = child(node, "URIID");
        if (uri && parent.local === "ApplicableHeaderTradeAgreement" && child(node, "TypeCode")?.text === "916")
          url(uri.text);
      }
      if (local === "IssueDateTime" && parent.local === "ExchangedDocument") {
        const date = firstChild(node, udt, "DateTimeString");
        if (date && attr(date, "format") !== "102")
          fail(
            "BR-03",
            "BT-2",
            "The CII issue date needs format 102.",
            "Use eight digits and format 102 on DateTimeString.",
          );
      }
      if (xr && local === "SpecifiedLineTradeAgreement") {
        const gross = child(node, "GrossPriceProductTradePrice");
        const net = child(node, "NetPriceProductTradePrice");
        const a = gross && child(gross, "BasisQuantity");
        const b = net && child(net, "BasisQuantity");
        if (
          a &&
          b &&
          (a.text !== b.text ||
            (attr(a, "unitCode") && attr(b, "unitCode") && attr(a, "unitCode") !== attr(b, "unitCode")))
        )
          fail(
            "BR-TMP-3",
            "BT-149",
            "Gross and net prices have different bases.",
            "Use the same base quantity text and unit for both prices.",
          );
      }
      if (local === "AttachmentBinaryObject" && isXrExtension(inv, ctx) && !attr(node, "mimeCode"))
        fail(
          "BR-DEX-01",
          "BT-125",
          "The attachment has no MIME code.",
          "Set mimeCode to the actual media type of the attachment.",
        );
    }
    if (
      cii &&
      ns === udt &&
      local === "DateTimeString" &&
      attr(node, "format") === "102" &&
      !/^\d{4}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(text.trim())
    )
      fail("CII-DT-097", "BT-2", "A CII format 102 date has the wrong shape.", "Use YYYYMMDD without hyphens.");
    if (!cii && ns === CAC) {
      if (
        network &&
        local === "PrepaidPayment" &&
        node.children.some((n) => n.namespace === CBC && !n.text.trim())
      )
        fail(
          "PEPPOL-EN16931-R008",
          "BT-115",
          "A payment contains an empty field.",
          "Fill out the field or omit it if optional.",
        );
      if (
        local === "PartyIdentification" &&
        attrIf(child(node, "ID"), "schemeID") === "SEPA" &&
        parent.local === "Party" &&
        buyerParty === parent
      )
        fail(
          isXrExtension(inv, ctx) ? "BR-DEX-04" : "BR-CL-10",
          "BT-46",
          "The buyer cannot be a SEPA creditor identifier.",
          "Use the buyer's registered scheme. Reserve SEPA for the seller or payee.",
        );
      if (childrenNamed(node, CAC, "AddressLine").length > 1)
        fail(
          "UBL-SR-51",
          "BT-162",
          "An address has multiple third address lines.",
          "Use StreetName and AdditionalStreetName before one AddressLine.",
        );
      if (local === "LegalMonetaryTotal" && !child(node,"PayableAmount"))
        fail("ATW-XSD-UBL-STRUCTURE", "BT-115", "LegalMonetaryTotal lacks the required PayableAmount.", "Add the outstanding balance including currencyID.");
      if (local === "PayeeParty") {
        const names = values(childrenNamed(node,CAC,"PartyName"),"Name");
        if (names.length > 1 || !names.some(n => n.text !== inv.seller?.name))
          fail("UBL-SR-19", "BT-59", "The payee must have one name distinct from the seller.", "Remove a redundant PayeeParty or supply the separate payee name.");
      }
      if (local === "TaxRepresentativeParty" && !firstChild(node,CAC,"PostalAddress"))
        fail("BR-19", "BG-12", "The seller tax representative has no postal address.", "Supply the tax representative postal address.");
      if (local === "PartyTaxScheme" && childrenNamed(node, CBC, "CompanyID").length > 1)
        fail(
          "ATW-XSD-UBL-STRUCTURE",
          "BT-31",
          "A tax scheme carries repeated CompanyID elements.",
          "Use a separate PartyTaxScheme for each registration.",
        );
      if (local === "ExternalReference" && parent.local === "Attachment") url(child(node, "URI")?.text ?? "");
      if (local === "InvoiceLine" || local === "CreditNoteLine" || local === "SubInvoiceLine") {
        const sub = local === "SubInvoiceLine";
        if (sub && !isXrExtension(inv, ctx))
          fail(
            "UBL-CR-646",
            "BG-25",
            "The invoice contains a subordinate line outside the extension.",
            "Flatten the line hierarchy or use the XRechnung extension.",
          );
        if (!sub || isXrExtension(inv, ctx)) {
          const item = firstChild(node, CAC, "Item");
          if (item && childrenNamed(item, CAC, "ClassifiedTaxCategory").length !== 1)
            fail(
              sub ? "BR-DEX-03" : "UBL-SR-48",
              "BT-151",
              sub
                ? "An XRechnung sub-line must have exactly one VAT category."
                : "A UBL invoice line must have exactly one VAT category.",
              "Give each item exactly one ClassifiedTaxCategory.",
            );
        }
        for (const ref of childrenNamed(node, CAC, "DocumentReference")) lineReference(ref);
        const qty = child(node, local === "CreditNoteLine" ? "CreditedQuantity" : "InvoicedQuantity");
        const price = firstChild(node, CAC, "Price");
        const unit = price && attrIf(child(price, "BaseQuantity"), "unitCode");
        if (network && unit && qty && unit !== attr(qty, "unitCode"))
          fail(
            "PEPPOL-EN16931-R130",
            "BT-150",
            "The price base unit differs from the invoice quantity unit.",
            "Use the same unit code on both quantities.",
          );
      }
    }
    if (!cii && ns === CBC) {
      if (
        local === "LineExtensionAmount" &&
        (!attr(node, "currencyID") || !/^[+-]?(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)$/.test(text.trim()))
      )
        fail(
          "ATW-XSD-UBL-STRUCTURE",
          "BT-131",
          "A line amount lacks a currency or a decimal value.",
          "Provide currencyID and a decimal amount with a point.",
        );
      if (local === "EndpointID" && attr(node,"schemeID") === "")
        fail("BR-CL-25", parent === buyerParty ? "BT-49" : "BT-34", "The electronic address scheme is explicitly empty.", "Supply a valid EAS scheme code.");
      if (["IssueDate","StartDate","EndDate","PaymentDueDate"].includes(local) && !/^\d{4}-\d{2}-\d{2}(?:Z|[+-]\d\d:\d\d)?$/.test(text.trim()))
        fail("ATW-XSD-UBL-STRUCTURE", local === "IssueDate" ? "BT-2" : local === "StartDate" ? "BT-73" : local === "EndDate" ? "BT-74" : "BT-9", "The UBL date has an invalid lexical form.", "Use YYYY-MM-DD.");
      if (local === "EmbeddedDocumentBinaryObject" && !attr(node, "mimeCode"))
        fail(
          "ATW-XSD-UBL-STRUCTURE",
          "BT-125",
          "A binary attachment has no media type.",
          "Supply mimeCode on EmbeddedDocumentBinaryObject.",
        );
      if (network && local === "SalesOrderID" && !text.trim())
        fail(
          "PEPPOL-EN16931-R008",
          "BT-14",
          "The sales order identifier is empty.",
          "Remove the empty SalesOrderID or supply the order number.",
        );
    }
    if (cii ? ns === ram || ns === rsm : ns === CAC) for (const n of node.children) visit(n, node);
  }
  function attrIf(node: XmlElement | undefined, name: string) {
    return node && attr(node, name);
  }
  const buyer = firstChild(root, CAC, "AccountingCustomerParty");
  const buyerParty = buyer && firstChild(buyer, CAC, "Party");
  for (const n of root.children) visit(n, root);
  if (!cii) {
    const ext = "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2";
    for (const group of childrenNamed(root, ext, "UBLExtensions")) {
      for (const entry of childrenNamed(group, ext, "UBLExtension")) {
        if (!firstChild(entry, ext, "ExtensionContent")?.children.length)
          fail(
            "ATW-XSD-UBL-STRUCTURE",
            "BT-24",
            "The UBL extension has no content.",
            "Provide a payload element or omit the unused extension.",
          );
      }
    }
    const credit = root.local === "CreditNote";
    const type = child(root, credit ? "CreditNoteTypeCode" : "InvoiceTypeCode");
    if (!type)
      fail(
        "BR-04",
        "BT-3",
        "The document type is missing.",
        "Supply InvoiceTypeCode or CreditNoteTypeCode on the corresponding document.",
      );
    else if (
      !(credit ? CREDIT_NOTE_TYPE_CODES_CL_SET : INVOICE_TYPE_CODES_SET).has(type.text.trim()) &&
      (credit ? INVOICE_TYPE_CODES_SET : CREDIT_NOTE_TYPE_CODES_CL_SET).has(type.text.trim())
    )
      fail(
        "BR-CL-01",
        "BT-3",
        "The document type belongs to the other UBL document kind.",
        "Check the invoice or credit note root and its type code.",
      );
    for (const note of childrenNamed(root, CBC, "Note")) {
      const code = /^#([^#]*)#/.exec(note.text)?.[1];
      if (code?.length === 3 && !NOTE_SUBJECT_CODES_SET.has(code))
        fail(
          "BR-CL-08",
          "BT-21",
          "The invoice note has an unknown subject code.",
          "Use a UNTDID 4451 code or omit the subject prefix.",
        );
    }
    const payments = childrenNamed(root, CAC, "PaymentMeans");
    const codes = values(payments, "PaymentMeansCode");
    if (new Set(codes.map((n) => n.text)).size > 1)
      fail(
        "UBL-SR-47",
        "BT-81",
        "The payment instructions specify different payment means codes.",
        "Use one payment means code across all payment instructions.",
      );
    if (codes.filter((n) => attr(n, "name") !== undefined).length > 1)
      fail("UBL-SR-46", "BT-82", "Payment means text is repeated.", "Provide the payment means name only once.");
    if (new Set(values(payments, "PaymentID").map((n) => n.text)).size > 1)
      fail(
        "UBL-SR-44",
        "BT-83",
        "The payment instructions specify different remittance identifiers.",
        "Use one remittance identifier across all payment instructions.",
      );
    if (values(childrenNamed(root, CAC, "PaymentTerms"), "Note").length > 1)
      fail(
        "UBL-SR-05",
        "BT-20",
        "The payment terms have multiple notes.",
        "Combine payment terms in a single note.",
      );
    let objects = 0;
    for (const ref of childrenNamed(root, CAC, "AdditionalDocumentReference")) {
      const code = child(ref, "DocumentTypeCode")?.text;
      if (code === "130") {
        objects++;
        if (child(ref, "DocumentDescription"))
          fail(
            "UBL-CR-673",
            "BT-18",
            "An invoiced object carries a document description.",
            "Move the description to a supporting document reference.",
          );
        if (firstChild(ref, CAC, "Attachment"))
          fail(
            "UBL-CR-666",
            "BT-18",
            "An invoiced object carries a supporting attachment.",
            "Move the attachment to its own supporting reference.",
          );
      } else if (
        !(credit && code === "50") &&
        (code !== undefined || attrIf(child(ref, "ID"), "schemeID") !== undefined)
      )
        fail(
          "UBL-SR-43",
          "BT-122",
          "A supporting reference carries an object type or scheme.",
          "Remove DocumentTypeCode and schemeID from supporting references.",
        );
    }
    if (objects > 1)
      fail("UBL-SR-04", "BT-18", "More than one invoiced object was provided.", "Keep one type 130 reference.");
  }
  if (!network) return errors;
  if (!cii && isXrExtension(inv, ctx)) {
    for (const payment of childrenNamed(root, CAC, "PrepaidPayment")) {
      const paid = firstChild(payment, CBC, "PaidAmount");
      if (!firstChild(payment, CBC, "ID")?.text.trim())
        fail("BR-DEX-10", "BT-115", "Missing third-party payment type.", "Supply the payment ID.");
      if (!paid?.text.trim())
        fail("BR-DEX-11", "BT-115", "Missing third-party payment amount.", "Add PaidAmount.");
      if (!firstChild(payment, CBC, "InstructionID")?.text.trim())
        fail(
          "BR-DEX-12",
          "BT-115",
          "Missing third-party payment description.",
          "Describe the payment in InstructionID.",
        );
      if ((paid?.text.trim().split(".")[1]?.length ?? 0) > 2)
        fail(
          "BR-DEX-13",
          "BT-115",
          "The third-party payment has more than two decimal places.",
          "Round PaidAmount to two decimal places.",
        );
      if (!paid || attr(paid, "currencyID") !== inv.currency)
        fail(
          "BR-DEX-14",
          "BT-115",
          "The third-party payment needs the invoice currency.",
          "Use DocumentCurrencyCode for PaidAmount/@currencyID.",
        );
    }
  }
  if (isXrCvd(inv, ctx)) {
    if (!inv.contractReference?.trim())
      fail(
        "BR-DE-CVD-01",
        "BT-12",
        "The vehicle invoice needs a contract reference.",
        "Add the procurement contract number.",
      );
    if (!inv.tenderOrLotReference?.trim())
      fail(
        "BR-DE-CVD-02",
        "BT-17",
        "The tender or lot reference is missing.",
        "Supply the tender or lot identifier from the order.",
      );
    let vehicle = false;
    for (const [i, line] of inv.lines.entries()) {
      const classes = line.itemClassifications?.filter((c) => c.schemeId === "CVD") ?? [];
      const attrs = line.itemAttributes?.filter((a) => a.name === "cva") ?? [];
      if (classes.length && attrs.length) vehicle = true;
      if (classes.length && attrs.length !== 1)
        fail(
          "BR-DE-CVD-06-a",
          "BT-160",
          `Line ${i + 1} has ${attrs.length} cva attributes instead of exactly one.`,
          "Give each CVD line exactly one cva attribute.",
        );
      if (attrs.length && classes.length !== 1)
        fail(
          "BR-DE-CVD-06-b",
          "BT-158",
          `Line ${i + 1} has ${classes.length} CVD classifications.`,
          "Give each cva line exactly one CVD classification.",
        );
      if (classes.some((c) => !/^[MN][123]$/.test(c.code.trim())))
        fail(
          "BR-DE-CVD-04",
          "BT-158",
          `Line ${i + 1} has an unknown vehicle category.`,
          "Use M1, M2, M3, N1, N2 or N3.",
        );
      if (attrs.some((a) => !["clean", "zero-emission", "other"].includes(a.value.trim())))
        fail(
          "BR-DE-CVD-05",
          "BT-161",
          `Line ${i + 1} has an invalid cva value.`,
          "Use clean, zero-emission or other.",
        );
    }
    if (!vehicle)
      fail(
        "BR-DE-CVD-03",
        "BG-25",
        "No invoice line identifies a vehicle and its procurement status.",
        "Put the CVD classification and cva attribute on the same line.",
      );
  }

  // Do not descend into arbitrary extensions or attachments.
  const tx = cii ? firstChild(root, rsm, "SupplyChainTradeTransaction") : root;
  if (!tx) return errors;
  const settlement = cii ? firstChild(tx, ram, "ApplicableHeaderTradeSettlement") : root;
  if (settlement) {
    const extra = cii
      ? childrenNamed(settlement, ram, "SpecifiedTradeSettlementHeaderMonetarySummation").flatMap((s) =>
          childrenNamed(s, ram, "TaxTotalAmount"),
        ).length - 1
      : childrenNamed(root, CAC, "TaxTotal").filter((t) => !firstChild(t, CAC, "TaxSubtotal")).length;
    if (extra >= 0 && extra !== (inv.vatAccountingCurrency ? 1 : 0)) {
      fail(
        "PEPPOL-EN16931-R054",
        "BT-111",
        "The number of accounting-currency VAT totals disagrees with BT-6.",
        "Include one additional VAT total when a tax accounting currency is supplied. Otherwise omit the additional total.",
      );
    }
  }
  function allowances(parent: XmlElement | undefined, price: boolean) {
    if (!parent) return;
    const name = price ? "AppliedTradeAllowanceCharge" : "SpecifiedTradeAllowanceCharge";
    for (const ac of childrenNamed(parent, cii ? ram : CAC, cii ? name : "AllowanceCharge")) {
      const indicator = firstChild(ac, cii ? ram : CBC, "ChargeIndicator");
      const raw = cii && indicator ? firstChild(indicator, udt, "Indicator")?.text : indicator?.text;
      if (raw?.trim() !== "true" && raw?.trim() !== "false") {
        fail(
          !cii ? "PEPPOL-EN16931-R043" : price ? "PEPPOL-EN16931-R043-2" : "PEPPOL-EN16931-R043-1",
          price ? "BT-147" : "BG-27",
          !cii
            ? "The UBL charge indicator must be a boolean word."
            : price
              ? "The price allowance indicator must be a boolean word."
              : "The CII allowance or charge indicator must be a boolean word.",
          "Use lowercase true for a charge or false for an allowance.",
        );
      }
      if (price && (cii ? raw : raw?.trim()) !== "false")
        fail(
          "PEPPOL-EN16931-R044",
          "BT-147",
          "A price adjustment can only be a discount.",
          "Use false for a price discount. Put charges on the invoice line.",
        );
    }
  }
  allowances(settlement, false);
  for (const line of childrenNamed(
    tx,
    cii ? ram : CAC,
    cii ? "IncludedSupplyChainTradeLineItem" : root.local + "Line",
  )) {
    allowances(cii ? firstChild(line, ram, "SpecifiedLineTradeSettlement") : line, false);
    const agreement = cii ? firstChild(line, ram, "SpecifiedLineTradeAgreement") : line;
    if (agreement)
      allowances(firstChild(agreement, cii ? ram : CAC, cii ? "GrossPriceProductTradePrice" : "Price"), true);
  }
  return errors;
}
