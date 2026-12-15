// Selected D16B RAM sequences from CrossIndustryInvoice_ReusableAggregateBusinessInformationEntity_100pD16B.xsd.
// Order and upper bounds only. Unknown parents are deliberately left to a full XSD validator.
import { CII_NAMESPACES } from "./generate-cii.js";
import type { XmlElement } from "./xml-parse.js";

const sequences = new Map<string, Map<string, { index: number; repeat: boolean }>>();
function sequence(parents: string, fields: string) {
  const entries = new Map(
    fields
      .split(" ")
      .map((key, index) => [key.replace(/[*]$/, ""), { index, repeat: key.endsWith("*") }] as const),
  );
  for (const parent of parents.split(" ")) sequences.set(parent, entries);
}

sequence("SpecifiedTradeProduct", "ID GlobalID SellerAssignedID BuyerAssignedID ManufacturerAssignedID Name* TradeName Description TypeCode NetWeightMeasure GrossWeightMeasure ProductGroupID* EndItemTypeCode* EndItemName* AreaDensityMeasure UseDescription* BrandName SubBrandName DrainedNetWeightMeasure VariableMeasureIndicator ColourCode ColourDescription* Designation* FormattedCancellationAnnouncedLaunchDateTime FormattedLatestProductDataChangeDateTime ApplicableProductCharacteristic* ApplicableMaterialGoodsCharacteristic* DesignatedProductClassification* IndividualTradeProductInstance* CertificationEvidenceReferenceReferencedDocument* InspectionReferenceReferencedDocument* OriginTradeCountry LinearSpatialDimension MinimumLinearSpatialDimension MaximumLinearSpatialDimension ManufacturerTradeParty PresentationSpecifiedBinaryFile* MSDSReferenceReferencedDocument AdditionalReferenceReferencedDocument* LegalRightsOwnerTradeParty BrandOwnerTradeParty IncludedReferencedProduct* InformationNote*");
sequence(
  "SpecifiedTradePaymentTerms",
  "ID FromEventCode SettlementPeriodMeasure Description* DueDateDateTime TypeCode InstructionTypeCode DirectDebitMandateID* PartialPaymentPercent PaymentMeansID* PartialPaymentAmount* ApplicableTradePaymentPenaltyTerms ApplicableTradePaymentDiscountTerms PayeeTradeParty*",
);
sequence(
  "ApplicableTradeTax",
  "CalculatedAmount* TypeCode ExemptionReason CalculatedRate CalculationSequenceNumeric BasisQuantity BasisAmount* UnitBasisAmount* LineTotalBasisAmount* AllowanceChargeBasisAmount* CategoryCode CurrencyCode Jurisdiction* CustomsDutyIndicator ExemptionReasonCode TaxBasisAllowanceRate TaxPointDate Type InformationAmount* CategoryName* DueDateTypeCode RateApplicablePercent SpecifiedTradeAccountingAccount* ServiceSupplyTradeCountry BuyerRepayableTaxSpecifiedTradeAccountingAccount SellerPayableTaxSpecifiedTradeAccountingAccount SellerRefundableTaxSpecifiedTradeAccountingAccount BuyerDeductibleTaxSpecifiedTradeAccountingAccount BuyerNonDeductibleTaxSpecifiedTradeAccountingAccount PlaceApplicableTradeLocation*",
);
sequence(
  "BuyerTradeParty SellerTradeParty",
  "ID* GlobalID* Name RoleCode* Description* SpecifiedLegalOrganization DefinedTradeContact* PostalTradeAddress URIUniversalCommunication* SpecifiedTaxRegistration* EndPointURIUniversalCommunication LogoAssociatedSpecifiedBinaryFile*",
);
sequence(
  "SpecifiedTradeSettlementPaymentMeans",
  "PaymentChannelCode TypeCode GuaranteeMethodCode PaymentMethodCode Information* ID* ApplicableTradeSettlementFinancialCard PayerPartyDebtorFinancialAccount PayeePartyCreditorFinancialAccount PayerSpecifiedDebtorFinancialInstitution PayeeSpecifiedCreditorFinancialInstitution",
);
sequence(
  "GuidelineSpecifiedDocumentContextParameter BusinessProcessSpecifiedDocumentContextParameter",
  "ID Value SpecifiedDocumentVersion",
);
sequence(
  "ApplicableHeaderTradeSettlement",
  "DuePayableAmount* CreditorReferenceTypeCode* CreditorReferenceType* CreditorReferenceIssuerID* CreditorReferenceID PaymentReference* TaxCurrencyCode InvoiceCurrencyCode PaymentCurrencyCode InvoiceIssuerReference InvoiceDateTime NextInvoiceDateTime* CreditReasonCode CreditReason* InvoicerTradeParty InvoiceeTradeParty PayeeTradeParty PayerTradeParty TaxApplicableTradeCurrencyExchange InvoiceApplicableTradeCurrencyExchange PaymentApplicableTradeCurrencyExchange SpecifiedTradeSettlementPaymentMeans* ApplicableTradeTax* BillingSpecifiedPeriod SpecifiedTradeAllowanceCharge* SubtotalCalculatedTradeTax* SpecifiedLogisticsServiceCharge* SpecifiedTradePaymentTerms* SpecifiedTradeSettlementHeaderMonetarySummation SpecifiedFinancialAdjustment* InvoiceReferencedDocument ProFormaInvoiceReferencedDocument LetterOfCreditReferencedDocument FactoringAgreementReferencedDocument* FactoringListReferencedDocument* PayableSpecifiedTradeAccountingAccount* ReceivableSpecifiedTradeAccountingAccount* PurchaseSpecifiedTradeAccountingAccount* SalesSpecifiedTradeAccountingAccount* SpecifiedTradeSettlementFinancialCard* SpecifiedAdvancePayment* UltimatePayeeTradeParty",
);
sequence(
  "SpecifiedLineTradeSettlement",
  "PaymentReference* InvoiceIssuerReference TotalAdjustmentAmount DiscountIndicator ApplicableTradeTax* BillingSpecifiedPeriod SpecifiedTradeAllowanceCharge* SubtotalCalculatedTradeTax* SpecifiedLogisticsServiceCharge* SpecifiedTradePaymentTerms* SpecifiedTradeSettlementLineMonetarySummation SpecifiedFinancialAdjustment* InvoiceReferencedDocument AdditionalReferencedDocument* PayableSpecifiedTradeAccountingAccount* ReceivableSpecifiedTradeAccountingAccount* PurchaseSpecifiedTradeAccountingAccount* SalesSpecifiedTradeAccountingAccount* SpecifiedTradeSettlementFinancialCard",
);
sequence(
  "ApplicableHeaderTradeDelivery",
  "RelatedSupplyChainConsignment ShipToTradeParty UltimateShipToTradeParty ShipFromTradeParty ActualDespatchSupplyChainEvent ActualPickUpSupplyChainEvent ActualDeliverySupplyChainEvent ActualReceiptSupplyChainEvent AdditionalReferencedDocument* DespatchAdviceReferencedDocument ReceivingAdviceReferencedDocument DeliveryNoteReferencedDocument ConsumptionReportReferencedDocument PreviousDeliverySupplyChainEvent* PackingListReferencedDocument",
);

export function sequenceError(parent: XmlElement): XmlElement | undefined {
  const fields = sequences.get(parent.local);
  if (!fields) return;
  let previous = -1;
  for (const child of parent.children) {
    const field = fields.get(child.local);
    if (
      !field ||
      child.namespace !== CII_NAMESPACES.ram ||
      field.index < previous ||
      (field.index === previous && !field.repeat)
    )
      return child;
    previous = field.index;
  }
}
