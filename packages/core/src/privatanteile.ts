import { bruttoAnteile } from "./beleg-anteile.ts";
import { roundHalfAwayFromZero, type BasisPoints, type Cents, type Prozent } from "./money.ts";
import { istPrivatentnahme } from "./posting.ts";
import { distribute } from "./rabatt.ts";
import { privatanteilAbspalten, type AbspaltbarePosition } from "./document-split.ts";

/*
 * Der Privatanteil einer Aufteilung je Zeile (#2274): Das Formular trägt ihn in Prozent je Zeile, gespeichert wird die
 * Entnahme als eigene Position. privatanteileAbspalten teilt eine Aufteilung, privatanteileDerZeilen rechnet den
 * Prozentwert zurück, damit das Formular den Beleg wieder so zeigt. Beides steht hier statt in document-split.ts, damit
 * die Datei lesbar bleibt; die Regel des Abspaltens selbst ist privatanteilAbspalten (bruttoAnteile, #2303).
 */

/**
 * Eine Zeile einer Aufteilung, wie das Formular sie schickt: Kontierung, Netto, eigenes Konto und Beschreibung. Der
 * Privatanteil steht dort in Prozent (privatanteileAbspalten); gespeichert wird die Entnahme als Betrag.
 */
export interface Aufteilungszeile extends AbspaltbarePosition {
  ownAccountId?: string | null;
  description?: string;
}

/**
 * Spaltet an mehreren Zeilen einer Aufteilung den Privatanteil ab (#2274): `anteile` gilt je Zeile, 0 und `null` heißen
 * kein Anteil. Die Zeilen bringen ihre Steuer mit (allocateSplitTax), erst sie, dann spaltet jede Zeile davon ihren Anteil
 * ab: privat der gerundete Anteil am Brutto und seine Steuer, betrieblich der Rest (#2303). Abgespalten wird aufsteigend
 * nach Platz, damit die Verweise stimmen: Der Platz jeder weiteren Zeile rückt um die Zahl der Entnahmen davor. Die Zeile
 * behält Konto und Beschreibung, die Entnahme trägt keines von beiden.
 */
export function privatanteileAbspalten(positionen: readonly Aufteilungszeile[], anteile: readonly (Prozent | null | undefined)[]): Aufteilungszeile[] {
  if (anteile.length !== positionen.length) throw new RangeError(`Zu jeder der ${positionen.length} Zeilen gehört ein Privatanteil`);
  let liste: Aufteilungszeile[] = [...positionen];
  let eingefuegt = 0;
  positionen.forEach((_zeile, i) => {
    const prozent = anteile[i] ?? 0;
    if (prozent === 0) return;
    const geteilt = privatanteilAbspalten(liste, i + 1 + eingefuegt, prozent);
    // Die Entnahme übernimmt kein Konto und keine Beschreibung ihrer Ausgangszeile
    liste = geteilt.map((p, k) => (k === i + eingefuegt + 1 ? { ...(p as Aufteilungszeile), ownAccountId: null, description: "" } : (p as Aufteilungszeile)));
    eingefuegt++;
  });
  return liste;
}

/** Eine gespeicherte Position, soweit die Rückrechnung des Privatanteils sie braucht */
export interface Zeilenposition extends AbspaltbarePosition {
  tax: Cents;
  ownAccountId?: string | null;
  description?: string;
}

/** Das Gegenstück zu privatanteileAbspalten: die betrieblichen Zeilen und je Zeile ihr Privatanteil in Prozent */
export interface Zeilenanteile<P extends Zeilenposition> {
  /** Die betrieblichen Zeilen in ihrer Reihenfolge, mit Netto und Steuer der Ausgangsposition (Ausgangsposition plus Entnahme, R1) */
  zeilen: P[];
  /** Prozentwert je Zeile, parallel zu `zeilen`; null, wo keine ganze Prozentzahl die Beträge exakt ergibt (R2, R4) */
  anteile: (Prozent | null)[];
}

/** Kaufmännisch gerundeter Prozentwert, nur wenn er nach B2 Netto und Steuer der Entnahme exakt ergibt; sonst null */
function anteilDerZeile(betriebNet: Cents, betriebSteuer: Cents, privatNet: Cents, privatSteuer: Cents): Prozent | null {
  // R4: keine Entnahme, kein Anteil
  if (privatNet === 0 && privatSteuer === 0) return 0;
  // R4: 0 brutto und ein Anteil darüber wären 100 %; das schließt Regel 6 aus
  const brutto = betriebNet + betriebSteuer + privatNet + privatSteuer;
  if (brutto === 0) return null;
  const kandidat = roundHalfAwayFromZero((Math.abs(privatNet + privatSteuer) * 100) / Math.abs(brutto));
  const prozent: Prozent | null = kandidat > 0 && kandidat < 100 ? kandidat : null;
  if (prozent === null) return null;
  // R2: nur wenn die Regel des Abspaltens (bruttoAnteile) Netto und Steuer der Entnahme exakt wieder herausgibt; sonst
  // verschiebt die Rückrechnung Beträge
  const teile = bruttoAnteile({ net: betriebNet + privatNet, tax: betriebSteuer + privatSteuer }, prozent);
  return teile.private.net === privatNet && teile.private.tax === privatSteuer ? prozent : null;
}

/**
 * Rechnet aus den gespeicherten Positionen den Privatanteil je Zeile zurück (#2274): Netto und Steuer der Zeile sind
 * Ausgangsposition plus Entnahme (R1), damit das erneute Abspalten nicht ein zweites Mal teilt. Die Entnahme mit Verweis
 * gehört zu ihrer Zeile; eine verweislose (aus positionenAusZeilen, wo mehrere Zeilen sich eine Entnahme teilen) wird nach
 * Netto auf die Zeilen ihres Satzes verteilt (R3). Ein Prozentwert kommt nur heraus, wenn er nach der Regel des Abspaltens
 * (bruttoAnteile, #2303) Netto und Steuer exakt ergibt (R2), sonst null (R4). Die Entnahmezeilen selbst sind nicht im
 * Ergebnis; aus ihnen entsteht beim Speichern neu.
 */
export function privatanteileDerZeilen<P extends Zeilenposition>(positionen: readonly P[]): Zeilenanteile<P> {
  const betrieb = positionen.filter((zeile) => !istPrivatentnahme(zeile.category));
  const platzZuIndex = new Map<number, number>();
  positionen.forEach((zeile, i) => {
    if (!istPrivatentnahme(zeile.category)) platzZuIndex.set(i + 1, betrieb.indexOf(zeile));
  });
  const privat: { net: Cents; tax: Cents }[] = betrieb.map(() => ({ net: 0, tax: 0 }));
  const ohneVerweis = new Map<BasisPoints, { net: Cents; tax: Cents }>();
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
    const nettoTeile = distribute(
      entnahme.net,
      indizes.map((i) => betrieb[i]!.net),
    );
    const steuerTeile = distribute(
      entnahme.tax,
      indizes.map((i) => betrieb[i]!.net),
    );
    indizes.forEach((i, k) => {
      privat[i]!.net += nettoTeile[k]!;
      privat[i]!.tax += steuerTeile[k]!;
    });
  }
  return {
    zeilen: betrieb.map((zeile, i) => ({ ...zeile, net: zeile.net + privat[i]!.net, tax: zeile.tax + privat[i]!.tax })),
    anteile: betrieb.map((zeile, i) => anteilDerZeile(zeile.net, zeile.tax, privat[i]!.net, privat[i]!.tax)),
  };
}
