import {
  bruttoAnteile,
  formatEuro,
  parseEuro,
  PRIVATENTNAHME,
  privatanteileDerZeilen,
  privatanteilInProzent,
  taxOf,
  type BasisPoints,
  type ExpenseCategory,
  type NettoSteuer,
  type Prozent,
} from "@haben/core";
import type { Basis, PositionState } from "./-beleg-positionen.ts";
import type { GespeichertePosition } from "./-beleg-laden.ts";

/*
 * Privatanteil einer Position als Unterzeile „davon privat“ (#1975, #2274; docs/adr/privatanteil-rundung.md). Die
 * Position trägt im Formular ihr ganzes Brutto bzw. Netto; die Unterzeile nennt den Prozentsatz, und Haben rechnet daraus
 * die Entnahme nach der Regel der Steuerberatung (bruttoAnteile, B2): privat der kaufmännisch gerundete Anteil am Brutto,
 * seine Steuer der gerundete Anteil an der Steuer der Position, betrieblich der Rest. Gespeichert wird die Entnahme als
 * eigene Position `privatentnahme` mit Verweis (positionenFuerSpeichern), nie ein Prozentsatz.
 *
 * Eine gespeicherte Entnahme behält ihre Beträge (`fest`), bis sich ihr Prozentsatz oder Betrag und Satz der Position
 * ändern: Bloßes Speichern verschiebt so keinen Cent, auch wenn die Steuer der Position laut Beleg anders verteilt ist.
 */

/** Kategorien, zu denen es keinen Privatanteil gibt: Anlage und Einfuhrumsatzsteuer buchen ohne Entnahme */
const OHNE_PRIVATANTEIL = new Set(["anlage", "einfuhrumsatzsteuer", PRIVATENTNAHME]);

export const privatanteilMoeglich = (category: ExpenseCategory | "") => !OHNE_PRIVATANTEIL.has(category);

/** Prozentsatz aus dem Feld: ganze Zahl über 0 und unter 100, sonst null (privatanteilAbspalten kennt nur diese) */
export function prozentWert(text: string): Prozent | null {
  const t = text.trim().replace(/\s*%$/, "");
  if (!/^\d{1,2}$/.test(t)) return null;
  const wert = Number(t);
  return wert > 0 && wert < 100 ? wert : null;
}

/** Netto und Steuer einer Position, wie das Formular sie hat: brutto die Steuer als Brutto minus Netto, netto aus dem Satz */
export function nettoSteuer(p: PositionState, basis: Basis): NettoSteuer | null {
  if (p.net === null) return null;
  if (basis === "netto") return { net: p.net, tax: taxOf(p.net, p.taxRate) };
  const brutto = parseEuro(p.betrag.trim() || "0");
  return brutto === null ? null : { net: p.net, tax: brutto - p.net };
}

/** Die Entnahme einer Unterzeile; null, solange Prozentsatz oder Betrag der Position nicht lesbar sind */
export function entnahme(position: PositionState, anteil: PositionState, basis: Basis): NettoSteuer | null {
  if (anteil.fest) return { net: anteil.fest.net, tax: anteil.fest.tax ?? taxOf(anteil.fest.net, position.taxRate) };
  const prozent = prozentWert(anteil.prozent);
  const gesamt = nettoSteuer(position, basis);
  if (prozent === null || gesamt === null) return null;
  return bruttoAnteile(gesamt, prozent).private;
}

/** Die Unterzeile einer Position, wenn sie eine hat */
export const anteilVon = (positionen: readonly PositionState[], key: number) => positionen.find((p) => p.parentKey === key);

/** Die Position einer Unterzeile */
export const positionVon = (positionen: readonly PositionState[], anteil: PositionState) => positionen.find((p) => p.key === anteil.parentKey);

