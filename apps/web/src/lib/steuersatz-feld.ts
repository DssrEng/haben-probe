import {
  EIGENER_SATZ_LABEL,
  EIGENER_SATZ_MAX,
  formatSteuersatz,
  germanDay,
  leistungsdatum,
  istEigenerSatz,
  parsePercent,
  parseSteuersatz,
  steuersatzVorgaben,
  type SteuersatzArt,
  type SteuersatzGueltigkeit,
  type BasisPoints,
} from "@haben/core";

/*
 * Logik des Steuersatz-Felds am Eingangsbeleg (#696), ohne React: welche Zeilen die Liste beim Tippen zeigt und was das
 * Verlassen des Felds übernimmt. Das Feld selbst ist components/SteuersatzFeld.tsx.
 */

/** Eine Zeile der Liste: eine Vorgabe, ein eigener Satz des Belegs oder der getippte eigene Satz (immer zuletzt) */
export interface SatzZeile {
  rate: BasisPoints;
  /** Zweite Zeile: „Regelsatz“, „Eigener Satz, § 24 UStG“ … */
  meta: string;
  /** Der getippte Satz, den es noch nicht gibt */
  neu: boolean;
}

const ART: Record<SteuersatzArt, string> = { regel: "Regelsatz", ermaessigt: "Ermäßigt", null: "Ohne Umsatzsteuer" };

/** Zweite Zeile einer Vorgabe; ein Satz mit begrenzter Gültigkeit nennt sie, „Regelsatz 01.07.–31.12.2020“ */
function metaDerVorgabe(zeile: SteuersatzGueltigkeit): string {
  if (!zeile.von || !zeile.bis) return ART[zeile.art];
  const tag = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
  return `${ART[zeile.art]} ${tag(zeile.von)}–${tag(zeile.bis)}${zeile.bis.slice(0, 4)}`;
}

/** Was das Feld zeigt: „19 %“, „7,8 %“ */
export const satzText = (rate: BasisPoints) => formatSteuersatz(rate);

/** Die Zahl ohne Prozentzeichen, mit Komma: 780 → „7,8“; daran misst sich die Eingabe */
const zahl = (rate: BasisPoints) => satzText(rate).replace(/\s*%$/, "");

/** Eingabe ohne Prozentzeichen und Rand, ein Punkt als Komma */
const anfrage = (text: string) =>
  text
    .replace(/\s*%\s*$/, "")
    .trim()
    .replace(".", ",");

/**
 * Die Sätze, aus denen das Feld wählt: die Vorgaben, die am Tag der Leistung galten (ohne 0 % bei § 13b), und die eigenen
 * Sätze, die der Beleg schon hat, etwa in der Aufteilung. Ein eigener Satz trägt sein Kennzeichen als zweite Zeile.
 */
export function satzVorgaben(optionen: { datum: string; ohneNull?: boolean; weitere?: readonly BasisPoints[] }): SatzZeile[] {
  // ohneNull: § 13b und Erwerb, dort 19 % und 7 % unabhängig vom Datum (steuersatzVorgaben)
  const vorgaben = steuersatzVorgaben(optionen.datum, optionen.ohneNull);
  // Ein ungültiger Satz über 25 % steht nur im Feld, nicht als Eintrag der Liste
  const weitere = [...new Set(optionen.weitere ?? [])]
    .filter((rate) => istEigenerSatz(rate, optionen.datum, optionen.ohneNull) && rate <= EIGENER_SATZ_MAX)
    .sort((a, b) => b - a);
  return [
    ...vorgaben.map((zeile) => ({ rate: zeile.satz, meta: metaDerVorgabe(zeile), neu: false })),
    ...weitere.map((rate) => ({ rate, meta: EIGENER_SATZ_LABEL, neu: false })),
  ];
}

/**
 * Zeilen der offenen Liste. Ohne Eingabe seit dem Öffnen alle Sätze; nach dem Tippen erst die Sätze, deren Zahl mit der
 * Eingabe beginnt („1“ → 19 %), dann der getippte als eigener Satz, wenn es ihn noch nicht gibt (`eigenerSatz`).
 */
export function satzZeilen(text: string, vorgaben: readonly SatzZeile[], getippt: boolean, eigenerSatz: boolean): SatzZeile[] {
  const eingabe = anfrage(text);
  if (!getippt || eingabe === "") return [...vorgaben];
  const treffer = vorgaben.filter((zeile) => zahl(zeile.rate).startsWith(eingabe));
  const gelesen = parseSteuersatz(text);
  if (!eigenerSatz || !("satz" in gelesen) || gelesen.satz === 0) return treffer;
  if (vorgaben.some((zeile) => zeile.rate === gelesen.satz)) return treffer;
  return [...treffer, { rate: gelesen.satz, meta: "als eigenen Satz verwenden", neu: true }];
}

