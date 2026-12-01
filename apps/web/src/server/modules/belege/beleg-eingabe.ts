import {
  allocateSplitTax,
  betraegeAusPositionen,
  distribute,
  jeFuerSichGerundet,
  privatanteilDerPositionen,
  privatanteileAbspalten,
  privatanteileDerZeilen,
  type Aufteilungszeile,
  type BasisPoints,
  type Cents,
  type ExpenseCategory,
  PRIVATENTNAHME,
  type Prozent,
} from "@haben/core";
import { UserError } from "../../errors.ts";
import { einzigePosition, ohnePlatz, positionenAusBeleg, type Belegposition, type NeuePosition } from "./positionen.ts";
import type { SplitInput } from "./splits.ts";

/*
 * Eingabe eines Belegs in Positionen (#1975, docs/adr/belege-positionen.md). Gespeichert werden nur Positionen; drei
 * Formen der Eingabe führen dorthin:
 *
 * - `positions`: Positionen mit Netto in Belegwährung. Die Beträge je Satz folgen daraus (betraegeAusPositionen); die
 *   Steuer je Satz bleibt laut Rechnung korrigierbar (§ 14 Abs. 4 Nr. 8 UStG) und steht dann in `amounts`.
 * - `splits`: die Aufteilung des bisherigen Formulars, mit Beträgen je Satz daneben.
 *   Jede Zeile trägt ihren Privatanteil in Prozent (#2274); Haben verteilt erst die Steuer des Satzes und spaltet dann mit
 *   Steuer ab (#2303): Die Entnahme bringt ihren Anteil an der Steuer mit.
 * - sonst Kategorie, eigenes Konto und Privatanteil am Beleg mit Beträgen je Satz (bisheriges Formular, Übergang). Daraus
 *   wird je Satz eine Position und für den Privatanteil eine Entnahme, vom Brutto gerundet (positionenAusBeleg).
 *
 * Kategorie, eigenes Konto und Privatanteil am Beleg speichert Haben danach nicht mehr; für das bisherige Formular stellt
 * `formularansicht` die Positionen wieder in dieser Form dar, solange sie sich so darstellen lassen.
 */

type Satzzeile = {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  vorsteuerAnteil: BasisPoints | null;
  originalNet: Cents | null;
  originalTax: Cents | null;
};

/** Die Eingabe, soweit sie die Kontierung betrifft */
export interface Kontierungseingabe {
  category: ExpenseCategory | null;
  ownAccountId: string | null;
  privateShare: Prozent;
  currency: string;
  amounts: Satzzeile[];
  splits: SplitInput[];
  positions: SplitInput[];
}

const fremd = (eingabe: { currency: string }) => eingabe.currency !== "EUR";

/**
 * Beträge je Satz der Eingabe: mit `positions` aus ihnen summiert, die Steuer je Satz aus `amounts`, wenn sie dort für den
 * Satz steht, sonst kaufmännisch aus dem Netto; Vorsteueranteil je Satz aus `amounts`. Bei Fremdwährung gilt das für die
 * Beträge laut Beleg, Euro rechnet euroAmounts mit dem Kurs. Ohne `positions` die Beträge wie eingegeben.
 */
export function betraegeDerEingabe(eingabe: Kontierungseingabe): Satzzeile[] {
  if (eingabe.positions.length === 0) return eingabe.amounts;
  const korrektur = (rate: BasisPoints) => eingabe.amounts.find((a) => a.taxRate === rate);
  const steuer = eingabe.amounts.flatMap((a) => {
    const tax = fremd(eingabe) ? a.originalTax : a.tax;
    return tax === null ? [] : [{ taxRate: a.taxRate, tax }];
  });
  return betraegeAusPositionen(eingabe.positions, steuer).map(({ taxRate, net, tax }) => {
    const vorsteuerAnteil = korrektur(taxRate)?.vorsteuerAnteil ?? null;
    return fremd(eingabe)
      ? { taxRate, net: 0, tax: 0, vorsteuerAnteil, originalNet: net, originalTax: tax }
      : { taxRate, net, tax, vorsteuerAnteil, originalNet: null, originalTax: null };
  });
}

