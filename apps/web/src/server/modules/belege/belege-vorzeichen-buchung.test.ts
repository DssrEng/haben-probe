import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * #2485 über die ganze Kette: Auslesung mit Vorzeichen je Betragszeile, Speichern, Buchen.
 *
 * Beispiel A aus dem Issue: Leistungen zu 19 % und daneben eine Gutschrift ohne Umsatzsteuer. Erwartet wird die
 * Vorsteuer, die die Rechnung ausweist (§ 15 Abs. 1 Satz 1 Nr. 1 UStG): 9,76 €, nicht −9,76 €. Der Aufwand mindert
 * sich um die Gutschrift.
 */

describe.skipIf(!testDatabaseUrl)("Gutschrift ohne Steuer neben 19 % bucht die ausgewiesene Vorsteuer (Postgres, #2485)", () => {
  let documents: typeof import("./index.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    vat = await import("../umsatzsteuer/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, cash_entries, journal_lines, journal_entries, document_splits, document_amounts, documents, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, 'einzelunternehmen')`;
  }

  /** Legt Beispiel A an und bucht es; gibt die Beleg-ID zurück. */
  async function belegBuchen() {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 7, 42]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: "vorzeichen-2485.jpg" });
    await documents.updateDocument(actor, id, {
      supplierName: "Musterlieferant GmbH",
      supplierUstId: "",
      invoiceNumber: "VZ-2485",
      documentDate: "2026-11-21",
      dueDate: null,
      category: "telefon",
      payment: "bank",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      // Netto 51,39 € + 9,76 € Steuer zu 19 %, daneben 240,00 € Gutschrift ohne Steuer
      amounts: [
        { taxRate: 1900, net: 5_139, tax: 976 },
        { taxRate: 0, net: -24_000, tax: 0 },
      ],
      ...({ statedGross: -17_885 } as Record<string, unknown>),
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  async function saldo(konto: string) {
    const [zeile] = await sql`select coalesce(sum(debit - credit), 0)::int as saldo from journal_lines where account = ${konto}`;
    return zeile?.saldo as number;
  }

  it("SKR03, Ist: Vorsteuer 9,76 € im Soll, Aufwand um die Gutschrift gemindert", async () => {
    await reset("SKR03", "ist");
    await belegBuchen();
    // 1576 ist im SKR03 die abziehbare Vorsteuer; sie steht im Soll, weil Haben sie als Forderung führt.
    expect(await saldo("1576")).toBe(976);
    // Kreditor: Haben schuldet nichts mehr, sondern hat 178,85 € gut (Soll).
    expect(await saldo("1600")).toBe(17_885);
    const figures = await vat.computeVatFigures({ year: 2026, month: 11 });
    expect(figures.kz66).toBe(976);
    // Keine Buchung mit negativer Vorsteuer, wie das Issue es verlangt.
    expect(figures.inputTax.every((z) => z.tax >= 0)).toBe(true);
  });

  it("SKR04, Soll: dieselbe Vorsteuer im Journal und in der Auswertung", async () => {
    await reset("SKR04", "soll");
    await belegBuchen();
    const figures = await vat.computeVatFigures({ year: 2026, month: 11 });
    expect(figures.kz66).toBe(976);
    expect(figures.inputTax.every((z) => z.tax >= 0)).toBe(true);
    // 1406 ist im SKR04 die abziehbare Vorsteuer.
    expect(await saldo("1406")).toBe(976);
  });
});
