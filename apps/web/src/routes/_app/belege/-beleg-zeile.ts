import { germanDay, istEigenerSatz, steuersatzVorgaben } from "@haben/core";
import type { Betragszeile, BetragsSatz } from "../../../lib/betragszeile.ts";

// Betragszeile des Belegformulars

export type Rate = BetragsSatz;

export interface AmountState extends Betragszeile {
  vorsteuerAnteil: string;
}

let nextKey = 1;

/** Schlüssel für eine neue Betragszeile */
export function nextRowKey() {
  return nextKey++;
}

/**
 * Vorgaben einer Betragszeile am Tag der Leistung (#696: 16 % und 5 % im 2. Halbjahr 2020, sonst 19 % und 7 %); bei § 13b
 * und innergemeinschaftlichem Erwerb gibt es keine 0 %
 */
export function saetze(reverseCharge: boolean, datum = germanDay(new Date())): Rate[] {
  return steuersatzVorgaben(datum, reverseCharge).map((zeile) => zeile.satz);
}

/** Satz, mit dem „+ Steuersatz“ eine Zeile anlegt; `eigener`: Die Zeile ist für einen eigenen Satz da und beginnt beim Regelsatz */
export interface NeueZeile {
  satz: Rate;
  eigener: boolean;
}

/**
 * Satz für eine weitere Betragszeile (#2233, #696): die erste Vorgabe ohne Zeile; hat jede Vorgabe eine, eine Zeile für
 * einen eigenen Satz, solange es noch keinen gibt und einer gehen kann (Euro, kein § 13b). Sie beginnt beim Regelsatz,
 * das Feld bekommt den Fokus für den getippten Satz. `undefined`, wenn keine Zeile mehr dazukommen kann.
 */
export function freierSatz(rows: { taxRate: Rate }[], beleg: { reverseCharge: boolean; foreign: boolean; datum: string }): NeueZeile | undefined {
  const vergeben = new Set(rows.map((r) => r.taxRate));
  const vorgaben = saetze(beleg.reverseCharge, beleg.datum);
  const frei = vorgaben.find((satz) => !vergeben.has(satz));
  if (frei !== undefined) return { satz: frei, eigener: false };
  if (beleg.reverseCharge || beleg.foreign || rows.some((r) => istEigenerSatz(r.taxRate, beleg.datum))) return undefined;
  return { satz: vorgaben[0]!, eigener: true };
}
