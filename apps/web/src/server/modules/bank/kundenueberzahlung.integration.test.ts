import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Kundenüberzahlung (Postgres)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  it.each([
    ["SKR03", "ist", "1700", "1200"],
    ["SKR04", "soll", "3500", "1800"],
  ] as const)(
    "%s: Enum und Journalbuchungen für Eingang",
    async (rahmen, steuer, verb, bankkonto) => {
      await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      document_cancellations, document_settlements, document_amounts, document_splits, documents, company cascade`;
      await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
      payment_term_days, rechtsform, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'test@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', ${steuer}, ${rahmen}, 14, 'einzelunternehmen', false)`;
      const csv = (betrag: string) => ({
        filename: "auszug.csv",
        bytes: new TextEncoder().encode(
          `﻿"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n"10.09.26";"10.09.26";"Gebucht";"Kunde";"Testfirma";"Kundenüberzahlung";"Eingang";"DE02100100100006820101";"${betrag}";"";"";""\n`,
        ),
      });
      await bank.importStatement("test-user", csv("20,00"), null);
      const transaction = (await sql<{ id: string }[]>`select id from bank_transactions`)[0]!;
      await bank.allocate("test-user", { kind: "kundenueberzahlung", transactionId: transaction.id, amount: 2_000 });
      const rows = await sql<{ account: string; debit: number; credit: number }[]>`
      select l.account,l.debit,l.credit from journal_lines l join journal_entries e on e.id=l.entry_id
      join allocations a on a.id=e.source_id where e.source_type='allocation' and a.kind='kundenueberzahlung'`;
      expect(rows).toEqual([
        { account: bankkonto, debit: 2_000, credit: 0 },
        { account: verb, debit: 0, credit: 2_000 },
      ]);
    },
    30_000,
  );
});
