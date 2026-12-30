import { trimXmlSpace } from "./xml-reader.js";
import {currencyCodeRule, documentAdjustmentTotals, sourceRules} from "./source-rules.js";
import { cardNumberFinding } from "./rules-references.js";
import { sequenceError } from "./cii-order.js";
import {
  CREDIT_NOTE_TYPE_CODES_CL_SET,
  INVOICE_TYPE_CODES_SET,
  NOTE_SUBJECT_CODES_SET,
  VAT_CATEGORY_CODES_SET,
  VATEX_CODES_SET,
  ICD_SCHEME_CODES_SET,
} from "./codelists/index.js";
// Constraints on the received XML, before the model loses cardinality and lexical forms.
// KoSIT xrechnung-schematron v2.6.0, common.sch, UBL/CII rules and peppol-into-xr.xsl.
import { CII_NAMESPACES } from "./generate-cii.js";
import { admitsDiga, isXr3Document, isPeppol, isXrCvd, isXrExtension, type RuleContext } from "./rule-kit.js";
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
  function fail(rule: string, field: TeachingError["field"], message: string, fix: string) {
    const finding: TeachingError = { rule, field, severity: "fatal", message, fix, docsUrl: `https://attestwire.com/rules/${rule}` };
    errors.push(finding);
    return finding;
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
  // Retain only coordinates, never the tree. Source rules run synchronously
  // before descent, so each repeated group has its own position.
  let current = root;
  const report: Parameters<typeof sourceRules>[3] = (rule, field, message, fix, element, correction) => {
    const finding = fail(rule, field, message, fix);
    if (correction) finding.correction = correction;
    const { line, column, path } = element ?? current;
    const exact = !!element || rule === "PEPPOL-EN16931-R040" || rule === "PEPPOL-EN16931-R008";
    finding.location = { line, column, path, exact };
  };
  // BR-CO-11 and BR-CO-12 apply to every syntax binding. Check source
  // elements since the generator can fill missing totals in a JSON model.
  if (!cii) documentAdjustmentTotals(root, false, report);
  // CII BR-62/63 apply to the first communication group even when the
  // exporter omitted URIID itself. That empty group disappears in the model.
  if (cii) {
    const transaction = firstChild(root, rsm, "SupplyChainTradeTransaction");
    const agreement = transaction && firstChild(transaction, ram, "ApplicableHeaderTradeAgreement");
    if (transaction) {
      for (const header of childrenNamed(transaction, ram, "ApplicableHeaderTradeSettlement"))
        documentAdjustmentTotals(header, true, report);
      // A computable line amount does not prove the CII export contains it.
      for (const item of childrenNamed(transaction, ram, "IncludedSupplyChainTradeLineItem")) {
        const line = firstChild(item, ram, "SpecifiedLineTradeSettlement");
        const summary = line && firstChild(line, ram, "SpecifiedTradeSettlementLineMonetarySummation");
        if (!summary || !firstChild(summary, ram, "LineTotalAmount")?.text.trim())
          report("BR-24", "BT-131", "This invoice line has no net amount. The buyer cannot verify the line total.",
            "Check the line price, quantity and adjustments. Export the net amount in ram:LineTotalAmount for this line.", summary ?? line ?? item);
      }
    }
    // D16B and Factur-X EN 16931 both require this wrapper even when it
    // has no content. The full D16B model may differ for newer CII releases.
    if (transaction && ctx.document?.customizationId === "urn:cen.eu:en16931:2017") {
      const deliveries = childrenNamed(transaction, ram, "ApplicableHeaderTradeDelivery");
      const settlement = firstChild(transaction, ram, "ApplicableHeaderTradeSettlement");
      const position = deliveries[0] && transaction.children.indexOf(deliveries[0]);
      if (deliveries.length !== 1 ||
          (position !== undefined && ((agreement && position < transaction.children.indexOf(agreement)) ||
            (settlement && position > transaction.children.indexOf(settlement))))) {
        report("ATW-XSD-CII-SEQUENCE", "BG-13",
          "The buyer’s system expects exactly one delivery group between the invoice agreement and settlement.",
          "In the export template, place one ram:ApplicableHeaderTradeDelivery before ram:ApplicableHeaderTradeSettlement. If you have no delivery details, leave the group empty.",
          deliveries[1] ?? deliveries[0] ?? settlement ?? transaction);
      }
    }
    for (const role of ["Seller", "Buyer"] as const) {
      const party = agreement && firstChild(agreement, ram, role + "TradeParty");
      const group = party && firstChild(party, ram, "URIUniversalCommunication");
      if (!group) continue;
      const uri = firstChild(group, ram, "URIID");
      if (uri && trimXmlSpace(attr(uri, "schemeID") ?? "")) continue;
      report(role === "Seller" ? "BR-62" : "BR-63", role === "Seller" ? "BT-34" : "BT-49",
        `The ${role.toLowerCase()}’s electronic address has no scheme. The receiver needs it to interpret the address.`,
        "Confirm the address and scheme with the party. Include both in URIID using the schemeID attribute and export again.",
        uri ?? group);
    }
  }
  // CEN applies these counts to each UBL line, including credit lines.
  // Count the named descendants, not their containers. A price adjustment
  // and a line adjustment, for example, are distinct business terms.
  function lineCardinality(line: XmlElement) {
    const groups = (name: string) => childrenNamed(line, CAC, name);
    const items = groups("Item");
    const discounts = groups("Price").flatMap(price => childrenNamed(price, CAC, "AllowanceCharge"));
    function once(nodes: XmlElement[], rule: string, field: BusinessTerm, label: string, fix: string) {
      const duplicate = nodes[1];
      if (duplicate) report(rule, field, `This line has more than one ${label}.`, fix, duplicate);
    }
    once(childrenNamed(line, CBC, "Note"), "UBL-SR-34", "BT-127", "note",
      "Combine the notes for this line into one Note.");
    once(values(groups("OrderLineReference"), "LineID"), "UBL-SR-35", "BT-132", "purchase order line reference",
      "Keep the matching order line ID. If the charge covers separate order lines, split it across invoice lines.");
    once(groups("InvoicePeriod"), "UBL-SR-36", "BG-26", "billing period",
      "Use one InvoicePeriod per line. Put charges for separate periods on separate lines.");
    once(values(discounts, "Amount"), "UBL-SR-37", "BT-147", "unit price discount amount",
      "State the total discount per unit once under Price. Check that the gross price minus the discount equals the net price.");
    once(values(items, "Description"), "UBL-SR-50", "BT-154", "item description",
      "Combine the details into one Description under Item.");
    once(groups("DocumentReference"), "UBL-SR-52", "BT-128", "document reference",
      "Keep one invoiced object reference on the line. Put supporting documents in the invoice header.");
    const categories = items.flatMap(item => childrenNamed(item, CAC, "ClassifiedTaxCategory"));
    if (categories.length !== 1)
      report("UBL-SR-48", "BT-151", "Each line needs exactly one VAT category.",
        "Check the VAT treatment. Keep one ClassifiedTaxCategory under Item.", categories[1] ?? items[0] ?? line);
  }
  const source = network ? sourceRules(inv, root, xr, report) : null;
  let taxPointCode: string | undefined;
  let conflictingTaxPoint = false;
  // BR-CL-10/11 bind to source nodes. The invoice model loses repeated
  // identifiers and cannot distinguish omitted attributes from empty ones.
  const ancestors: XmlElement[] = [];
  function identifierScheme(node: XmlElement, parent: XmlElement, scheme: string) {
    const within = (name: string) => ancestors.some(a =>
      a.namespace === (cii ? ram : CAC) && a.local === name);
    const id = node.local === "ID";
    const legal = cii
      ? id && parent.namespace === ram && parent.local === "SpecifiedLegalOrganization"
      : node.local === "CompanyID" && parent.namespace === CAC && parent.local === "PartyLegalEntity";
    if (cii) {
      if (id ? within("SpecifiedTaxRegistration") :
        node.local !== "GlobalID" || within("SpecifiedTradeProduct") || within("ShipToTradeParty")) return;
    } else if (!legal && !(id && parent.namespace === CAC && parent.local === "PartyIdentification")) return;
    const code = trimXmlSpace(scheme);
    if (ICD_SCHEME_CODES_SET.has(code) || admitsDiga(inv, ctx, code)) return;
    // XRechnung Extension 3.0 accepts a whitespace-only BT-29/46/60
    // scheme in BR-DEX-04. Keep the cleanup advice, without rejecting
    // an otherwise accepted file. Registration schemes remain separate.
    if (!code && isXrExtension(inv, ctx) && (cii ? !id : !legal)) {
      const warning = fail("BR-DEX-04", within(cii ? "SellerTradeParty" : "AccountingSupplierParty") ? "BT-29" :
        within(cii ? "BuyerTradeParty" : "AccountingCustomerParty") ? "BT-46" : "BT-60",
        "This party identifier has a blank scheme. Some receivers may need the scheme to identify the party.",
        "Confirm the scheme with the party. Add the matching code or omit the optional schemeID attribute.");
      warning.severity = "warning";
      warning.location = { line: node.line, column: node.column, path: node.path, exact: true };
      return;
    }
    const seller = within(cii ? "SellerTradeParty" : "AccountingSupplierParty");
    const buyer = within(cii ? "BuyerTradeParty" : "AccountingCustomerParty");
    const payee = within(cii ? "PayeeTradeParty" : "PayeeParty");
    if (!cii && !legal && code === "SEPA" && (seller || payee)) return;
    const role = seller ? "seller" : buyer ? "buyer" : payee ? "payee" : "";
    const field: TeachingError["field"] = seller ? (legal ? "BT-30" : "BT-29") : buyer ? (legal ? "BT-47" : "BT-46") :
      payee ? (legal ? "BT-61" : "BT-60") : [];
    report((cii ? id : legal) ? "BR-CL-11" : "BR-CL-10", field,
      `The receiver cannot identify the scheme for this ${role ? role + " " : ""}${legal ? "registration number" : "identifier"}.`,
      "Check the identifier with its issuer. Set schemeID to the matching ISO 6523 code. If the scheme is optional, omit the attribute instead of leaving it empty.", node);
  }
  function visit(node: XmlElement, parent: XmlElement, priceAdjustment = false) {
    const { namespace: ns, local, text } = node;
    current = node;
    if (ns === (cii ? ram : CBC) && (local === "ID" || local === (cii ? "GlobalID" : "CompanyID"))) {
      const scheme = attr(node, "schemeID");
      if (scheme !== undefined) identifierScheme(node, parent, scheme);
    }
    if (cii && ns === ram && local === "ExemptionReasonCode" &&
        !VATEX_CODES_SET.has(trimXmlSpace(text).toUpperCase())) {
      report("BR-CL-22", "BT-121", "The VAT exemption code is empty or unrecognised.",
        "Check the VAT treatment and use the matching VATEX code. Remove an unused code element.", node);
    }
    // UBL-DT-07 tests the presence of the attribute, across all UBL profiles.
    if (!cii && local.endsWith("BinaryObject") && attr(node, "filename") === undefined)
      report("UBL-DT-07", "BT-125", "The buyer cannot identify the embedded file because its filename is missing.",
        "Add the original file name and extension in the filename attribute.", node);
    // UBL-DT-01 counts characters after the point in the original XML.
    // Unit prices and amounts below a Price with an AllowanceCharge are exempt.
    const exemptPrice = priceAdjustment ||
      (!cii && ns === CAC && local === "Price" && !!firstChild(node, CAC, "AllowanceCharge"));
    if (!cii && !priceAdjustment && local.endsWith("Amount") && !local.endsWith("PriceAmount")) {
      const dot = text.indexOf(".");
      if (dot >= 0 && text.length - dot - 1 > 2) {
        report("UBL-DT-01", [], "This amount has more than two characters after the decimal point.",
          "Check the amount and export it with up to two decimal places. Remove trailing spaces.", node);
      }
    }
    if (cii ? ns === ram && local === "ID" && parent.namespace === ram && parent.local === "ApplicableTradeSettlementFinancialCard"
      : ns === CBC && local === "PrimaryAccountNumberID" && parent.namespace === CAC && parent.local === "CardAccount") {
      const finding = cardNumberFinding(text, cii);
      if (finding) {
        const { line, column, path } = node;
        finding.location = { line, column, path, exact: true };
        errors.push(finding);
      }
    }
    // Read every group separately. The flattened model keeps just one
    // exemption reason per category and may supply defaults on generation.
    const tax = cii ? ns === ram && local === "ApplicableTradeTax" &&
      parent.local === "ApplicableHeaderTradeSettlement" :
      ns === CAC && local === "TaxCategory" && parent.local === "TaxSubtotal";
    const adjustment = cii ? ns === ram && local === "CategoryTradeTax" :
      ns === CAC && local === "TaxCategory" && parent.local === "AllowanceCharge";
    if (tax || adjustment) {
      const get = (name: string) => firstChild(node, cii ? ram : CBC, name)?.text.trim();
      const category = get(cii ? "CategoryCode" : "ID");
      if (adjustment && category && !VAT_CATEGORY_CODES_SET.has(category)) {
        const flag = cii ? firstChild(parent, ram, "ChargeIndicator")?.children[0]?.text.trim()
          : firstChild(parent, CBC, "ChargeIndicator")?.text.trim();
        fail("BR-CL-17", flag === "true" || flag === "1" ? "BT-102" : "BT-95",
          "This adjustment has an unrecognised VAT category.",
          "Check the VAT treatment of this allowance or charge and export the corresponding category code.");
      }
      if (tax && !get(cii ? "ExemptionReason" : "TaxExemptionReason") &&
          !get(cii ? "ExemptionReasonCode" : "TaxExemptionReasonCode")) {
        const reason = category === "K" ? "BR-IC-10" : category === "G" ? "BR-G-10" :
          category === "O" ? "BR-O-10" : category === "AE" ? "BR-AE-10" :
          category === "E" ? "BR-E-10" : undefined;
        if (reason) fail(reason, ["BT-120","BT-121"],
          `VAT category ${category} needs a reason so the buyer can see why no VAT was charged.`,
          "Include the exemption reason or its code in this VAT breakdown. Check the exported XML again.");
      }
    }
    currencyCodeRule(node, cii, report);
    source?.(node,parent);
    if (network && ((!cii && ns === CBC && local === "BaseQuantity") ||
        (cii && ns === ram && local === "BasisQuantity" && parent.local === "NetPriceProductTradePrice")) &&
        text.trim() && Number(text) <= 0 && !isPeppol(inv))
      fail("PEPPOL-EN16931-R121", "BT-149", "The price base quantity must be positive.", "Use the positive quantity to which the price applies.");
    if (cii && ns === ram) {
      // CEN distinguishes a repeated date in the header from conflicting
      // date codes anywhere in ApplicableTradeTax. Repeating one code is OK.
      if (local === "ApplicableHeaderTradeSettlement") {
        const second = childrenNamed(node, ram, "ApplicableTradeTax").flatMap(t => childrenNamed(t, ram, "TaxPointDate"))[1];
        if (second) report("CII-SR-461", "BT-7",
          "The VAT point date applies to the whole invoice. More than one VAT breakdown contains the date.",
          "Keep TaxPointDate in one header VAT breakdown, even if all rates use the same date.", second);
      }
      if (local === "DueDateTypeCode" && parent.namespace === ram && parent.local === "ApplicableTradeTax") {
        taxPointCode ??= text;
        if (!conflictingTaxPoint && taxPointCode !== text) {
          conflictingTaxPoint = true;
          report("CII-SR-462", "BT-8",
            "The VAT groups disagree about which event determines the VAT point date.",
            "Confirm the event and use one DueDateTypeCode value across the invoice.", node);
        }
      }
      if (local === "SpecifiedTradeAllowanceCharge") {
        const indicator = child(node, "ChargeIndicator");
        const flag = indicator && firstChild(indicator, udt, "Indicator")?.text.trim();
        const line = parent.local === "SpecifiedLineTradeSettlement";
        const charge = flag === "true" || flag === "1";
        const group = line ? charge ? "BG-28" : "BG-27" : charge ? "BG-21" : "BG-20";
        if (!indicator) report("CII-SR-463", [],
          "The buyer cannot tell whether to add or subtract the adjustment.",
          "Include ChargeIndicator with true for a charge or false for an allowance.", node);
        const values = childrenNamed(node, ram, "ActualAmount");
        if (indicator && !values[0]?.text.trim())
          report(line ? charge ? "BR-43" : "BR-41" : charge ? "BR-36" : "BR-31",
            line ? charge ? "BT-141" : "BT-136" : charge ? "BT-99" : "BT-92",
            `The ${line ? "line" : "invoice"} ${charge ? "charge" : "allowance"} has no amount.`,
            "Check the agreed amount and include it in ActualAmount, even when it is zero.", values[0] ?? node);
        if (values[1]) report("CII-SR-473", group, "One adjustment has multiple amounts.",
          "Keep one ActualAmount per adjustment. Use separate groups for separate charges or allowances.", values[1]);
        const duplicate = childrenNamed(node, ram, "CategoryTradeTax")[1];
        if (duplicate) report("CII-SR-472", group, "One adjustment has multiple VAT groups.",
          "Split the adjustment by VAT category. Keep one CategoryTradeTax group for each adjustment.", duplicate);
      }
      if (local === "ApplicableHeaderTradeAgreement") {
        singleton(node, ram, "BuyerReference", "BT-10");
        // CEN CII counts direct children of each party role separately.
        // EmailURIUniversalCommunication inside a contact is not an endpoint.
        for (const role of ["SellerTradeParty", "BuyerTradeParty"]) {
          const parties = childrenNamed(node, ram, role);
          const seller = role === "SellerTradeParty";
          const owner = seller ? "seller" : "buyer";
          const contact = parties.flatMap(p => childrenNamed(p, ram, "DefinedTradeContact"))[1];
          if (contact)
            report(seller ? "CII-SR-455" : "CII-SR-456", seller ? "BG-6" : "BG-9",
              `The ${owner} has more than one contact. The recipient needs one contact for invoice questions.`,
              `Confirm the ${owner} contact and keep their details in one DefinedTradeContact group.`, contact);
          const endpoint = parties.flatMap(p => childrenNamed(p, ram, "URIUniversalCommunication"))[1];
          if (endpoint)
            report(seller ? "CII-SR-459" : "CII-SR-460", seller ? "BT-34" : "BT-49",
              `The ${owner} has more than one electronic address. This can prevent delivery.`,
              `Confirm the ${owner} address and keep one URIUniversalCommunication group for that party.`, endpoint);
        }
      }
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
        // CEN BR-52 applies to every CII reference, including a tender or
        // invoiced object that maps outside supportingDocuments.
        const ref = child(node, "IssuerAssignedID");
        if (!ref?.text.trim()) {
          const { line, column, path } = ref ?? node;
          const finding = fail("BR-52", "BT-122",
            `The reference on XML line ${line} has no ID. The buyer needs it to identify the document.`,
            "Enter the original reference number in IssuerAssignedID and export again.");
          finding.location = { line, column, path, exact: !!ref };
        }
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
      if (childrenNamed(node, CAC, "AddressLine").length > 1)
        fail(
          "UBL-SR-51",
          "BT-162",
          "An address has multiple third address lines.",
          "Use StreetName and AdditionalStreetName before one AddressLine.",
        );
      if (local === "LegalMonetaryTotal" && !child(node,"PayableAmount"))
        fail("ATW-XSD-UBL-STRUCTURE", "BT-115", "LegalMonetaryTotal lacks the required PayableAmount.", "Add the outstanding balance including currencyID.");
      if (node === buyerParty || local === "PayeeParty") {
        const payee = local === "PayeeParty";
        const duplicate = values(childrenNamed(node, CAC, "PartyIdentification"), "ID")
          .filter(id => !payee || attr(id, "schemeID")?.toUpperCase() !== "SEPA")[1];
        if (duplicate) report(payee ? "UBL-SR-20" : "UBL-SR-16", payee ? "BT-60" : "BT-46",
          "More than one identifier makes it unclear which account to match.",
          payee ? "Keep one payee identifier. A separate SEPA creditor identifier is allowed." :
            "Keep only the identifier agreed with the buyer.", duplicate);
      }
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
        if (!sub) lineCardinality(node);
        else if (isXrExtension(inv, ctx)) {
          const item = firstChild(node, CAC, "Item");
          if (item && childrenNamed(item, CAC, "ClassifiedTaxCategory").length !== 1)
            fail("BR-DEX-03", "BT-151", "An XRechnung sub-line must have exactly one VAT category.",
              "Give each item exactly one ClassifiedTaxCategory.");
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

    }
    if (node.children.length && (network || (cii ? ns === ram || ns === rsm : ns === CAC))) {
      ancestors.push(node);
      for (const n of node.children) visit(n, node, exemptPrice);
      ancestors.pop();
    }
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
    // UBL-SR-54/55 count the groups across the invoice. Splitting them
    // between separate PaymentMeans elements does not make them unique.
    if (payments.flatMap(p => childrenNamed(p, CAC, "CardAccount")).length > 1)
      fail("UBL-SR-54", "BG-18", "The invoice lists more than one payment card account.",
        "Confirm which card was used and keep only one CardAccount across all payment instructions.");
    if (payments.flatMap(p => childrenNamed(p, CAC, "PaymentMandate")).length > 1)
      fail("UBL-SR-55", "BG-19", "The invoice lists more than one debit mandate.",
        "Check the signed mandate and keep only one PaymentMandate across all payment instructions.");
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