/** Euro-Netto je Position: in Euro wie eingegeben, bei Fremdwährung das Euro-Netto des Satzes nach dem Netto laut Beleg */
function inEuro<P extends { taxRate: BasisPoints; net: Cents }>(positionen: readonly P[], euro: readonly { taxRate: BasisPoints; net: Cents }[]): Cents[] {
  const result = positionen.map(() => 0);
  for (const satz of euro) {
    const idx = positionen.flatMap((p, i) => (p.taxRate === satz.taxRate ? [i] : []));
    const teile = distribute(
      satz.net,
      idx.map((i) => positionen[i]!.net),
    );
    idx.forEach((i, k) => {
      result[i] = teile[k]!;
    });
  }
  return result;
}

/**
 * Positionen mit Euro-Netto: die Steuer des Satzes verteilt allocateSplitTax nach Netto (#1976). Eine Entnahme mit eigener
 * Steuer (`tax`, vom Brutto abgespalten, #1975) behält sie, der Betrieb trägt den Rest.
 */
function mitSteuer(
  positionen: readonly (Omit<NeuePosition, "tax"> & { tax?: Cents | null })[],
  euro: readonly { taxRate: BasisPoints; net: Cents; tax: Cents }[],
): NeuePosition[] {
  if (positionen.some((p) => p.tax != null && p.category !== PRIVATENTNAHME)) {
    throw new UserError("Eine eigene Steuer gibt es nur an einer Privatentnahme; die Steuer der übrigen Positionen verteilt Haben.");
  }
  const verteilt = allocateSplitTax(
    positionen.map((p) => ({ category: p.category as ExpenseCategory, taxRate: p.taxRate, net: p.net, ...(p.tax != null ? { tax: p.tax } : {}) })),
    euro.map(({ taxRate, net, tax }) => ({ taxRate, net, tax })),
  );
  return positionen.map((p, i) => ({ ...p, tax: verteilt[i]!.tax }));
}

/**
 * Eine Zeile der Aufteilung mit aufgelöstem Privatanteil: `null` an der Zeile heißt die Vorgabe der Firmendaten, 0 heißt
 * voll betrieblich. Erst verteilt Haben die Steuer des Satzes auf die Zeilen (mitSteuer), dann spaltet jede Zeile mit Anteil
 * ihren Privatanteil vom Brutto ab und bringt ihre Steuer mit (#2274, #2303); eine zweite Verteilung gäbe der Entnahme
 * wieder einen Anteil nach Netto. Die Meldungen von privatanteilAbspalten (100 %, gerundet 0 Cent) sind für den Nutzer
 * bestimmt.
 */
function mitPrivatanteil(
  splits: readonly SplitInput[],
  vorgaben: Readonly<Record<string, Prozent>>,
  euro: readonly { taxRate: BasisPoints; net: Cents; tax: Cents }[],
): NeuePosition[] {
  const anteile: (Prozent | null)[] = splits.map((s) => s.privateShare ?? vorgaben[s.category] ?? 0);
  // Die Steuer je Zeile kommt aus dem Satz; `splits` trägt immer eine Kategorie (splitInputSchema)
  const zeilen: Aufteilungszeile[] = mitSteuer(
    splits.map(({ privateShare: _prozent, ...zeile }) => ({ ...zeile, originalNet: null })),
    euro,
  ).map((zeile) => ({
    category: zeile.category as ExpenseCategory,
    taxRate: zeile.taxRate,
    net: zeile.net,
    tax: zeile.tax,
    ownAccountId: zeile.ownAccountId,
    description: zeile.description,
  }));
  try {
    return privatanteileAbspalten(zeilen, anteile).map((zeile) => ({
      category: zeile.category,
      taxRate: zeile.taxRate,
      net: zeile.net,
      tax: zeile.tax,
      ownAccountId: zeile.ownAccountId ?? null,
      description: zeile.description ?? "",
      originalNet: null,
      parentId: zeile.parentId ?? null,
    }));
  } catch (error) {
    if (error instanceof RangeError) throw new UserError(error.message);
    throw error;
  }
}

/**
 * Positionen der Eingabe mit den Euro-Beträgen je Satz (euroAmounts). `vorgaben` sind die Privatanteile der Firmendaten
 * je Kategorie (#2274); sie gelten für eine Zeile der Aufteilung ohne eigenen Wert.
 */
