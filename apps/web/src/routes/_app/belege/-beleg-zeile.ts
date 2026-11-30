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
 * Satz für eine weitere Betragszeile: der erste ohne Zeile, in der Folge 19 %, 7 %, 0 %; `undefined`, wenn jeder Satz eine
 * Zeile hat. Bei § 13b und innergemeinschaftlichem Erwerb gibt es keine 0 % (die Auswahl in der Zeile bietet sie nicht an).
 */
export function freierSatz(rows: { taxRate: Rate }[], reverseCharge: boolean): Rate | undefined {
  const vergeben = new Set(rows.map((r) => r.taxRate));
  const saetze: Rate[] = reverseCharge ? [1900, 700] : [1900, 700, 0];
  return saetze.find((satz) => !vergeben.has(satz));
}
