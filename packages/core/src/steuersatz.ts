import type { BasisPoints } from "./money.ts";
import { formatPercent, parsePercent } from "./skonto.ts";

/*
 * Steuersatz am Eingangsbeleg (#696): die Vorgaben, die zum Leistungsdatum galten, und ein eigener Satz von 0,01 bis 25 %,
 * etwa der Durchschnittssatz eines Land- oder Forstwirts nach § 24 UStG (7,8 % seit 2025, Forstwirtschaft 5,5 %).
 * Ausgangsrechnungen, Kassenbuch, Direktbuchung, Dauerbelege und Importe bleiben vorerst bei 19, 7 und 0 % (#2171).
 */

/** Art einer Vorgabe; sie gibt der Zeile in der Auswahl ihren Namen */
export type SteuersatzArt = "regel" | "ermaessigt" | "null";

/** Eine Zeile der Tabelle: Satz mit Gültigkeit nach dem Tag der Leistung, `von` und `bis` jeweils einschließlich */
export interface SteuersatzGueltigkeit {
  art: SteuersatzArt;
  satz: BasisPoints;
  /** Erster Tag, ISO; null ohne Anfang */
  von: string | null;
  /** Letzter Tag, ISO; null ohne Ende */
  bis: string | null;
  quelle: string;
}

/**
 * Die Vorgaben mit Gültigkeit, ein Jahreswert (Skill `jahreswerte`): Maßgeblich ist der Tag, an dem die Leistung
 * ausgeführt ist (§ 27 Abs. 1 UStG), nicht das Rechnungsdatum. Sätze vor 2020 bucht in Haben niemand mehr. Sätze mit
 * Gültigkeit für Ausgangsrechnungen und Importe: #2171.
 */
export const STEUERSAETZE: readonly SteuersatzGueltigkeit[] = [
  { art: "regel", satz: 1900, von: null, bis: "2020-06-30", quelle: "§ 12 Abs. 1 UStG" },
  {
    art: "regel",
    satz: 1600,
    von: "2020-07-01",
    bis: "2020-12-31",
    quelle: "§ 28 Abs. 1 UStG (Zweites Corona-Steuerhilfegesetz vom 29.06.2020, BGBl. I S. 1512)",
  },
  { art: "regel", satz: 1900, von: "2021-01-01", bis: null, quelle: "§ 12 Abs. 1 UStG" },
  { art: "ermaessigt", satz: 700, von: null, bis: "2020-06-30", quelle: "§ 12 Abs. 2 UStG" },
  {
    art: "ermaessigt",
    satz: 500,
    von: "2020-07-01",
    bis: "2020-12-31",
    quelle: "§ 28 Abs. 2 UStG (Zweites Corona-Steuerhilfegesetz vom 29.06.2020, BGBl. I S. 1512)",
  },
  { art: "ermaessigt", satz: 700, von: "2021-01-01", bis: null, quelle: "§ 12 Abs. 2 UStG" },
  { art: "null", satz: 0, von: null, bis: null, quelle: "steuerfreie und nicht steuerbare Umsätze, Nullsatz § 12 Abs. 3 UStG" },
];

const gilt = (zeile: SteuersatzGueltigkeit, datum: string) => (zeile.von === null || zeile.von <= datum) && (zeile.bis === null || datum <= zeile.bis);

/**
 * Die Vorgaben, die am Tag der Leistung galten, in der Reihenfolge der Auswahl: Regelsatz, ermäßigt, 0 %. Bei § 13b und
 * innergemeinschaftlichem Erwerb (`selbstGeschuldet`) 19 % und 7 % unabhängig vom Datum: Die Buchung kennt dort nur sie
 * (document-posting.ts), wie vor #696; 16 % und 5 % im 2. Halbjahr 2020 dort sind #2171.
 */
export function steuersatzVorgaben(datum: string, selbstGeschuldet = false): SteuersatzGueltigkeit[] {
  if (selbstGeschuldet) return STEUERSAETZE.filter((zeile) => zeile.satz !== 0 && zeile.bis === null);
  return STEUERSAETZE.filter((zeile) => gilt(zeile, datum));
}

/** Kommt der Satz in der Tabelle vor, zu irgendeiner Zeit? Dann hat er einen eigenen Steuerschlüssel (posting.ts) */
export const istTabellensatz = (rate: BasisPoints): boolean => STEUERSAETZE.some((zeile) => zeile.satz === rate);

