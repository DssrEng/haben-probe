import { bruttoAnteile, type NettoSteuer } from "./beleg-anteile.ts";
import { roundHalfAwayFromZero, type Prozent } from "./money.ts";

/*
 * Der Privatanteil einer Position zurück in Prozent und aus einem Feld gelesen (#2274, aus #2275, #2623): Gespeichert ist
 * die Entnahme als eigene Position mit Netto und Steuer; das Belegformular zeigt sie als Unterzeile „davon privat“ mit dem
 * Prozentsatz. Ein Prozentsatz kommt nur heraus, wenn er nach der Regel des Abspaltens (bruttoAnteile, #2303) genau diese
 * Beträge ergibt; sonst bleibt der Betrag.
 */

/** Text eines Anteilsfelds ohne Rand und Prozentzeichen, mit „−“ als „-“: „ 81,63 %“ → „81,63“ (#2623) */
export const anteilRoh = (text: string): string => text.trim().replace(/−/g, "-").replace(/\s*%$/, "").trim();

/**
 * Anteil aus einem Feld (#2623): über 0 und unter 100 %, mit einer oder zwei Nachkommastellen, Komma wie Punkt. Mehr
 * Stellen liest Haben nicht, es rundet den Satz nicht selbst; was das Feld dann sagt, steht in privatSatzHinweis
 * (apps/web). null, wenn die Eingabe so kein Anteil ist.
 */
export function privatSatz(text: string): Prozent | null {
  const roh = anteilRoh(text);
  if (!roh) return null;
  const treffer = /^(\d+)(?:,(\d{1,2}))?$/.exec(roh) ?? /^(\d+)\.(\d{1,2})$/.exec(roh);
  if (!treffer) return null;
  const wert = Number(`${treffer[1]}.${treffer[2] ?? "0"}`);
  return wert > 0 && wert < 100 ? wert : null;
}

/**
 * Privatanteil der Entnahme in Prozent, nur wenn er nach B2 die Entnahme exakt ergibt (R2); sonst null. `gesamt` ist die
 * Position samt Entnahme (R1). Drei Stufen:
 * - Keine Entnahme ist 0 % (R4). Eine Position, die ganz privat wäre, hat keinen Wert, weil privatanteilAbspalten 100 %
 *   nicht kennt; mit `nurNetto` entscheidet darüber das Netto.
 * - Ganze Prozent: der gerundete Anteil am Brutto und seine Nachbarn ±2, weil bei kleinen Beträgen die Rundung von Brutto
 *   und Steuer den Quotienten um einen Punkt verschiebt (58 + 11 Cent zu 40 % sind 24 + 4 Cent, der Quotient 41 %).
 * - Hundertstel, nur wenn die ganze Stufe nichts findet: der gerundete Anteil in Basispunkten und ±3 darum, in
 *   Fremdwährung über das Netto, weil nur es zählt.
 * Geprüft wird feldweise, nicht als Objekt; ein Kandidat, bei dem betrieblich nichts bleibt, zählt nicht. Reihenfolge der
 * Kandidaten: der gerundete Wert zuerst, dann −1, +1, −2, +2, …, also bei Gleichstand der kleinere Satz. `nurNetto`: nur
 * das Netto muss passen, etwa in Fremdwährung, wo die Steuer der Entnahme erst mit dem Kurs nach Netto verteilt wird.
 */
export function privatanteilInProzent(gesamt: NettoSteuer, privat: NettoSteuer, nurNetto = false): Prozent | null {
  if (privat.net === 0 && privat.tax === 0) return 0;
  if (privat.net === gesamt.net && (nurNetto || privat.tax === gesamt.tax)) return null;
  const brutto = gesamt.net + gesamt.tax;
  if (brutto === 0) return null;
  const mitte = roundHalfAwayFromZero((Math.abs(privat.net + privat.tax) * 100) / Math.abs(brutto));
  for (const k of [mitte, mitte - 1, mitte + 1, mitte - 2, mitte + 2]) {
    if (k <= 0 || k >= 100) continue;
    const anteile = bruttoAnteile(gesamt, k).private;
    if (anteile.net === privat.net && (nurNetto || anteile.tax === privat.tax)) return k;
  }
  const zaehler = Math.abs(nurNetto ? privat.net : privat.net + privat.tax);
  const nenner = Math.abs(nurNetto ? gesamt.net : brutto);
  if (nenner === 0) return null;
  const hundertstel = roundHalfAwayFromZero((zaehler * 10_000) / nenner);
  for (const d of [0, -1, 1, -2, 2, -3, 3]) {
    const bp = hundertstel + d;
    if (bp <= 0 || bp >= 10_000) continue;
    const { business, private: anteile } = bruttoAnteile(gesamt, bp / 100);
    if (business.net === 0 && business.tax === 0) continue;
    if (anteile.net === privat.net && (nurNetto || anteile.tax === privat.tax)) return bp / 100;
  }
  return null;
}
