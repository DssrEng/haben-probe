import { PERSONENKONTO_LABEL, type PersonenkontoRolle } from "@haben/core";
import { and, eq } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";

/*
 * Freigehaltene Personenkonten (Refs #2315): Debitoren und Kreditoren gelöschter Kontakte aus einem Umzug. Kein Kontakt in
 * Haben trägt sie, bei der Steuerberatung stehen darunter aber noch Buchungen des alten Partners. Haben vergibt sie deshalb
 * nie, weder automatisch noch von Hand noch aus einem Import; die Tabelle wächst nur.
 */

export type ReservedLedgerAccount = { role: PersonenkontoRolle; number: number; source: string; partnerName: string | null };

const SOURCE_LABEL: Record<string, string> = { sevdesk: "sevDesk" };

const partner = (r: ReservedLedgerAccount) => (r.partnerName ? `dem gelöschten Kontakt „${r.partnerName}“` : "einem gelöschten Kontakt");
const source = (r: ReservedLedgerAccount) => SOURCE_LABEL[r.source] ?? r.source;

/** Für eine Fehlermeldung, etwa „Kreditor 70003 ist freigehalten: In sevDesk gehörte sie dem gelöschten Kontakt „…“.“ */
export const reservedProblem = (r: ReservedLedgerAccount) =>
  `${PERSONENKONTO_LABEL[r.role]} ${r.number} ist freigehalten: In ${source(r)} gehörte sie ${partner(r)}.`;

/** Für „Die Nummer gehört in Haben zu …“ */
export const reservedOwner = (r: ReservedLedgerAccount) => `${partner(r)} aus ${source(r)} (freigehalten)`;

export async function reservedLedgerAccount(q: Db | Tx, role: PersonenkontoRolle, number: number): Promise<ReservedLedgerAccount | null> {
  const t = schema.reservedLedgerAccounts;
  const [row] = await q
    .select({ role: t.role, number: t.number, source: t.source, partnerName: t.partnerName })
    .from(t)
    .where(and(eq(t.role, role), eq(t.number, number)));
  return row ?? null;
}

/** Wirft mit `fail`, wenn eine der Nummern freigehalten ist */
export async function assertNotReserved(
  q: Db | Tx,
  numbers: { debitorNr?: number | null; kreditorNr?: number | null },
  fail: (message: string, rolle: PersonenkontoRolle) => Error,
): Promise<void> {
  for (const rolle of ["debitor", "kreditor"] as const) {
    const nr = numbers[`${rolle}Nr`];
    if (nr == null) continue;
    const reserved = await reservedLedgerAccount(q, rolle, nr);
    if (reserved) throw fail(reservedProblem(reserved), rolle);
  }
}

/**
 * Für Anlegen und Ändern eines Kontakts, auch von Hand: Eine neue Nummer darf nicht freigehalten sein. Die Sperre der
 * Firmenzeile reiht das wie bei der Vergabe (personenkonten-vergabe.ts) hinter einen Umzug, der gerade freihält.
 */
export async function assertLedgerAccountsFree(
  tx: Tx,
  values: { debitorNr?: number | null; kreditorNr?: number | null },
  before: { debitorNr: number | null; kreditorNr: number | null } | null,
  fail: (message: string, rolle: PersonenkontoRolle) => Error,
): Promise<void> {
  const added = (rolle: PersonenkontoRolle) => {
    const nr = values[`${rolle}Nr`] ?? null;
    return nr !== null && nr !== before?.[`${rolle}Nr`] ? nr : null;
  };
  const numbers = { debitorNr: added("debitor"), kreditorNr: added("kreditor") };
  if (numbers.debitorNr === null && numbers.kreditorNr === null) return;
  await tx.select({ id: schema.company.id }).from(schema.company).where(eq(schema.company.id, 1)).for("update");
  await assertNotReserved(tx, numbers, fail);
}

/**
 * Zeilen eines Imports (CSV, DATEV-Stammdaten) mit freigehaltener Nummer bekommen einen Fehler, damit die Vorschau sie
 * zeigt, statt dass erst das Übernehmen scheitert.
 */
export async function markReserved<R extends { value: { debitorNr?: number | null; kreditorNr?: number | null } | null; errors: readonly string[] }>(
  q: Db | Tx,
  rows: readonly R[],
): Promise<R[]> {
  const t = schema.reservedLedgerAccounts;
  const all = await q.select({ role: t.role, number: t.number, source: t.source, partnerName: t.partnerName }).from(t);
  if (all.length === 0) return [...rows];
  const byKey = new Map(all.map((r) => [`${r.role}:${r.number}`, r]));
  return rows.map((row) => {
    const problems = (["debitor", "kreditor"] as const).flatMap((rolle) => {
      const nr = row.value?.[`${rolle}Nr`];
      const reserved = nr == null ? undefined : byKey.get(`${rolle}:${nr}`);
      return reserved ? [reservedProblem(reserved)] : [];
    });
    return problems.length === 0 ? row : { ...row, value: null, errors: [...row.errors, ...problems] };
  });
}

/**
 * Nummern gelöschter Kontakte freihalten; schon freigehaltene bleiben, wie sie sind. Gibt die neu freigehaltenen zurück.
 * Der Aufrufer prüft vorher, dass kein Kontakt sie trägt, und hält die Sperre der Firmenzeile wie bei der Vergabe.
 */
export async function reserveLedgerAccounts(tx: Tx, entries: readonly ReservedLedgerAccount[]): Promise<number> {
  if (entries.length === 0) return 0;
  const inserted = await tx
    .insert(schema.reservedLedgerAccounts)
    .values(entries.map((e) => ({ ...e })))
    .onConflictDoNothing({ target: [schema.reservedLedgerAccounts.role, schema.reservedLedgerAccounts.number] })
    .returning({ id: schema.reservedLedgerAccounts.id });
  return inserted.length;
}