export type Verlassen = { satz: BasisPoints } | { zurueck: true };

/**
 * Was das Verlassen des Felds übernimmt, ohne eine Zeile zu wählen: nur, was eindeutig ist. Genau eine Vorgabe („7“ →
 * 7 %) oder ein eigener Satz, zu dem keine Vorgabe passt („7,8“, „16“), gilt. Alles andere springt still auf den vorigen
 * Satz zurück, wie in den übrigen Auswahlfeldern: leer, unverändert, nicht lesbar, über 25 % oder mehrdeutig („1“: 19 %
 * oder 1 %?). So nimmt das Feld nie still „1 %“, und es zählt keine Sätze in einer Meldung auf. Ein Satz über 25 % bleibt
 * dagegen stehen: Er ist eindeutig gemeint, aber ungültig, und das Feld zeigt ihn rot (satzFeldFehler), damit der Beleg
 * so nicht gebucht wird (Vorgabe des Maintainers).
 */
export function satzBeimVerlassen(text: string, vorgaben: readonly SatzZeile[], aktuell: BasisPoints | null, eigenerSatz: boolean): Verlassen {
  const roh = parsePercent(text);
  if (roh !== null && roh > EIGENER_SATZ_MAX) return { satz: roh };
  const gelesen = parseSteuersatz(text);
  if (!("satz" in gelesen)) return { zurueck: true };
  if (aktuell !== null && text.trim() === satzText(aktuell)) return { zurueck: true };
  if (vorgaben.some((zeile) => zeile.rate === gelesen.satz)) return { satz: gelesen.satz };
  const zeilen = satzZeilen(text, vorgaben, true, eigenerSatz);
  return zeilen.length === 1 && zeilen[0]!.rate === gelesen.satz ? { satz: gelesen.satz } : { zurueck: true };
}

/** Fehler am Feld: ein Satz über 25 % ist ungültig und bleibt rot stehen, bis er geändert wird */
export const satzFeldFehler = (rate: BasisPoints): string | null => (rate > EIGENER_SATZ_MAX ? "Höchstens 25 %." : null);

/**
 * Tag, nach dem sich die Vorgaben richten (#696): der Tag der Leistung (§ 27 Abs. 1 UStG), also Ende oder Anfang des
 * Leistungszeitraums, sonst das Belegdatum, ohne Datum heute. Wie satzDatum am Server (buchungsreife.ts).
 */
export const satzDatum = (f: { documentDate: string; serviceFrom: string; serviceTo: string }): string =>
  leistungsdatum({ belegdatum: f.documentDate || germanDay(new Date()), leistungVon: f.serviceFrom || null, leistungBis: f.serviceTo || null });

/**
 * Gilt die Bestätigung § 24 noch? Sie gehört dem Satz, für den der Haken gesetzt wurde (#696). Ist der eigene Satz danach
 * ein anderer, etwa 20 % statt 7,8 %, oder ändert eine neue Auslesung oder ein anderes Datum ihn, braucht es einen neuen Haken.
 */
export function durchschnittssatzBestaetigt(bestaetigt: BasisPoints | null, rates: readonly BasisPoints[], datum: string): boolean {
  const eigene = rates.filter((rate) => istEigenerSatz(rate, datum));
  return bestaetigt !== null && eigene.length > 0 && eigene.every((rate) => rate === bestaetigt);
}

/** Für welchen Satz ein gespeicherter Beleg bestätigt ist: sein eigener Satz am Tag der Leistung, sonst keiner */
export function bestaetigterSatzBeimLaden(averageTaxRateApplies: boolean, rates: readonly BasisPoints[], datum: string): BasisPoints | null {
  if (!averageTaxRateApplies) return null;
  return rates.find((rate) => istEigenerSatz(rate, datum)) ?? null;
}

/**
 * Sätze, deren Vorsteuer in der Summenzeile auf die Bestätigung § 24 wartet (#696): eigene Sätze am Tag der Leistung mit
 * abziehbarem Teil, ohne § 13b, solange der Haken fehlt. Ein gebuchter Beleg wartet nicht mehr: Seine Vorsteuer steht so im
 * Journal, wie sie gebucht wurde, auch wenn er vor diesem Update mit einem Satz gebucht wurde, der heute als eigener gilt.
 */
export function ausstehendeSaetze(beleg: {
  gebucht: boolean;
  bestaetigt: boolean;
  reverseCharge: boolean;
  datum: string;
  zeilen: readonly { taxRate: BasisPoints; abziehbar: boolean }[];
}): BasisPoints[] {
  if (beleg.gebucht || beleg.bestaetigt || beleg.reverseCharge) return [];
  return beleg.zeilen.filter((zeile) => zeile.abziehbar && istEigenerSatz(zeile.taxRate, beleg.datum)).map((zeile) => zeile.taxRate);
}
