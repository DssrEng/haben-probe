import { anteilRoh, parsePercent, prozentText, roundHalfAwayFromZero, type BasisPoints, type Prozent } from "@haben/core";

/* Anteile in Prozent, gelesen über den Leser der Prozentfelder aus @haben/core (#1222) */

export const PRIVATANTEIL_FEHLER = "Trag einen Wert von 0 bis 100 mit höchstens zwei Nachkommastellen ein.";

/**
 * Vorgabe für den Privatanteil in den Firmendaten (#1221, #2623): 0 bis 100 mit höchstens zwei Nachkommastellen, Komma wie
 * Punkt, „%“ am Ende erlaubt, leer ist 0; null, wenn die Eingabe so kein Anteil ist.
 */
export function anteilVorgabe(text: string): Prozent | null {
  const roh = anteilRoh(text);
  if (roh === "") return 0;
  const treffer = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(roh);
  if (!treffer) return null;
  const wert = Number(`${treffer[1]}.${treffer[2] ?? "0"}`);
  return wert <= 100 ? wert : null;
}

/**
 * Was das Prozentfeld sagt, wenn jemand mehr als zwei Nachkommastellen eintippt (#2623): Haben rundet den Satz nicht
 * selbst, es nennt das Ergebnis. Komma wie Punkt, sonst schwiege der Hinweis bei „81.6339“. null, wenn der Text so keiner
 * mit mehr als zwei Stellen ist.
 */
export function privatSatzHinweis(text: string): string | null {
  const treffer = /^(\d+)[.,](\d{3,})$/.exec(anteilRoh(text));
  if (!treffer) return null;
  const privat = roundHalfAwayFromZero(Number(`${treffer[1]}.${treffer[2]}`) * 100) / 100;
  return `Höchstens zwei Nachkommastellen. Betrieblich ${prozentText(100 - privat)} %, privat ${prozentText(privat)} %.`;
}

/** Was am Privatanteil nur mit dem betrieblichen Teil zählt (#1261): ohne Vorsteuerabzug gibt es keine Vorsteuer, nur die Ausgabe */
export const betrieblicherTeil = (abzug: boolean): string => (abzug ? "Ausgabe und Vorsteuer" : "Ausgabe");

/** Vorgabe für den Privatanteil einer Kategorie als Text für das Feld am Beleg; ohne Vorgabe leer (#2623: „81,63“ statt „81.63“) */
export const privatanteilVorgabe = (shares: Partial<Record<string, number>>, kategorie: string): string => {
  const anteil = shares[kategorie];
  return anteil ? prozentText(anteil) : "";
};

/** Anteil eines Anteilseigners in der Jahreserklärung der GmbH als Text, in Basispunkten: 10000 → "100", 3333 → "33,33" */
export const anteilText = (anteil: BasisPoints) => (anteil / 100).toLocaleString("de-DE", { maximumFractionDigits: 2 });

/** Anteil eines Anteilseigners in Basispunkten: über 0 bis 100 %; null, wenn ungültig */
export function parseAnteil(text: string): BasisPoints | null {
  const anteil = parsePercent(text);
  return anteil !== null && anteil > 0 && anteil <= 10_000 ? anteil : null;
}
