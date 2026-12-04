// Eigenes Sachkonto je Bankkonto (#1853): wählen beim Anlegen, ändern nur vor der ersten Buchung

import { BANK_SACHKONTO_MAX, bankSachkonto, type Kontenrahmen } from "@haben/core";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, type Tx } from "../../db/index.ts";
import { BankError } from "./bank-error.ts";

/**
 * Abstand des Bank-Sachkontos zur Bank, 1 bis 89 (SKR03 1201–1289, SKR04 1801–1889); null bucht ein Bankkonto auf die Bank
 * 1200 bzw. 1800 und einen Zahlungsdienstleister auf sein Verrechnungskonto (1361 … bzw. 1461 …)
 */
export const bankLedgerIndexSchema = z.number().int().min(1).max(BANK_SACHKONTO_MAX).nullable();

type Konto = { id: string; name: string; purpose: string; ledgerIndex: number | null; bankLedgerIndex: number | null };

/**
 * Ob das Geldkonto fest ist: Ein Umsatz ist zugeordnet (also gebucht) oder es gibt einen Anfangsbestand. Dieselbe Prüfung
 * macht der Trigger bank_accounts_geldkonto_fest (0416) ein zweites Mal.
 */
export async function geldkontoFest(tx: Pick<Tx, "execute">, accountId: string): Promise<boolean> {
  const rows = await tx.execute<{ fest: boolean }>(sql`
    select exists (select 1 from allocations a join bank_transactions t on t.id = a.transaction_id where t.bank_account_id = ${accountId})
        or exists (select 1 from bank_opening_balances where bank_account_id = ${accountId}) as fest`);
  return rows[0]?.fest === true;
}

/** Kein anderes Konto bucht schon auf dieses Bank-Sachkonto */
async function sachkontoFrei(tx: Tx, bankLedgerIndex: number, kontenrahmen: Kontenrahmen, ausser?: string) {
  const [belegt] = await tx
    .select({ name: schema.bankAccounts.name })
    .from(schema.bankAccounts)
    .where(and(eq(schema.bankAccounts.bankLedgerIndex, bankLedgerIndex), ausser ? ne(schema.bankAccounts.id, ausser) : undefined))
    .limit(1);
  if (belegt) throw new BankError(`Auf das Sachkonto ${bankSachkonto(kontenrahmen, bankLedgerIndex)} bucht schon das Konto „${belegt.name}“.`);
}

/** Erstes freies Verrechnungskonto eines Zahlungsdienstleisters; sperrt die Tabelle gegen eine gleichzeitige Vergabe */
export async function freierLedgerIndex(tx: Tx): Promise<number> {
  // Sperre gegen zwei gleichzeitige Anlagen mit derselben Nummer; die Spalte ist zusätzlich eindeutig
  await tx.execute(sql`lock table bank_accounts in share row exclusive mode`);
  const used = new Set(
    (await tx.select({ i: schema.bankAccounts.ledgerIndex }).from(schema.bankAccounts).where(isNotNull(schema.bankAccounts.ledgerIndex))).map((r) => r.i),
  );
  const ledgerIndex = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((i) => !used.has(i));
  if (!ledgerIndex) throw new BankError("Es gibt schon neun Zahlungsdienstleister; mehr Verrechnungskonten sieht Haben nicht vor.");
  return ledgerIndex;
}

/** Prüft die Wahl beim Anlegen: kein Bank-Sachkonto für ein privates Konto, keins doppelt */
export async function neuesSachkontoPruefen(tx: Tx, purpose: string, bankLedgerIndex: number | null, kontenrahmen: Kontenrahmen) {
  if (bankLedgerIndex === null) return;
  if (purpose === "privat") throw new BankError("Ein privates Konto bucht auf die Privatkonten, nicht auf ein eigenes Sachkonto.");
  await sachkontoFrei(tx, bankLedgerIndex, kontenrahmen);
}

/**
 * Geldkonto eines bestehenden Kontos nach „Name und Zweck“: undefined lässt es, wie es ist; ein privates Konto hat nie ein
 * Bank-Sachkonto. Ändert sich etwas, muss das Konto noch frei sein (geldkontoFest). Ein Zahlungsdienstleister bekommt mit
 * null wieder ein Verrechnungskonto und gibt es mit einem Bank-Sachkonto frei.
 */
export async function geldkontoAendern(
  tx: Tx,
  konto: Konto,
  purpose: string,
  gewaehlt: number | null | undefined,
  kontenrahmen: Kontenrahmen,
): Promise<{ ledgerIndex: number | null; bankLedgerIndex: number | null }> {
  const bankLedgerIndex = purpose === "privat" ? null : gewaehlt === undefined ? konto.bankLedgerIndex : gewaehlt;
  const bisher = { ledgerIndex: konto.ledgerIndex, bankLedgerIndex: konto.bankLedgerIndex };
  if (bankLedgerIndex === konto.bankLedgerIndex) return bisher;
  if (await geldkontoFest(tx, konto.id))
    throw new BankError("Das Sachkonto lässt sich nur ändern, solange kein Umsatz des Kontos zugeordnet ist und es keinen Anfangsbestand hat.");
  if (bankLedgerIndex !== null) await sachkontoFrei(tx, bankLedgerIndex, kontenrahmen, konto.id);
  if (konto.purpose !== "zahlungsdienstleister") return { ledgerIndex: null, bankLedgerIndex };
  return bankLedgerIndex === null ? { ledgerIndex: await freierLedgerIndex(tx), bankLedgerIndex: null } : { ledgerIndex: null, bankLedgerIndex };
}
