import {
  ACCOUNTS,
  documentEuerEffects,
  euerAusZeilen,
  leereEuerAusJournal,
  zahlungsAnteil,
  type DocumentEuerEffect,
  type EuerAusJournal,
  type EuerPayment,
  type ExpenseCategory,
  type Kontenrahmen,
} from "@haben/core";
import { inArray, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { auswertungsKontierung, positionenJeBeleg } from "../belege/index.ts";
import { loadOwnAccountNumbers } from "../eigene-konten/index.ts";
import { documentsMitEntnahme } from "../umsatzsteuer/index.ts";
import { documentTotalsById } from "./euer-belege.ts";
import { buchungenJe, offenerPosten, type Zeile } from "./euer-journal-buchungen.ts";

/** Die gebuchten Zeilen eines Belegs samt Zahlungsständen, aus denen die EÜR ihren Anteil liest (#2041) */
export interface BelegZahlungsanteile {
  kontenrahmen: Kontenrahmen;
  /** Beleg der Kategorie Anlage: sein Aufwand wirkt über die AfA, nicht in der EÜR */
  anlage: boolean;
  /** Zeilen der Buchung ohne offene Posten, das Zwischenkonto als Vorsteuer (wie euer-journal-wirkung) */
  zeilen: Zeile[];
  /** Offener Posten der Buchung, mit dem Vorzeichen, das auch `zahlungsAnteil` erwartet */
  gesamt: number;
  /**
   * Die Vorsteuer stand beim Buchen auf dem Zwischenkonto. Sie zählt in der EÜR nur, soweit ein Ausgleich sie umbucht
   * (vorsteuerAnteile); dann ist dessen Betrag maßgeblich und nicht eine anteilige Verteilung der geparkten Zeile.
   */
  geparkt: boolean;
  /** Je Ausgleich der ausgeglichene Stand davor und danach; der Anteil selbst ist die Differenz der beiden Stände */
  staende: Map<string, { bisher: number; danach: number }>;
}

/**
 * Teilabzüge und Belege mit Entnahmezeile über alle bisherigen Zahlungen fortschreiben, auch über den Jahreswechsel. Gelesen werden ausschließlich
 * vorhandene Zuordnungen, Verrechnungen und Kursdifferenzen; Skonto ist keine EÜR-Zahlung. Es wird nichts gespeichert.
 *
 * Zurück kommen zwei Lesarten derselben Zahlungen: `effects` rechnet den Zahlungsanteil aus den Zeilen der Aufteilung nach
 * (documentEuerEffects, für die Nebenbücher des Abgleichs), `anteile` liest ihn aus den gebuchten Journalzeilen (#2041).
 */
export async function belegZahlungsWirkungen(
  q: Db | Tx,
  ids: string[],
): Promise<{ effects: Map<string, DocumentEuerEffect>; anteile: Map<string, BelegZahlungsanteile> }> {
  const result = new Map<string, DocumentEuerEffect>();
  const anteile = new Map<string, BelegZahlungsanteile>();
  if (ids.length === 0) return { effects: result, anteile };
  const { totals, selbstGeschuldet } = await documentTotalsById(ids, q);
  // Kumuliert fortgeschrieben werden Teilabzüge und Belege mit Entnahmezeile (#1975): Je Zahlung gerundet ergäben ihre
  // Zeilen über mehrere Raten einen Cent mehr oder weniger Aufwand als die Vollzahlung.
  const mitEntnahme = await documentsMitEntnahme(ids, q);
  const partial = ids.filter(
    (id) => mitEntnahme.has(id) || totals.get(id)?.taxes.some((t) => (t.vorsteuerAnteil ?? 0) > 0 && (t.vorsteuerAnteil ?? 10_000) < 10_000),
  );
  if (partial.length === 0) return { effects: result, anteile };
  const d = schema.documents;
  const docs = await q.select({ id: d.id, privateShare: d.privateShare }).from(d).where(inArray(d.id, partial));
  // Mit Kontonummer der eigenen Sachkonten: Die EÜR rundet Bewirtung je Journalzeile wie die Buchung (#1975)
  const eigene = await loadOwnAccountNumbers(q);
  const positionen = await positionenJeBeleg(partial, q);
  // Die gebuchten Zeilen des Belegs, mit Kontonummer der eigenen Sachkonten aufgelöst (buchungenJe) und dem Zwischenkonto
  // als Vorsteuer, wie euer-journal-wirkung sie liest
  const gebucht = await buchungenJe(q, "document", partial);
  // Wie das bestehende Journalmodell (#864): Gegenzeilen wirken an a.date, sonst gilt der Bankbuchungstag.
  // § 11 Abs. 2 EStG betrifft das Abflussjahr; spätere Aufhebungen dürfen frühere Zahlungsanteile nicht neu runden.
  // Quelle: https://www.gesetze-im-internet.de/estg/__11.html
  const history = await q.execute<{ id: string; document_id: string; paid: number; reverses_id: string | null }>(sql`
    select id, document_id, paid, reverses_id from (
      select a.id, a.document_id, -a.amount as paid, a.reverses_id, coalesce(a.date, b.booking_date) as datum, a.created_at
        from allocations a join bank_transactions b on b.id = a.transaction_id
       where ${inArray(sql`a.document_id`, partial)} and a.kind = 'document'
      union all
      select id, document_id, -amount, reverses_id, date, created_at from document_settlements
       where ${inArray(schema.documentSettlements.documentId, partial)}
      union all
      select id, document_id, -amount, reverses_id, date, created_at from write_offs
       where ${inArray(schema.writeOffs.documentId, partial)} and kind = 'kursdifferenz'
    ) zahlungen order by datum, created_at, id`);
  for (const doc of docs) {
    // § 13b: die Zeilen behalten ihre Steuer; die EÜR rechnet mit selbstGeschuldet nur netto (euer-beleg.ts, #1975)
    const { category, splits: lines } = auswertungsKontierung(positionen.get(doc.id) ?? [], eigene);
    const payment: Extract<EuerPayment, { kind: "document" }> = {
      kind: "document",
      date: "",
      paid: 0,
      totals: totals.get(doc.id)!,
      privateShare: doc.privateShare,
      category,
      ...(lines ? { splits: lines } : {}),
      ...(selbstGeschuldet.has(doc.id) ? { selbstGeschuldet: selbstGeschuldet.get(doc.id)! } : {}),
    };
    const events = [...history].filter((h) => h.document_id === doc.id).map((h) => ({ id: h.id, paid: h.paid, reversesId: h.reverses_id }));
    for (const [id, effect] of documentEuerEffects(payment, events)) result.set(id, effect);
    // Nur ein Beleg mit Entnahmezeile liest die gebuchten Zeilen (#2041): Ein Beleg ohne sie rechnet unverändert über den
    // Nebenbuchweg, damit sich an bestehenden Zahlen nichts verschiebt (Akzeptanzkriterium 3)
    if (!mitEntnahme.has(doc.id)) continue;
    // Dieselben Zahlungen als Stand auf den gebuchten Zeilen: Der Rest der Rundung bleibt in der Zeile, in der er gebucht
    // ist, und der Anteil jeder Zeile ergibt über alle Zahlungen zusammen genau ihre Buchung
    const buchungenDesBelegs = gebucht.get(doc.id) ?? [];
    const kontenrahmen = buchungenDesBelegs[0]?.kontenrahmen ?? "SKR03";
    const a = ACCOUNTS[kontenrahmen];
    const alle = buchungenDesBelegs.flatMap((b) => b.zeilen);
    const zeilen = alle
      .filter((z) => !offenerPosten(kontenrahmen, z))
      .map((z) => (z.account === a.vorsteuerNochNichtAbziehbar ? { ...z, account: a.vorsteuer[1900] } : z));
    const geparkt = alle.some((z) => z.account === a.vorsteuerNochNichtAbziehbar);
    // `zahlungsAnteil` erwartet den ausgeglichenen Betrag im Vorzeichen des offenen Postens (Verbindlichkeit negativ);
    // paid zählt positiv, deshalb dreht der Aufruf das Vorzeichen
    const gesamt = alle.filter((z) => offenerPosten(kontenrahmen, z)).reduce((sum, z) => sum + z.debit - z.credit, 0);
    const staende = new Map<string, { bisher: number; danach: number }>();
    let bezahlt = 0;
    for (const event of events) {
      const bisher = bezahlt;
      bezahlt += event.paid;
      staende.set(event.id, { bisher, danach: bezahlt });
    }
    anteile.set(doc.id, { kontenrahmen, anlage: category === "anlage", zeilen, gesamt, geparkt, staende });
    // Dieselbe Rundung für den Nebenbuchweg: Abgleich und euerForYear (computeEuer) lesen `effects`, und beide
    // EÜR-Rechnungen müssen dasselbe sagen (#2041). Die gebuchte Vorsteuer bleibt die des Ausgleichs.
    const euer = (ausgeglichen: number) =>
      euerAusZeilen(
        kontenrahmen,
        zahlungsAnteil(kontenrahmen, zeilen, gesamt, -ausgeglichen),
        category === "anlage" ? "anlage" : "sonst",
        leereEuerAusJournal(),
      );
    for (const [id, stand] of staende) {
      const nach = euer(stand.danach);
      const vor = euer(stand.bisher);
      const delta = (key: keyof EuerAusJournal["zeilen"]) => (nach.zeilen[key] ?? 0) - (vor.zeilen[key] ?? 0);
      const kategorien = new Set([...Object.keys(nach.zeilen), ...Object.keys(vor.zeilen)]);
      result.set(id, {
        expenses: [...kategorien]
          .filter((key) => key.startsWith("ausgabe:") && delta(key as keyof EuerAusJournal["zeilen"]) !== 0)
          .map((key) => ({ category: key.slice("ausgabe:".length) as ExpenseCategory, amount: delta(key as keyof EuerAusJournal["zeilen"]) })),
        vorsteuer: geparkt ? (result.get(id)?.vorsteuer ?? 0) : delta("vorsteuer"),
        bewirtungNichtAbziehbar: nach.bewirtungNichtAbziehbar - vor.bewirtungNichtAbziehbar,
        privateUst: delta("vereinnahmteUst"),
      });
    }
  }
  return { effects: result, anteile };
}
