import { guidance } from "./translations.js";
import type { TeachingError } from "./types.js";

/** Opt-in, offline display guidance. Validation and its default diagnostics stay unchanged. */
export const FINDING_LANGUAGES = Object.freeze(["en", "de", "fr", "nl", "it", "es", "pl", "sv", "da", "fi", "et", "lv", "lt", "cs", "sk", "sl", "hu", "hr", "bg", "pt", "ro", "el", "mt", "ga"] as const);
export type FindingLanguage = typeof FINDING_LANGUAGES[number];
type Text = Pick<TeachingError, "fix" | "shortMessage"> & {message?: string};
type Source = {rule:string} & Text;
type Localized<T extends Source> = Omit<T, keyof Text> & Text & (T extends {message:string} ? {message:string} : unknown) &
  { language: FindingLanguage; translated: boolean; original?: Text };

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
  const pair = index >= 0 ? guidance(base, finding.rule) : undefined;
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
