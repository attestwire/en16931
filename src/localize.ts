import { guidance } from "./translations.js";
import type { TeachingError } from "./types.js";

/** Opt-in, offline display guidance. Validation and its default diagnostics stay unchanged. */
export const FINDING_LANGUAGES = Object.freeze(["en", "de", "fr", "nl", "it", "es", "pl", "sv", "da", "fi", "et", "lv", "lt", "cs", "sk", "sl", "hu", "hr", "bg", "pt", "ro", "el", "mt", "ga"] as const);
export type FindingLanguage = typeof FINDING_LANGUAGES[number];
type Text = Pick<TeachingError, "fix" | "shortMessage"> & {message?: string};
type Source = {rule:string; receiverPrecision?: boolean} & Text;
type Localized<T extends Source> = Omit<T, keyof Text> & Text & (T extends {message:string} ? {message:string} : unknown) &
  { language: FindingLanguage; translated: boolean; original?: Text };

// A receiver precision finding shares its rule ID with a real accounting
// error. Do not tell the reader to recalculate an already exact amount.
const receiverGuidance: Record<Exclude<FindingLanguage, "en">, readonly [string, string]> = {
  de: ["KoSIT kann große Beträge anders runden.", "Lassen Sie die genauen Beträge unverändert. Bitten Sie den Empfänger vor dem Versand, diese Regel zu prüfen."],
  fr: ["KoSIT peut arrondir les montants élevés différemment.", "Conservez les montants exacts. Avant l’envoi, demandez au destinataire de vérifier cette règle."],
  nl: ["KoSIT kan grote bedragen anders afronden.", "Laat de exacte bedragen staan. Vraag de ontvanger vóór verzending deze regel te controleren."],
  it: ["KoSIT può arrotondare gli importi elevati in modo diverso.", "Mantieni gli importi esatti. Prima dell’invio, chiedi al destinatario di verificare questa regola."],
  es: ["KoSIT puede redondear los importes elevados de otra manera.", "Mantenga los importes exactos. Antes del envío, pida al destinatario que compruebe esta regla."],
  pl: ["KoSIT może inaczej zaokrąglać duże kwoty.", "Zachowaj dokładne kwoty. Przed wysłaniem poproś odbiorcę o sprawdzenie tej reguły."],
  sv: ["KoSIT kan avrunda stora belopp på ett annat sätt.", "Behåll de exakta beloppen. Be mottagaren kontrollera den här regeln innan du skickar fakturan."],
  da: ["KoSIT kan afrunde store beløb anderledes.", "Behold de nøjagtige beløb. Bed modtageren kontrollere denne regel, før du sender fakturaen."],
  fi: ["KoSIT saattaa pyöristää suuret summat eri tavalla.", "Säilytä tarkat summat. Pyydä vastaanottajaa tarkistamaan tämä sääntö ennen lähettämistä."],
  et: ["KoSIT võib suuri summasid teisiti ümardada.", "Jätke täpsed summad muutmata. Enne saatmist paluge saajal seda reeglit kontrollida."],
  lv: ["KoSIT var noapaļot lielas summas citādi.", "Saglabājiet precīzās summas. Pirms nosūtīšanas lūdziet saņēmējam pārbaudīt šo noteikumu."],
  lt: ["KoSIT gali kitaip suapvalinti dideles sumas.", "Palikite tikslias sumas nepakeistas. Prieš siųsdami paprašykite gavėjo patikrinti šią taisyklę."],
  cs: ["KoSIT může velké částky zaokrouhlit jinak.", "Ponechte přesné částky beze změny. Před odesláním požádejte příjemce o kontrolu tohoto pravidla."],
  sk: ["KoSIT môže vysoké sumy zaokrúhliť inak.", "Ponechajte presné sumy bez zmeny. Pred odoslaním požiadajte príjemcu o kontrolu tohto pravidla."],
  sl: ["KoSIT lahko visoke zneske zaokroži drugače.", "Ohranite točne zneske. Pred pošiljanjem prosite prejemnika, naj preveri to pravilo."],
  hu: ["A KoSIT eltérően kerekítheti a nagy összegeket.", "Hagyja változatlanul a pontos összegeket. Küldés előtt kérje meg a címzettet, hogy ellenőrizze ezt a szabályt."],
  hr: ["KoSIT može drukčije zaokružiti velike iznose.", "Zadržite točne iznose. Prije slanja zamolite primatelja da provjeri ovo pravilo."],
  bg: ["KoSIT може да закръгли големите суми по друг начин.", "Запазете точните суми. Преди изпращане помолете получателя да провери това правило."],
  pt: ["O KoSIT pode arredondar os montantes elevados de outra forma.", "Mantenha os montantes exatos. Antes do envio, peça ao destinatário que verifique esta regra."],
  ro: ["KoSIT poate rotunji diferit sumele mari.", "Păstrați sumele exacte. Înainte de trimitere, rugați destinatarul să verifice această regulă."],
  el: ["Το KoSIT ενδέχεται να στρογγυλοποιήσει διαφορετικά τα μεγάλα ποσά.", "Διατηρήστε τα ακριβή ποσά. Πριν από την αποστολή, ζητήστε από τον παραλήπτη να ελέγξει αυτόν τον κανόνα."],
  mt: ["KoSIT jista’ jarrotonda somom kbar b’mod differenti.", "Żomm l-ammonti eżatti. Qabel tibgħat id-dokument, itlob lir-riċevitur jiċċekkja din ir-regola."],
  ga: ["D’fhéadfadh KoSIT suimeanna móra a shlánú ar bhealach eile.", "Coinnigh na suimeanna cruinne. Iarr ar an bhfaighteoir an riail seo a sheiceáil sula seolann tú an doiciméad."],
};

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
  const language = FINDING_LANGUAGES[index + 1] ?? "en";
  const pair = language === "en" ? undefined
    : finding.receiverPrecision === true ? receiverGuidance[language] : guidance(base, finding.rule);
  // Switching a rendered finding must always start from its original diagnostic.
  const {original: prior, translated, language: _language, ...withoutMetadata} =
    finding as Source & {original?: Text; translated?: boolean; language?: string};
  const {message,fix,shortMessage,...fields} = translated && prior && typeof prior.fix === "string"
    ? {...withoutMetadata, message:prior.message, fix:prior.fix, shortMessage:prior.shortMessage}
    : withoutMetadata;
  const original = {fix,...(message !== undefined ? {message} : {}),...(shortMessage !== undefined ? {shortMessage} : {})};
  if (!pair) return {...fields,...original,language:"en",translated:false} as Localized<T>;
  const summary = pair[0] + (finding.rule === "ATW-DATE-NOT-A-CALENDAR-DATE" ? calendarDetail(shortMessage,index) : "");
  // Keep UBL date syntax out of CII and minimal MCP findings.
  const dateFormat = (finding.rule === "BR-03" || finding.rule === "ATW-DATE-NOT-A-CALENDAR-DATE")
    ? (fix.includes("YYYYMMDD") ? " (YYYYMMDD, 102)" : fix.includes("YYYY-MM-DD") ? " (YYYY-MM-DD)" : "")
    : "";
  const step = pair[1] + dateFormat;
  return {
    ...fields, language:FINDING_LANGUAGES[index+1]!, translated:true, original,
    ...(message !== undefined ? {message:summary} : {}),
    ...(shortMessage !== undefined ? {shortMessage:summary + " " + step} : {}),
    fix:message === undefined ? summary + " " + step : step,
  } as Localized<T>;
}
