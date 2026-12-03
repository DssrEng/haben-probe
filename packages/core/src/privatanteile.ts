import { bruttoAnteile, type NettoSteuer } from "./beleg-anteile.ts";
import type { AbspaltbarePosition } from "./document-split.ts";
import { roundHalfAwayFromZero, type BasisPoints, type Cents, type Prozent } from "./money.ts";
import { istPrivatentnahme } from "./posting.ts";
import { distribute } from "./rabatt.ts";

/*
 * Der Privatanteil je Position zurück in Prozent (#2274, aus #2275): Gespeichert ist die Entnahme als eigene Position mit
 * Netto und Steuer; das Belegformular zeigt sie als Unterzeile „davon privat“ mit dem Prozentsatz. Ein Prozentsatz kommt nur
 * heraus, wenn er nach der Regel des Abspaltens (bruttoAnteile, #2303) genau diese Beträge ergibt; sonst bleibt der Betrag.
 */

/**
 * Ganzer Prozentsatz der Entnahme an ihrer Position, nur wenn er nach B2 die Entnahme exakt ergibt (R2); sonst null.
 * `gesamt` ist die Position samt Entnahme (R1). Geprüft werden der gerundete Anteil am Brutto und seine Nachbarn, weil bei
 * kleinen Beträgen die Rundung von Brutto und Steuer den Quotienten um einen Punkt verschiebt (58 + 11 Cent zu 40 % sind
 * 24 + 4 Cent, der Quotient 41 %). `nurNetto`: nur das Netto muss passen, etwa in Fremdwährung, wo die Steuer der Entnahme
 * erst mit dem Kurs nach Netto verteilt wird. Keine Entnahme ist 0 % (R4); eine Position, die ganz privat wäre, hat keinen
 * Wert, weil privatanteilAbspalten 100 % nicht kennt.
 */
export function privatanteilInProzent(gesamt: NettoSteuer, privat: NettoSteuer, nurNetto = false): Prozent | null {
  if (privat.net === 0 && privat.tax === 0) return 0;
  const brutto = gesamt.net + gesamt.tax;
  if (brutto === 0) return null;
  const quotient = (Math.abs(privat.net + privat.tax) * 100) / Math.abs(brutto);
  const mitte = roundHalfAwayFromZero(quotient);
  const kandidaten = [mitte, mitte - 1, mitte + 1, mitte - 2, mitte + 2].filter((k) => k > 0 && k < 100);
  return (
    kandidaten.find((k) => {
      const teile = bruttoAnteile(gesamt, k).private;
      return teile.net === privat.net && (nurNetto || teile.tax === privat.tax);
    }) ?? null
  );
}

/** Eine gespeicherte Position, soweit die Rückrechnung des Privatanteils sie braucht */
export interface Zeilenposition extends AbspaltbarePosition {
  tax: Cents;
  ownAccountId?: string | null;
  description?: string;
}

/** Die betrieblichen Zeilen und je Zeile ihr Privatanteil in Prozent */
export interface Zeilenanteile<P extends Zeilenposition> {
  /** Die betrieblichen Zeilen in ihrer Reihenfolge, mit Netto und Steuer der Ausgangsposition plus Entnahme (R1) */
  zeilen: P[];
  /** Die Entnahme je Zeile, parallel zu `zeilen`; 0 und 0 ohne Entnahme */
  privat: NettoSteuer[];
  /** Prozentwert je Zeile, parallel zu `zeilen`; null, wo keine ganze Prozentzahl die Beträge exakt ergibt (R2, R4) */
  anteile: (Prozent | null)[];
}

/**
 * Rechnet aus gespeicherten Positionen den Privatanteil je Zeile zurück (#2274): Netto und Steuer der Zeile sind
 * Ausgangsposition plus Entnahme (R1). Die Entnahme mit Verweis gehört zu ihrer Zeile; eine verweislose (Altbestand aus
 * der Auslesung, wo sich mehrere Zeilen eines Satzes eine Entnahme teilten) wird nach Netto auf die Zeilen ihres Satzes
 * verteilt (R3). Ein Prozentwert kommt nur heraus, wenn er nach B2 Netto und Steuer exakt ergibt (R2), sonst null (R4).
 */
export function privatanteileDerZeilen<P extends Zeilenposition>(positionen: readonly P[]): Zeilenanteile<P> {
  const betrieb = positionen.filter((zeile) => !istPrivatentnahme(zeile.category));
  const platzZuIndex = new Map<number, number>();
  positionen.forEach((zeile, i) => {
    if (!istPrivatentnahme(zeile.category)) platzZuIndex.set(i + 1, betrieb.indexOf(zeile));
  });
  const privat: NettoSteuer[] = betrieb.map(() => ({ net: 0, tax: 0 }));
  const ohneVerweis = new Map<BasisPoints, NettoSteuer>();
  for (const zeile of positionen) {
    if (!istPrivatentnahme(zeile.category)) continue;
    const index = zeile.parentId === null || zeile.parentId === undefined ? undefined : platzZuIndex.get(zeile.parentId);
    const ziel = index === undefined ? undefined : betrieb[index];
    // Ein Verweis auf eine Zeile eines anderen Satzes zählt nicht: Eine Entnahme gehört in ihren eigenen Satz
    if (index !== undefined && ziel?.taxRate === zeile.taxRate) {
      privat[index]!.net += zeile.net;
      privat[index]!.tax += zeile.tax;
    } else {
      const satz = ohneVerweis.get(zeile.taxRate) ?? { net: 0, tax: 0 };
      ohneVerweis.set(zeile.taxRate, { net: satz.net + zeile.net, tax: satz.tax + zeile.tax });
    }
  }
  // R3: die verweislose Entnahme eines Satzes verteilt sich nach dem Netto seiner Zeilen; der Rundungsrest geht an die
  // betragsmäßig größte (distribute). Geht es nicht glatt auf, liefert R2 für die betroffenen Zeilen keinen Wert.
  for (const [taxRate, entnahme] of ohneVerweis) {
    const indizes = betrieb.flatMap((zeile, i) => (zeile.taxRate === taxRate ? [i] : []));
    if (indizes.length === 0) continue;
    const gewichte = indizes.map((i) => betrieb[i]!.net);
    const nettoTeile = distribute(entnahme.net, gewichte);
    const steuerTeile = distribute(entnahme.tax, gewichte);
    indizes.forEach((i, k) => {
      privat[i]!.net += nettoTeile[k]!;
      privat[i]!.tax += steuerTeile[k]!;
    });
  }
  const zeilen = betrieb.map((zeile, i) => ({ ...zeile, net: zeile.net + privat[i]!.net, tax: zeile.tax + privat[i]!.tax }));
  return { zeilen, privat, anteile: zeilen.map((zeile, i) => privatanteilInProzent(zeile, privat[i]!)) };
}
