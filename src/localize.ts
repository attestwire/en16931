import { additional } from "./translations.js";
import type { TeachingError } from "./types.js";

/** Opt-in, offline display guidance. Validation and its default diagnostics stay unchanged. */
export const FINDING_LANGUAGES = Object.freeze(["en", "de", "fr", "nl", "it", "es", "pl", "sv", "da", "fi", "et", "lv", "lt", "cs", "sk", "sl", "hu", "hr", "bg", "pt", "ro", "el", "mt", "ga"] as const);
export type FindingLanguage = typeof FINDING_LANGUAGES[number];
type Text = Pick<TeachingError, "fix" | "shortMessage"> & {message?: string};
type Source = {rule:string} & Text;
type Localized<T extends Source> = Omit<T, keyof Text> & Text & (T extends {message:string} ? {message:string} : unknown) &
  { language: FindingLanguage; translated: boolean; original?: Text };

// The first six translations share action templates. Additional pairs live in translations.ts. The English diagnostic
// remains the authority for syntax, examples and condition-specific details.
type Row = readonly [string,string,string,string,string,string];
const actions = {
  profile: [
    "Wählen Sie beim Export die vom Käufer verlangte Spezifikation und prüfen Sie die neue Datei.",
    "Sélectionnez la spécification demandée par l’acheteur lors de l’export et vérifiez le nouveau fichier.",
    "Kies bij de export de specificatie die de koper vraagt en controleer het nieuwe bestand.",
    "Seleziona la specifica richiesta dall’acquirente durante l’esportazione e verifica il nuovo file.",
    "Selecciona la especificación que pide el comprador al exportar y comprueba el nuevo archivo.",
    "Przy eksporcie wybierz specyfikację wymaganą przez nabywcę i sprawdź nowy plik.",
  ],
  source: [
    "Prüfen Sie die Angabe anhand des Originalbelegs. Korrigieren Sie sie und prüfen Sie den neuen Export.",
    "Comparez la valeur au document d’origine. Corrigez-la et vérifiez le nouvel export.",
    "Vergelijk de waarde met het oorspronkelijke document. Corrigeer deze en controleer de nieuwe export.",
    "Verifica il dato sul documento originale. Correggilo e controlla la nuova esportazione.",
    "Contrasta el dato con el documento original. Corrígelo y comprueba la nueva exportación.",
    "Porównaj dane z dokumentem źródłowym. Popraw je i sprawdź ponownie wyeksportowany plik.",
  ],
  buyer: [
    "Fragen Sie den Käufer nach der richtigen Angabe. Speichern Sie sie und prüfen Sie den neuen Export.",
    "Demandez la valeur exacte à l’acheteur. Enregistrez-la et vérifiez le nouvel export.",
    "Vraag de koper om de juiste gegevens. Sla ze op en controleer de nieuwe export.",
    "Chiedi il dato corretto all’acquirente. Salvalo e controlla la nuova esportazione.",
    "Pide el dato correcto al comprador. Guárdalo y comprueba la nueva exportación.",
    "Poproś nabywcę o prawidłowe dane. Zapisz je i sprawdź ponownie wyeksportowany plik.",
  ],
  seller: [
    "Prüfen Sie die Verkäuferdaten im Rechnungsprogramm. Ergänzen Sie die fehlenden Angaben und prüfen Sie den neuen Export.",
    "Vérifiez la fiche du vendeur dans votre logiciel de facturation. Complétez-la et vérifiez le nouvel export.",
    "Controleer de verkopersgegevens in uw factuurprogramma. Vul ze aan en controleer de nieuwe export.",
    "Verifica i dati del venditore nel programma di fatturazione. Completali e controlla la nuova esportazione.",
    "Revisa la ficha del vendedor en tu programa de facturación. Complétala y comprueba la nueva exportación.",
    "Sprawdź dane sprzedawcy w programie do faktur. Uzupełnij je i sprawdź ponownie wyeksportowany plik.",
  ],
  total: [
    "Prüfen Sie zuerst die Ausgangsbeträge. Korrigieren Sie die Ursache im Rechnungsprogramm und prüfen Sie den neuen Export.",
    "Vérifiez d’abord les montants de départ. Corrigez la cause dans le logiciel de facturation et vérifiez le nouvel export.",
    "Controleer eerst de oorspronkelijke bedragen. Herstel de oorzaak in uw factuurprogramma en controleer de nieuwe export.",
    "Verifica prima gli importi di partenza. Correggi la causa nel programma di fatturazione e controlla la nuova esportazione.",
    "Revisa primero los importes originales. Corrige la causa en el programa de facturación y comprueba la nueva exportación.",
    "Najpierw sprawdź kwoty źródłowe. Usuń przyczynę w programie do faktur i sprawdź ponownie wyeksportowany plik.",
  ],
  payment: [
    "Übernehmen Sie die bestätigten Zahlungsangaben in die Rechnung und prüfen Sie den neuen Export.",
    "Renseignez les données de paiement confirmées dans la facture et vérifiez le nouvel export.",
    "Vul de bevestigde betaalgegevens in op de factuur en controleer de nieuwe export.",
    "Inserisci in fattura i dati di pagamento confermati e controlla il nuovo file esportato.",
    "Introduce los datos de pago confirmados en la factura y comprueba el nuevo archivo exportado.",
    "Wpisz na fakturze potwierdzone dane do płatności i sprawdź nowy wyeksportowany plik.",
  ],
  xml: [
    "Prüfen Sie Position und Pflichtangaben des Elements in der Exportvorlage. Exportieren und prüfen Sie die Datei erneut.",
    "Vérifiez la position et les données obligatoires de l’élément dans le modèle d’export. Exportez et vérifiez à nouveau.",
    "Controleer de plaats en verplichte gegevens van het element in het exportsjabloon. Exporteer en controleer opnieuw.",
    "Controlla la posizione e i dati obbligatori dell’elemento nel modello di esportazione. Esporta e verifica di nuovo.",
    "Comprueba la posición y los datos obligatorios del elemento en la plantilla de exportación. Exporta y verifica de nuevo.",
    "Sprawdź położenie i wymagane dane elementu w szablonie eksportu. Ponownie wyeksportuj i sprawdź plik.",
  ],
} satisfies Record<string,Row>;