/** Neue Unterzeile zu einer Position, mit einem Prozentsatz als Text */
export function neuerAnteil(parentKey: number, key: number, prozent: string, taxRate: BasisPoints = 0): PositionState {
  return {
    key,
    category: PRIVATENTNAHME as ExpenseCategory,
    ownAccountId: "",
    kost1Id: "",
    kost2Id: "",
    description: "",
    // Die Entnahme hat den Satz ihrer Position („wie oben“)
    taxRate,
    betrag: "",
    net: 0,
    parentKey,
    tax: null,
    prozent,
    fest: null,
    vorschlag: false,
  };
}

/** Fehler der Unterzeile; null, wenn sie sich so abspalten lässt */
export function anteilFehler(position: PositionState | undefined, anteil: PositionState, basis: Basis): string | null {
  if (!position) return null;
  if (!privatanteilMoeglich(position.category)) return "Zu einer Anlage oder Einfuhrumsatzsteuer gibt es keinen Privatanteil. Entferne ihn.";
  if (anteil.fest) return null;
  if (prozentWert(anteil.prozent) === null) {
    // 100 % ist keine Unterzeile: Die ganze Position ist dann eine Entnahme
    if (anteil.prozent.replace("%", "").trim() === "100") return "Ganz privat? Entferne den Privatanteil und wähle als Kategorie Privatentnahme.";
    return "Trag den Privatanteil als ganzen Prozentsatz von 1 bis 99 ein.";
  }
  const gesamt = nettoSteuer(position, basis);
  // Ohne lesbaren Betrag meldet die Position selbst den Fehler
  if (gesamt === null || (gesamt.net === 0 && gesamt.tax === 0)) return null;
  const privat = bruttoAnteile(gesamt, prozentWert(anteil.prozent)!).private;
  if (privat.net === 0 || gesamt.net - privat.net === 0) {
    return `${anteil.prozent.trim()} % von ${formatEuro(gesamt.net + gesamt.tax)} ergeben gerundet 0 Cent; dafür lässt sich nichts abspalten.`;
  }
  return null;
}

/** Entnahmen je Satz (für die Vorschau der Vorsteuer); null, solange eine nicht gerechnet werden kann */
export function entnahmenJeSatz(
  positionen: readonly PositionState[],
  basis: Basis,
  zaehlt: (p: PositionState) => boolean,
): Map<BasisPoints, NettoSteuer> | null {
  const summe = new Map<BasisPoints, NettoSteuer>();
  for (const anteil of positionen) {
    if (anteil.parentKey === null) {
      // Eine Entnahme ohne Verweis (Altbestand) zählt mit ihren eigenen Beträgen
      if (anteil.category !== PRIVATENTNAHME || !zaehlt(anteil)) continue;
      const eigen = nettoSteuer(anteil, basis);
      if (!eigen) return null;
      const teil = { net: eigen.net, tax: anteil.tax ?? eigen.tax };
      const bisher = summe.get(anteil.taxRate) ?? { net: 0, tax: 0 };
      summe.set(anteil.taxRate, { net: bisher.net + teil.net, tax: bisher.tax + teil.tax });
      continue;
    }
    const position = positionVon(positionen, anteil);
    if (!position || !zaehlt(position)) continue;
    if (anteilFehler(position, anteil, basis)) return null;
    const teil = entnahme(position, anteil, basis);
    if (!teil) return null;
    const bisher = summe.get(position.taxRate) ?? { net: 0, tax: 0 };
    summe.set(position.taxRate, { net: bisher.net + teil.net, tax: bisher.tax + teil.tax });
  }
  return summe;
}

/** Beschreibung des Vorschlags aus den Firmendaten, etwa „Telefon nutzt man oft auch privat, laut Firmendaten zu 40 %.“ */
export const vorschlagText = (kategorie: string, prozent: Prozent) => `${kategorie} nutzt man oft auch privat, laut Firmendaten zu ${prozent} %.`;

type Formularzeile = { position: GespeichertePosition; anteil: { prozent: string; fest: NettoSteuer } | null };