/** Grenzen eines eigenen Satzes in Basispunkten: 0,01 bis 25 % */
export const EIGENER_SATZ_MIN: BasisPoints = 1;
export const EIGENER_SATZ_MAX: BasisPoints = 2500;

/** Ein Satz, der am Tag der Leistung keine Vorgabe war: braucht die Bestätigung § 24; bei § 13b und Erwerb ist er gesperrt */
export function istEigenerSatz(rate: BasisPoints, datum: string, selbstGeschuldet = false): boolean {
  return !steuersatzVorgaben(datum, selbstGeschuldet).some((zeile) => zeile.satz === rate);
}

/** 1900 → „19 %“, 780 → „7,8 %“ */
export const formatSteuersatz = (rate: BasisPoints): string => formatPercent(rate);

export type SteuersatzEingabe = { leer: true } | { satz: BasisPoints } | { fehler: string };

/**
 * Getippter Satz in Basispunkten: „7,8“, „7,8 %“, „7.8“. Komma als Dezimaltrenner, höchstens zwei Nachkommastellen,
 * gelesen mit parsePercent ohne Gleitkommazahl. Ein eigener Satz liegt zwischen 0,01 und 25 %; 0 % ist eine Vorgabe.
 */
export function parseSteuersatz(text: string): SteuersatzEingabe {
  if (text.trim().replace(/\s*%$/, "") === "") return { leer: true };
  const satz = parsePercent(text);
  if (satz === null) return { fehler: "Eine Zahl wie 7,8 mit höchstens zwei Nachkommastellen." };
  if (satz > EIGENER_SATZ_MAX) return { fehler: "Höchstens 25 %." };
  return { satz };
}

/** Kennzeichen am Feld, solange ein eigener Satz gewählt ist */
export const EIGENER_SATZ_LABEL = "Eigener Satz, §\u00a024 UStG";

/** Bestätigung am Beleg, ohne die Haben einen eigenen Satz nicht als Vorsteuer bucht */
export const durchschnittssatzLabel = (rate: BasisPoints): string =>
  `${formatSteuersatz(rate)} ist der Durchschnittssatz eines Land- oder Forstwirts (§\u00a024 UStG)`;

/** Warum ein eigener Satz am Beleg nicht geht; null, wenn er gehen kann. Gleich für Formular und Server. */
export function eigenerSatzProblem(beleg: {
  rates: readonly BasisPoints[];
  /** Tag der Leistung (leistungsdatum), nach dem sich die Vorgaben richten */
  datum: string;
  averageTaxRateApplies: boolean;
  /** Vorsteuer wird gebucht (kein Kleinunternehmer, nicht ganz ohne Abzug) */
  vorsteuerAbzug: boolean;
  reverseCharge: string | null;
  currency: string;
  category?: string | null;
}): string | null {
  const eigene = beleg.rates.filter((rate) => istEigenerSatz(rate, beleg.datum, Boolean(beleg.reverseCharge)));
  if (eigene.length === 0) return null;
  if (eigene.some((r) => !Number.isInteger(r) || r < EIGENER_SATZ_MIN || r > EIGENER_SATZ_MAX)) return "Ein eigener Satz liegt zwischen 0,01 und 25 %.";
  if (eigene.length > 1) return "Höchstens ein eigener Satz je Beleg.";
  if (beleg.reverseCharge) return "Bei § 13b und innergemeinschaftlichem Erwerb gelten nur der Regelsatz und der ermäßigte Satz.";
  if (beleg.currency !== "EUR") return "Einen eigenen Satz gibt es nur bei Belegen in Euro; ausländische Umsatzsteuer ist keine Vorsteuer.";
  if (beleg.category === "einfuhrumsatzsteuer") return "Die Einfuhrumsatzsteuer steht als ein Betrag zu 0 % im Beleg.";
  if (beleg.vorsteuerAbzug && !beleg.averageTaxRateApplies)
    return `${formatSteuersatz(eigene[0]!)}: Bestätige den Durchschnittssatz nach § 24 UStG. Ausländische Umsatzsteuer ist keine Vorsteuer: dort 0 % wählen und die Steuer im Aufwand lassen.`;
  return null;
}
