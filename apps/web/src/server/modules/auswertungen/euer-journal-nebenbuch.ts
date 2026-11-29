import {
  computeEuer,
  documentPosting,
  EXPENSE_CATEGORIES,
  euerAusZeilen,
  gespeicherterAnteil,
  hatPrivatanteil,
  invoicePosting,
  leereEuerAusJournal,
  totalsFromTaxes,
  zahlungsAnteil,
  type AllocatedSplitLine,
  type EuerAusJournal,
  type EuerPayment,
  type ExpenseCategory,
  type Kontenrahmen,
  type TaxTreatment,
  type DocumentEuerEffect,
  type Prozent,
} from "@haben/core";
import { eq, inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { auswertungsKontierung, belegKategorie, loadPositionen, positionenJeBeleg } from "../belege/index.ts";
import { loadOwnAccountNumbers } from "../eigene-konten/index.ts";
import { documentsMitEntnahme } from "../umsatzsteuer/index.ts";
import { invoiceTotalsById } from "../rechnungen/index.ts";
import { bloecke, offenerPosten, type Zeile } from "./euer-journal-buchungen.ts";
import { belegZahlungsWirkungen, type BelegZahlungsanteile } from "./euer-belegzahlungen.ts";

/*
 * Was die EÜR aus dem Journal (euer-journal.ts) aus dem Nebenbuch braucht, weil die Buchung allein es nicht hergibt: die
 * Rundung von Teilzahlungen auf Belege mit Privatanteil, Entnahmezeile oder ohne Vorsteuerabzug und die Zeilen übernommener
 * Lexoffice-Posten, deren Buchung gegen den Saldenvortrag steht.
 */

/** Aufteilung eines Belegs aus dem Nebenbuch, für Teilzahlungen, deren Rundung die Buchung allein nicht hergibt */
export interface BelegNebenbuch {
  totals: ReturnType<typeof totalsFromTaxes>;
  category: ExpenseCategory;
  vorsteuerAbzug: boolean;
  privateShare: Prozent;
  splits?: AllocatedSplitLine[];
  /** § 13b und Erwerb: selbst geschuldete Steuer je Steuersatz */
  selbstGeschuldet?: number[];
  effects?: ReadonlyMap<string, DocumentEuerEffect>;
  /**
   * Die gebuchten Zeilen und die Zahlungsstände des Belegs (#2041). Daraus liest die EÜR ihren Anteil; sie rechnet die
   * Rundung der Buchung dann nicht mehr aus den Zeilen der Aufteilung nach.
   */
  zahlungen?: BelegZahlungsanteile;
}

/** Aufteilung je Beleg aus dem Nebenbuch, für alle `ids` gesammelt geladen; Belege, die keine brauchen, fehlen in der Map */
export async function belegNebenbuecher(q: Db | Tx, ids: string[]): Promise<Map<string, BelegNebenbuch>> {
  const d = schema.documents;
  const result = new Map<string, BelegNebenbuch>();
  for (const block of bloecke([...new Set(ids)])) {
    const docs = await q
      .select({
        id: d.id,
        vorsteuerAbzug: d.vorsteuerAbzug,
        vorsteuerAnteil: d.vorsteuerAnteil,
        privateShare: d.privateShare,
        reverseCharge: d.reverseCharge,
      })
      .from(d)
      .where(inArray(d.id, block));
    const amounts = new Map<string, (typeof schema.documentAmounts.$inferSelect)[]>();
    for (const a of await q.select().from(schema.documentAmounts).where(inArray(schema.documentAmounts.documentId, block)))
      amounts.set(a.documentId, [...(amounts.get(a.documentId) ?? []), a]);
    // Teilabzug braucht die ursprüngliche Steuer je Satz: Der Betrag der Aufwandszeile enthält auch den nicht
    // abziehbaren Teil. Ein neuer Satzoverride darf deshalb nicht vom Boolean am Beleg übergangen werden. Eine
    // Entnahmezeile rundet Teilzahlungen wie der Privatanteil am Beleg kumuliert, auch bei vollem Abzug (#1975).
    const mitEntnahme = await documentsMitEntnahme(block, q);
    const noetig = docs.filter(
      (doc) =>
        hatPrivatanteil(doc.privateShare) ||
        mitEntnahme.has(doc.id) ||
        (amounts.get(doc.id) ?? []).some((a) => gespeicherterAnteil(doc, a.vorsteuerAnteil) !== 10_000),
    );
    if (noetig.length === 0) continue;
    const noetigIds = noetig.map((doc) => doc.id);
    // Mit Kontonummer der eigenen Sachkonten: Die EÜR rundet Bewirtung je Journalzeile wie die Buchung (#1975)
    const eigene = await loadOwnAccountNumbers(q);
    const positionenJe = await positionenJeBeleg(noetigIds, q);
    const { effects, anteile } = await belegZahlungsWirkungen(q, noetigIds);
    for (const doc of noetig) {
      // § 13b und Erwerb: gezahlt ist nur netto (wie reports.ts); die Zeilen der Aufteilung behalten ihre Steuer, die
      // EÜR rechnet sie mit selbstGeschuldet heraus und braucht sie für die Umsatzsteuer auf die Entnahme (#1975)
      const rows = (amounts.get(doc.id) ?? []).map((a) => ({
        rate: a.taxRate,
        base: a.net,
        tax: doc.reverseCharge ? 0 : a.tax,
        vorsteuerAnteil: gespeicherterAnteil(doc, a.vorsteuerAnteil),
      }));
      const { category, splits } = auswertungsKontierung(positionenJe.get(doc.id) ?? [], eigene);
      const gebucht = anteile.get(doc.id);
      result.set(doc.id, {
        totals: totalsFromTaxes(rows),
        category,
        vorsteuerAbzug: doc.vorsteuerAbzug,
        privateShare: doc.privateShare,
        ...(splits ? { splits } : {}),
        ...(doc.reverseCharge ? { selbstGeschuldet: (amounts.get(doc.id) ?? []).map((a) => a.tax) } : {}),
        ...(effects.size > 0 ? { effects } : {}),
        ...(gebucht ? { zahlungen: gebucht } : {}),
      });
    }
  }
  return result;
}

/**
 * Wirkung einer Teilzahlung auf einen Beleg, gerechnet wie computeEuer.
 *
 * #2041: Mit den gebuchten Zeilen (`zahlungen`) übernimmt die EÜR die Rundung aus dem Journal statt sie aus den Zeilen der
 * Aufteilung nachzurechnen. Der Anteil einer Zahlung ist der Stand der EÜR nach ihr abzüglich des Stands davor: So rundet
 * die 70-%-Grenze der Bewirtung einmal auf dem gebuchten Betrag und nicht je Rate neu, und alle Zahlungen zusammen ergeben
 * genau die Buchung, an der sie hängen.
 */
export function belegTeilzahlung(
  year: number,
  beleg: BelegNebenbuch,
  paid: number,
  summe: EuerAusJournal = leereEuerAusJournal(),
  eventId?: string,
): EuerAusJournal {
  const z = beleg.zahlungen;
  const stand = z && eventId ? z.staende.get(eventId) : undefined;
  if (z && stand) {
    const euer = (ausgeglichen: number) =>
      euerAusZeilen(
        z.kontenrahmen,
        zahlungsAnteil(z.kontenrahmen, z.zeilen, z.gesamt, -ausgeglichen),
        beleg.category === "anlage" ? "anlage" : "sonst",
        leereEuerAusJournal(),
      );
    const nach = euer(stand.danach);
    const vor = euer(stand.bisher);
    for (const [key, betrag] of Object.entries(nach.zeilen) as [keyof EuerAusJournal["zeilen"], number][])
      summe.zeilen[key] = (summe.zeilen[key] ?? 0) + betrag;
    for (const [key, betrag] of Object.entries(vor.zeilen) as [keyof EuerAusJournal["zeilen"], number][]) summe.zeilen[key] = (summe.zeilen[key] ?? 0) - betrag;
    summe.bewirtungNichtAbziehbar += nach.bewirtungNichtAbziehbar - vor.bewirtungNichtAbziehbar;
    summe.gewerbesteuerNichtAbziehbar += nach.gewerbesteuerNichtAbziehbar - vor.gewerbesteuerNichtAbziehbar;
    // Geparkte Vorsteuer zählt nur, soweit der Ausgleich sie umbucht; vorsteuerAnteile bucht den kumulierten Satzanteil
    // (paidTaxShares), und denselben Betrag trägt die EÜR. Eine anteilige Verteilung der geparkten Zeile wiche davon ab.
    const effect = eventId ? beleg.effects?.get(eventId) : undefined;
    if (z.geparkt && effect) {
      const gelesen = (nach.zeilen.vorsteuer ?? 0) - (vor.zeilen.vorsteuer ?? 0);
      summe.zeilen.vorsteuer = (summe.zeilen.vorsteuer ?? 0) - gelesen + effect.vorsteuer;
    }
    return summe;
  }
  const effect = eventId ? beleg.effects?.get(eventId) : undefined;
  const payment: EuerPayment = { kind: "document", date: `${year}-06-30`, paid, ...beleg, ...(effect ? { effect } : {}) };
  const result = computeEuer(year, [payment]);
  for (const l of [...result.einnahmen, ...result.ausgaben]) if (l.amount !== 0) summe.zeilen[l.key] = (summe.zeilen[l.key] ?? 0) + l.amount;
  summe.bewirtungNichtAbziehbar += result.bewirtungNichtAbziehbar;
  return summe;
}

/**
 * Zeilen, die Haben für eine aus Lexoffice übernommene Rechnung bzw. einen übernommenen Beleg buchen würde: Deren Buchung
 * steht gegen den Saldenvortrag (Erlös bzw. Aufwand stehen in den alten Büchern), in Haben fließt aber erst die Zahlung.
 * Gebaut mit denselben Buchungsfunktionen aus Summen und Angaben des Nebenbuchs; null, wenn sie fehlen.
 */
export async function uebernommeneZeilen(
  q: Db | Tx,
  typ: "invoice" | "document",
  id: string,
  kr: Kontenrahmen,
): Promise<{ zeilen: Zeile[]; gesamt: number } | null> {
  if (typ === "invoice") {
    const totals = (await invoiceTotalsById([id], q)).get(id);
    const [invoice] = await q.select({ treatment: schema.invoices.taxTreatment }).from(schema.invoices).where(eq(schema.invoices.id, id));
    if (!totals || !invoice) return null;
    const lines = invoicePosting(totals, kr, "soll", invoice.treatment as TaxTreatment);
    return {
      zeilen: lines.filter((z) => !offenerPosten(kr, z)),
      gesamt: lines.filter((z) => offenerPosten(kr, z)).reduce((s, z) => s + z.debit - z.credit, 0),
    };
  }
  const d = schema.documents;
  const [doc] = await q
    .select({
      vorsteuerAbzug: d.vorsteuerAbzug,
      vorsteuerAnteil: d.vorsteuerAnteil,
      privateShare: d.privateShare,
      reverseCharge: d.reverseCharge,
    })
    .from(d)
    .where(eq(d.id, id));
  // Übernommene Belege tragen eine Kategorie (legacy-open.ts); ohne eine lässt sich die Buchung nicht nachbauen
  const category = belegKategorie(await loadPositionen(id, q));
  if (!doc || !category || !(category in EXPENSE_CATEGORIES)) return null;
  const amounts = await q.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
  const totals = totalsFromTaxes(
    amounts.map((a) => ({ rate: a.taxRate, base: a.net, tax: a.tax, vorsteuerAnteil: gespeicherterAnteil(doc, a.vorsteuerAnteil) })),
  );
  // § 13b und Erwerb: gezahlt ist nur netto (documentPosting)
  const gezahlt = doc.reverseCharge ? { ...totals, gross: totals.net } : totals;
  const lines = documentPosting(gezahlt, category, kr, "einzelunternehmen", "bank", gespeicherterAnteil(doc), undefined, doc.privateShare, doc.reverseCharge);
  return { zeilen: lines.filter((z) => !offenerPosten(kr, z)), gesamt: lines.filter((z) => offenerPosten(kr, z)).reduce((s, z) => s + z.debit - z.credit, 0) };
}