type Action = keyof typeof actions;
const catalog = new Map<string, { action:Action; text:Row }>();
function add(ids:string, action:Action, ...text:Row) {
  for (const id of ids.split(" ")) {
    if (catalog.has(id)) throw Error("Duplicate rule in finding catalog");
    catalog.set(id,{ action,text });
  }
}
add("BR-01","profile","Die Spezifikationskennung (BT-24, in UBL CustomizationID) fehlt.","L’identifiant de la spécification (BT-24, CustomizationID en UBL) manque.","De specificatiecode (BT-24, in UBL CustomizationID) ontbreekt.","Manca l’identificativo della specifica (BT-24, CustomizationID in UBL).","Falta el identificador de la especificación (BT-24, CustomizationID en UBL).","Brakuje identyfikatora specyfikacji (BT-24, w UBL CustomizationID).");
add("BR-02","source","Die Rechnungsnummer fehlt.","Il manque le numéro de facture.","Het factuurnummer ontbreekt.","Manca il numero della fattura.","Falta el número de factura.","Brakuje numeru faktury.");
add("BR-03","source","Das Rechnungsdatum fehlt oder ist ungültig.","La date de facturation manque ou est incorrecte.","De factuurdatum ontbreekt of is ongeldig.","La data della fattura manca o non è valida.","Falta la fecha de factura o no es válida.","Brak daty wystawienia faktury lub data jest nieprawidłowa.");
add("BR-04","source","Prüfen Sie den Code für die Dokumentart.","Vérifiez le code du type de document.","Controleer de code voor het documenttype.","Controlla il codice del tipo di documento.","Comprueba el código del tipo de documento.","Sprawdź kod rodzaju dokumentu.");
add("BR-05 BR-CL-04","source","Wählen Sie einen gültigen Währungscode aus der Liste ISO 4217 (drei Buchstaben in Großschreibung).","Choisissez un code de devise dans la liste ISO 4217 (trois lettres majuscules).","Kies een valutacode uit de ISO 4217-lijst (drie hoofdletters).","Scegli un codice valuta dall’elenco ISO 4217 (tre lettere maiuscole).","Elige un código de moneda de la lista ISO 4217 (tres letras mayúsculas).","Wybierz kod waluty z wykazu ISO 4217 (trzy wielkie litery).");
add("BR-06","seller","Der Name des Verkäufers fehlt.","Le nom du vendeur manque.","De naam van de verkoper ontbreekt.","Manca il nome del venditore.","Falta el nombre del vendedor.","Brakuje nazwy sprzedawcy.");
add("BR-07","buyer","Der Name des Käufers fehlt.","Le nom de l’acheteur manque.","De naam van de koper ontbreekt.","Manca il nome dell’acquirente.","Falta el nombre del comprador.","Brakuje nazwy nabywcy.");
add("BR-08","seller","Die Postanschrift des Verkäufers fehlt.","L’adresse postale du vendeur manque.","Het postadres van de verkoper ontbreekt.","Manca l’indirizzo postale del venditore.","Falta la dirección postal del vendedor.","Brakuje adresu sprzedawcy.");
add("BR-10","buyer","Die Postanschrift des Käufers fehlt.","L’adresse postale de l’acheteur manque.","Het postadres van de koper ontbreekt.","Manca l’indirizzo postale dell’acquirente.","Falta la dirección postal del comprador.","Brakuje adresu nabywcy.");
add("BR-09 BR-11 BR-CL-14","source","Wählen Sie einen gültigen Ländercode aus der Liste ISO 3166-1 alpha-2 (zwei Buchstaben in Großschreibung).","Choisissez un code pays dans la liste ISO 3166-1 alpha-2 (deux lettres majuscules).","Kies een landcode uit de ISO 3166-1 alpha-2-lijst (twee hoofdletters).","Scegli un codice paese dall’elenco ISO 3166-1 alpha-2 (due lettere maiuscole).","Elige un código de país de la lista ISO 3166-1 alpha-2 (dos letras mayúsculas).","Wybierz kod kraju z wykazu ISO 3166-1 alpha-2 (dwie wielkie litery).");
add("BR-12 BR-CO-10","total","Prüfen Sie die Summe der Nettobeträge aller Positionen.","Vérifiez la somme des montants nets des lignes.","Controleer de som van de nettoregelbedragen.","Verifica la somma degli importi netti delle righe.","Comprueba la suma de los importes netos de las líneas.","Sprawdź sumę kwot netto pozycji.");
add("BR-13 BR-CO-13","total","Prüfen Sie den Nettobetrag nach Zu- und Abschlägen.","Vérifiez le total hors taxes après frais et remises.","Controleer het totaal exclusief btw na toeslagen en kortingen.","Verifica il totale al netto dell’IVA dopo spese e sconti.","Comprueba el total sin IVA tras recargos y descuentos.","Sprawdź sumę netto po doliczeniu opłat i odjęciu rabatów.");
add("BR-14 BR-CO-15","total","Prüfen Sie den Gesamtbetrag einschließlich Umsatzsteuer.","Vérifiez le total TTC.","Controleer het totaal inclusief btw.","Verifica il totale IVA inclusa.","Comprueba el total con IVA.","Sprawdź kwotę brutto z VAT.");
add("BR-15 BR-CO-16","total","Prüfen Sie den Zahlbetrag nach Vorauszahlungen und Rundung.","Vérifiez le montant à payer après acomptes et arrondi.","Controleer het te betalen bedrag na vooruitbetalingen en afronding.","Verifica il saldo da pagare dopo anticipi e arrotondamenti.","Comprueba el saldo pendiente tras anticipos y redondeo.","Sprawdź kwotę do zapłaty po uwzględnieniu zaliczek i zaokrąglenia.");
add("BR-16","source","Die Rechnung braucht mindestens eine Position.","La facture doit contenir au moins une ligne.","De factuur moet minstens één regel bevatten.","La fattura deve contenere almeno una riga.","La factura debe incluir al menos una línea.","Faktura musi zawierać co najmniej jedną pozycję.");
add("BR-CO-14","total","Addieren Sie die Steuerbeträge der einzelnen Kategorien und vergleichen Sie die Summe mit der gesamten Umsatzsteuer der Rechnung.","Additionnez les montants de TVA par catégorie et comparez la somme au total de TVA de la facture.","Tel de btw-bedragen per categorie op en vergelijk de som met het totale btw-bedrag op de factuur.","Somma gli importi IVA per categoria e confronta la somma con il totale IVA della fattura.","Suma los importes del IVA por categoría y compara la suma con el IVA total de la factura.","Zsumuj kwoty VAT z poszczególnych kategorii i porównaj wynik z całkowitą kwotą VAT na fakturze.");
add("BR-CO-17 BR-S-09","total","Prüfen Sie die Steuerbeträge je Umsatzsteuerkategorie.","Vérifiez les montants de TVA par catégorie.","Controleer de btw-bedragen per categorie.","Verifica gli importi IVA per categoria.","Comprueba los importes del IVA por categoría.","Sprawdź kwoty VAT według kategorii.");
add("BR-S-08","total","Prüfen Sie die Bemessungsgrundlage je Steuersatz.","Vérifiez la base imposable par taux de TVA.","Controleer de belastinggrondslag per btw-tarief.","Verifica l’imponibile per aliquota IVA.","Comprueba la base imponible por tipo de IVA.","Sprawdź podstawę opodatkowania według stawek VAT.");
add("BR-DE-15","buyer","Die Käuferreferenz fehlt. Sie hilft dem Käufer, die Rechnung zuzuordnen.","La référence de l’acheteur manque. Elle lui permet de classer la facture.","De kopersreferentie ontbreekt. De koper heeft die nodig om de factuur te verwerken.","Manca il riferimento dell’acquirente. Gli serve per registrare la fattura.","Falta la referencia del comprador. La necesita para tramitar la factura.","Brakuje referencji nabywcy. Jest potrzebna do przypisania faktury.");
add("PEPPOL-EN16931-R003","buyer","Die Käuferreferenz oder die Bestellnummer muss angegeben sein.","Indiquez la référence de l’acheteur ou le numéro de commande.","Vermeld de kopersreferentie of het bestelnummer.","Indica il riferimento dell’acquirente o il numero d’ordine.","Indica la referencia del comprador o el número de pedido.","Podaj referencję nabywcy lub numer zamówienia.");
add("PEPPOL-EN16931-R010 BR-63","buyer","Prüfen Sie die elektronische Adresse des Käufers und das Kennungsschema für die Zustellung.","Vérifiez l’adresse électronique de l’acheteur et son schéma d’identification pour la livraison de la facture.","Controleer het elektronische adres van de koper en het identificatieschema voor de bezorging.","Verifica l’indirizzo elettronico dell’acquirente e lo schema di identificazione per il recapito.","Comprueba la dirección electrónica del comprador y su esquema de identificación para la entrega.","Sprawdź adres elektroniczny nabywcy i schemat identyfikacji do doręczenia faktury.");
add("PEPPOL-EN16931-R020 BR-62","seller","Prüfen Sie die elektronische Adresse des Verkäufers und das Kennungsschema.","Vérifiez l’adresse électronique du vendeur et son schéma d’identification.","Controleer het elektronische adres en het identificatieschema van de verkoper.","Verifica l’indirizzo elettronico del venditore e lo schema di identificazione.","Comprueba la dirección electrónica del vendedor y su esquema de identificación.","Sprawdź adres elektroniczny sprzedawcy i schemat identyfikacji.");
add("BR-DE-1 DE-R-001","payment","Die Zahlungsanweisungen fehlen.","Les instructions de paiement manquent.","De betaalinstructies ontbreken.","Mancano le istruzioni di pagamento.","Faltan las instrucciones de pago.","Brakuje instrukcji płatności.");
add("BR-DE-19","payment","Die IBAN für die SEPA-Überweisung ist ungültig.","L’IBAN du virement SEPA est invalide.","De IBAN voor de SEPA-overschrijving is ongeldig.","L’IBAN per il bonifico SEPA non è valido.","El IBAN de la transferencia SEPA no es válido.","IBAN do przelewu SEPA jest nieprawidłowy.");
add("BR-61 DE-R-023-1 CII-SR-470","payment","Prüfen Sie das Empfängerkonto für die Überweisung.","Vérifiez le compte du bénéficiaire du virement.","Controleer het rekeningnummer van de begunstigde.","Verifica il conto del beneficiario del bonifico.","Comprueba la cuenta del beneficiario de la transferencia.","Sprawdź rachunek odbiorcy przelewu.");
add("BR-DE-2 BR-DE-5 BR-DE-6 BR-DE-7","seller","Prüfen Sie Name, Telefon und E-Mail der zuständigen Person oder Abteilung beim Verkäufer.","Vérifiez le nom, le téléphone et l’adresse e-mail de la personne ou du service à contacter chez le vendeur.","Controleer de naam, het telefoonnummer en het e-mailadres van de contactpersoon of afdeling bij de verkoper.","Verifica nome, telefono ed e-mail della persona o dell’ufficio da contattare presso il venditore.","Comprueba el nombre, el teléfono y el correo de la persona o del departamento de contacto del vendedor.","Sprawdź nazwę działu lub imię i nazwisko osoby do kontaktu u sprzedawcy oraz telefon i adres e-mail.");
add("BR-DE-3 BR-DE-4 IT-R-003 IT-R-004","seller","Prüfen Sie Ort und Postleitzahl des Verkäufers.","Vérifiez la ville et le code postal du vendeur.","Controleer plaats en postcode van de verkoper.","Verifica comune e CAP del venditore.","Comprueba la localidad y el código postal del vendedor.","Sprawdź miejscowość i kod pocztowy sprzedawcy.");
add("BR-DE-8 BR-DE-9","buyer","Prüfen Sie Ort und Postleitzahl des Käufers.","Vérifiez la ville et le code postal de l’acheteur.","Controleer plaats en postcode van de koper.","Verifica comune e CAP dell’acquirente.","Comprueba la localidad y el código postal del comprador.","Sprawdź miejscowość i kod pocztowy nabywcy.");
add("BR-DE-10 BR-DE-11","source","Prüfen Sie Ort und Postleitzahl der Lieferanschrift.","Vérifiez la ville et le code postal de livraison.","Controleer plaats en postcode van het afleveradres.","Verifica comune e CAP dell’indirizzo di consegna.","Comprueba la localidad y el código postal de entrega.","Sprawdź miejscowość i kod pocztowy adresu dostawy.");
add("BR-DE-TMP-32","source","Prüfen Sie das Lieferdatum oder den Leistungszeitraum.","Vérifiez la date de livraison ou la période de prestation.","Controleer de leverdatum of de dienstperiode.","Verifica la data di consegna o il periodo di servizio.","Comprueba la fecha de entrega o el período del servicio.","Sprawdź datę dostawy lub okres świadczenia usługi.");
add("ATW-XSD-CII-SEQUENCE ATW-XSD-UBL-STRUCTURE","xml","Der XML-Aufbau entspricht nicht dem Schema.","La structure XML ne correspond pas au schéma.","De XML-structuur wijkt af van het schema.","La struttura XML non rispetta lo schema.","La estructura XML no coincide con el esquema.","Struktura XML nie jest zgodna ze schematem.");
add("ATW-DATE-NOT-A-CALENDAR-DATE","source","Prüfen Sie das markierte Datum und sein Format.","Vérifiez la date signalée et son format.","Controleer de gemarkeerde datum en de schrijfwijze ervan.","Verifica la data segnalata e il suo formato.","Comprueba la fecha indicada y su formato.","Sprawdź wskazaną datę i jej format.");

