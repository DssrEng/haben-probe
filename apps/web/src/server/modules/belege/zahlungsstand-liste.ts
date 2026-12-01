import { and, eq, inArray } from "drizzle-orm";
import { type BelegZahlung, belegZahlungsstand } from "../../../lib/belegliste.ts";
import { db, schema } from "../../db/index.ts";
import { documentLastSettledOn, paidByTarget } from "../rechnungen/index.ts";

/**
 * Zahlungsstand je Zeile der Belegliste (#2187): für gebuchte, nicht stornierte Belege über das Geschäftskonto, sonst null.
 * Für alle Zeilen vor dem Sortieren, weil die Liste nach dem angezeigten Wort sortiert; zwei Abfragen über alle Belege.
 */
export async function mitZahlungsstand<T extends { id: string; status: "neu" | "gebucht"; cancelledOn: string | null; gross: number | null }>(
  rows: T[],
): Promise<(T & { zahlung: BelegZahlung | null })[]> {
  const gebucht = rows.filter((r) => r.status === "gebucht" && r.cancelledOn === null).map((r) => r.id);
  const bank =
    gebucht.length === 0
      ? []
      : await db
          .select({ id: schema.documents.id, dueDate: schema.documents.dueDate })
          .from(schema.documents)
          .where(and(inArray(schema.documents.id, gebucht), eq(schema.documents.payment, "bank")));
  const ids = bank.map((b) => b.id);
  const [erledigt, letzte] = await Promise.all([paidByTarget("document_id", ids), documentLastSettledOn(ids)]);
  const faellig = new Map(bank.map((b) => [b.id, b.dueDate]));
  return rows.map((r) => {
    if (!faellig.has(r.id)) return { ...r, zahlung: null };
    const paid = erledigt.get(r.id) ?? 0;
    const brutto = r.gross ?? 0;
    return {
      ...r,
      zahlung: {
        stand: belegZahlungsstand(brutto, paid),
        bezahlt: paid === 0 ? 0 : -paid,
        brutto,
        am: paid === 0 ? null : (letzte.get(r.id) ?? null),
        faellig: faellig.get(r.id) ?? null,
      },
    };
  });
}