export function positionenDerEingabe(
  eingabe: Kontierungseingabe,
  euro: readonly Satzzeile[],
  vorgaben: Readonly<Record<string, Prozent>> = {},
): NeuePosition[] {
  if (eingabe.positions.length > 0) {
    const netto = fremd(eingabe) ? inEuro(eingabe.positions, euro) : eingabe.positions.map((p) => p.net);
    return mitSteuer(
      eingabe.positions.map((p, i) => ({
        category: p.category,
        ownAccountId: p.ownAccountId,
        taxRate: p.taxRate,
        net: netto[i]!,
        // In Fremdwährung steht die Steuer der Entnahme erst mit dem Kurs fest; bis dahin zählt ihr Netto
        tax: fremd(eingabe) ? null : p.tax,
        description: p.description,
        originalNet: fremd(eingabe) ? p.net : null,
        parentId: p.parentId,
      })),
      euro,
    );
  }
  if (eingabe.splits.length > 0) {
    // In Fremdwährung bleibt die Aufteilung wie sie ist: Ihre Zeilen tragen die Entnahme selbst, ein Prozentwert wäre dort
    // nicht zurückzurechnen (docs/belege.md, Grenzen); die Steuer verteilt Haben mit dem Kurs
    if (fremd(eingabe))
      return mitSteuer(
        eingabe.splits.map(({ privateShare: _prozent, ...s }) => ({ ...s, originalNet: null })),
        euro,
      );
    // Erst die Steuer verteilen, dann mit Steuer abspalten (#2274, #2303): Die Entnahme bringt ihre Steuer mit, eine zweite
    // Verteilung gäbe ihr wieder einen Anteil nach Netto
    return mitPrivatanteil(eingabe.splits, vorgaben, euro);
  }
  return ohnePlatz(positionenAusBeleg({ ...eingabe, fremd: fremd(eingabe) }, euro));
}

/**
 * Die bisherige Form der Positionen: eine Kontierung (Kategorie, eigenes Konto) und ein Privatanteil in Prozent, aus dem
 * die Entnahmen entstanden sein können; null, wenn die Positionen anders aussehen (mehrere Kontierungen, eine Beschreibung,
 * eine Entnahme, die keine Prozentzahl ergibt). Bei Fremdwährung zählt das Netto laut Beleg, weil die Euro-Beträge ohne
 * Kurs 0 sind. `vorgabe` sind Prozentsätze, die bei mehreren passenden zuerst gelten, etwa die der Firmendaten.
 */
export function bisherigeForm(
  positionen: readonly Belegposition[],
  istFremd: boolean,
  vorgabe: (category: string | null) => Prozent | undefined = () => undefined,
): { category: ExpenseCategory | null; ownAccountId: string | null; privateShare: Prozent } | null {
  const eine = einzigePosition(positionen);
  if (positionen.length > 0 && !eine) return null;
  if (positionen.some((p) => p.description !== "")) return null;
  // Eine Aufteilung des bisherigen Formulars in Fremdwährung hat kein Netto laut Beleg; daraus ergäbe jede Prozentzahl 0
  if (istFremd && positionen.some((p) => p.originalNet === null)) return null;
  const zeilen = positionen.map((p) => ({ ...p, net: istFremd ? (p.originalNet ?? 0) : p.net, tax: istFremd ? 0 : p.tax }));
  const vorschlag = vorgabe(eine?.category ?? null);
  const privateShare = privatanteilDerPositionen(zeilen, vorschlag === undefined ? [] : [vorschlag]);
  if (privateShare === null) return null;
  return { category: (eine?.category as ExpenseCategory | null | undefined) ?? null, ownAccountId: eine?.ownAccountId ?? null, privateShare };
}

/**
 * Positionen eines offenen Belegs nach einem neuen Kurs (applyPublishedRates): in der bisherigen Form neu aus den Euro-
 * Beträgen, der Privatanteil vom Brutto gerundet; sonst je Satz nach dem Netto laut Beleg verteilt.
 */
export function positionenZumKurs(positionen: readonly Belegposition[], euro: readonly Satzzeile[]): NeuePosition[] {
  const form = bisherigeForm(positionen, true);
  if (form) return ohnePlatz(positionenAusBeleg({ ...form, fremd: true }, euro));
  // Ohne Netto laut Beleg (Aufteilung des bisherigen Formulars) zählt das Verhältnis der gespeicherten Beträge
  const nachBeleg = positionen.map((p) => ({ ...p, net: p.originalNet ?? p.net }));
  const netto = inEuro(nachBeleg, euro);
  return mitSteuer(
    positionen.map(({ position: _position, tax: _tax, ...p }, i) => ({ ...p, net: netto[i]! })),
    euro,
  );
}