const monthDays:readonly string[] = [
  "Anzahl der Tage im Monat", "Nombre de jours du mois", "Aantal dagen in de maand",
  "Giorni del mese", "Días del mes", "Liczba dni w miesiącu",
  "Antal dagar i månaden", "Antal dage i måneden", "Päivien määrä kuukaudessa", "Päevade arv kuus", "Dienu skaits mēnesī", "Dienų skaičius per mėnesį", "Počet dní v měsíci", "Počet dní v mesiaci", "Število dni v mesecu", "A hónap napjainak száma", "Broj dana u mjesecu", "Брой дни в месеца", "Dias no mês de", "Numărul de zile din luna", "Ημέρες του μήνα", "Għadd ta’ jiem fix-xahar", "Líon na laethanta sa mhí",
];
const months = "January February March April May June July August September October November December".split(" ");
function calendarDetail(short:string | undefined, index:number) {
  const match = /^([A-Za-z]{3,9}) (\d{4}) has only (28|29|30|31) days\./.exec(short ?? "");
  if (!match) return "";
  const month = months.indexOf(match[1]!) + 1;
  if (!month) return "";
  return ` ${monthDays[index]} ${String(month).padStart(2,"0")}/${match[2]}: ${match[3]}.`;
}

/**
 * Localize an English engine finding for display. Exact IDs, amounts and
 * source locations stay unchanged. Keep the original available for details.
 * For a shorter response, pass only the rule and the English fix.
 * Unsupported languages or rules return the English text unchanged.
 */