/**
 * Gespeicherte Positionen fürs Formular, mit Netto und Steuer in Belegwährung: jede Entnahme mit Verweis zurück an ihre
 * Position (R1), die dann ihr ganzes Netto trägt, und mit dem Prozentsatz, wenn er die Beträge nach B2 genau ergibt
 * (privatanteilInProzent), sonst mit leerem Feld und festem Betrag. Entnahmen ohne Verweis (Altbestand der Auslesung, eine
 * je Satz) verteilt Haben nach Netto auf die Positionen ihres Satzes, wenn sich für jede ein ganzer Prozentsatz ergibt
 * (R3); sonst bleiben sie eigene Zeilen. Ergebnis in der Reihenfolge der Formularzeilen: jede Unterzeile direkt unter
 * ihrer Position, auch wenn die Auslesung die Entnahmen ans Ende gesetzt hat.
 */
export function zeilenAusGespeichert(positionen: readonly GespeichertePosition[], fremd = false): Formularzeile[] {
  const istEntnahme = (p: GespeichertePosition) => p.category === PRIVATENTNAHME;
  if (positionen.some((p) => istEntnahme(p) && !p.parentId)) {
    const r = privatanteileDerZeilen(positionen.map((p) => ({ ...p, category: (p.category ?? "") as ExpenseCategory })));
    // Nur wenn jede Entnahme eine Position bekommt: Hat ihr Satz keine, ginge sie sonst beim Speichern verloren
    const summe = (liste: readonly NettoSteuer[]) => liste.reduce((s, x) => ({ net: s.net + x.net, tax: s.tax + x.tax }), { net: 0, tax: 0 });
    const vorher = summe(positionen.filter(istEntnahme));
    const verteilt = summe(r.privat);
    if (r.anteile.every((a) => a !== null) && verteilt.net === vorher.net && verteilt.tax === vorher.tax) {
      const betrieb = positionen.filter((p) => !istEntnahme(p));
      return betrieb.map((p, i) => ({
        position: { ...p, net: r.zeilen[i]!.net, tax: r.zeilen[i]!.tax },
        anteil: r.anteile[i] ? { prozent: String(r.anteile[i]), fest: r.privat[i]! } : null,
      }));
    }
  }
  // Entnahme mit Verweis auf eine Position desselben Satzes; je Position höchstens eine
  const anteilVonPlatz = new Map<number, number>();
  positionen.forEach((p, i) => {
    const von = p.parentId ? p.parentId - 1 : -1;
    const ziel = positionen[von];
    if (istEntnahme(p) && ziel && !istEntnahme(ziel) && ziel.taxRate === p.taxRate && !anteilVonPlatz.has(von)) anteilVonPlatz.set(von, i);
  });
  const zugeordnet = new Set(anteilVonPlatz.values());
  return positionen.flatMap((p, i): Formularzeile[] => {
    if (zugeordnet.has(i)) return [];
    const e = anteilVonPlatz.has(i) ? positionen[anteilVonPlatz.get(i)!]! : undefined;
    if (!e) return [{ position: p, anteil: null }];
    const gesamt = { net: p.net + e.net, tax: p.tax + e.tax };
    // 100 % privat (Auslesung und frühere Form ließen die Position mit 0,00 € stehen): eine Position Privatentnahme
    if (p.net === 0 && p.tax === 0 && (p.originalNet ?? 0) === 0) {
      const ganz = { ...p, ...gesamt, category: PRIVATENTNAHME, ownAccountId: null, kost1Id: null, kost2Id: null, originalNet: e.originalNet ?? p.originalNet };
      return [{ position: ganz, anteil: null }];
    }
    // In Fremdwährung verteilt Haben die Steuer des Satzes erst mit dem Kurs nach Netto; dort zählt nur das Netto
    const prozent = privatanteilInProzent(gesamt, { net: e.net, tax: e.tax }, fremd);
    return [{ position: { ...p, ...gesamt }, anteil: { prozent: prozent ? String(prozent) : "", fest: { net: e.net, tax: e.tax } } }];
  });
}