/**
 * Der Beleg, wie ihn das bisherige Formular erwartet (Übergang bis zum Formular mit Positionen, #1975): Kategorie, eigenes
 * Konto und Privatanteil am Beleg aus den Positionen, wenn sie sich so darstellen lassen (bisherigeForm), sonst die
 * Positionen als Aufteilung. Festgeschriebener Altbestand trägt die Angaben noch selbst und bleibt, wie er ist.
 *
 * Eine Aufteilung im Euro bekommt ihren Privatanteil je Zeile zurückgerechnet (#2274, privatanteileDerZeilen); die
 * Entnahmezeilen selbst sind dann keine Formularzeilen mehr, aus dem Prozentwert entstehen sie beim Speichern neu. Ergibt
 * auch nur ein Satz keinen ganzen Prozentsatz, kommt der Beleg als `positions` zurück und wird unverändert über die
 * Positionen gespeichert (vierter Zustand). Fremdwährung führt ihre Zeilen wie bisher.
 *
 * `jeFuerSich`: Der Privatanteil ist mit Netto und Steuer je für sich gerundet gespeichert (#1975): am Beleg selbst oder in
 * Positionen wie aus der Migration 0352 (jeFuerSichGerundet). So bucht der Beleg, und so rechnet die Vorschau der
 * Vorsteuer; sonst vom Brutto (#1975, docs/adr/privatanteil-rundung.md). Eine Aufteilung mit Prozentwert je Zeile gibt es
 * nur, wenn die Regel vom Brutto die gespeicherte Entnahme exakt ergibt (privatanteileDerZeilen, R2); eine solche Zeile ist
 * deshalb nie je für sich gerundet.
 */
export function formularansicht<D extends { category: string | null; ownAccountId: string | null; privateShare: Prozent; currency: string }>(
  doc: D,
  positionen: readonly Belegposition[],
  vorgabe: (category: string | null) => Prozent | undefined = () => undefined,
): { document: D; splits: (Belegposition & { privateShare?: Prozent })[]; positions: Belegposition[]; jeFuerSich: boolean } {
  // Ein offener Entwurf mit Aufteilung und Privatanteil am Beleg (von 0352 nicht berührt) behält seine Aufteilung; sein
  // Prozentwert steht am Beleg, nicht in den Zeilen: gebucht würde er je für sich gerundet (belegAnteile)
  if (doc.privateShare !== 0 && doc.category === null && doc.ownAccountId === null)
    return { document: doc, splits: [...positionen], positions: [], jeFuerSich: true };
  // Festgeschriebener Altbestand trägt den Prozentwert am Beleg; gebucht ist er mit Netto und Steuer je für sich gerundet
  if (doc.category !== null || doc.ownAccountId !== null || doc.privateShare !== 0)
    return { document: doc, splits: [], positions: [], jeFuerSich: doc.privateShare !== 0 };
  const form = bisherigeForm(positionen, fremd(doc), vorgabe);
  if (form) return { document: { ...doc, ...form }, splits: [], positions: [], jeFuerSich: jeFuerSichGerundet(positionen, form.privateShare) };
  // Fremdwährung und Zeilen ohne Kategorie (Entwurf) führt das Formular wie bisher
  if (fremd(doc) || positionen.some((p) => p.category === null)) return { document: doc, splits: [...positionen], positions: [], jeFuerSich: false };
  const { zeilen, anteile } = privatanteileDerZeilen(positionen.map((p) => ({ ...p, category: p.category as ExpenseCategory })));
  if (anteile.some((anteil) => anteil === null)) return { document: doc, splits: [], positions: [...positionen], jeFuerSich: false };
  // Ein Prozentwert je Zeile kommt hier nur heraus, wenn die Regel vom Brutto die Entnahme exakt ergibt (R2)
  return { document: doc, splits: zeilen.map((zeile, i) => ({ ...zeile, privateShare: anteile[i]! })), positions: [], jeFuerSich: false };
}