export function localizeFinding<T extends Source>(finding:T, locale = "en"): Localized<T> {
  const base = typeof locale === "string" && locale.length <= 64 && /^[a-z]{2}(?:-[a-z0-9]{1,8})*$/i.test(locale)
    ? locale.slice(0,2).toLowerCase() : "en";
  const index = FINDING_LANGUAGES.findIndex(lang => lang === base) - 1;
  const entry = catalog.get(finding.rule);
  // Switching a rendered finding must always start from its original diagnostic.
  const {original: prior, translated, language: _language, ...withoutMetadata} =
    finding as Source & {original?: Text; translated?: boolean; language?: string};
  const {message,fix,shortMessage,...fields} = translated && prior && typeof prior.fix === "string"
    ? {...withoutMetadata, message:prior.message, fix:prior.fix, shortMessage:prior.shortMessage}
    : withoutMetadata;
  const original = {fix,...(message !== undefined ? {message} : {}),...(shortMessage !== undefined ? {shortMessage} : {})};
  if (!entry || index < 0) return {...fields,...original,language:"en",translated:false} as Localized<T>;
  const pair = additional[FINDING_LANGUAGES[index+1]!]?.[finding.rule];
  const summary = (pair?.[0] ?? entry.text[index]!) + (finding.rule === "ATW-DATE-NOT-A-CALENDAR-DATE" ? calendarDetail(shortMessage,index) : "");
  // Keep UBL date syntax out of CII and minimal MCP findings.
  const dateFormat = (finding.rule === "BR-03" || finding.rule === "ATW-DATE-NOT-A-CALENDAR-DATE")
    ? (fix.includes("YYYYMMDD") ? " (YYYYMMDD, 102)" : fix.includes("YYYY-MM-DD") ? " (YYYY-MM-DD)" : "")
    : "";
  const step = (pair?.[1] ?? actions[entry.action][index]!) + dateFormat;
  return {
    ...fields, language:FINDING_LANGUAGES[index+1]!, translated:true, original,
    ...(message !== undefined ? {message:summary} : {}),
    ...(shortMessage !== undefined ? {shortMessage:summary + " " + step} : {}),
    fix:message === undefined ? summary + " " + step : step,
  } as Localized<T>;
}
