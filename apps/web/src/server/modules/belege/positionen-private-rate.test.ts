import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Der Privatanteil-Satz an der Entnahme-Zeile des Belegs (#2623, document_splits.private_rate): Er wird beim Speichern
 * mitgeschrieben und beim Laden mitgeliefert; die Rückrechnung in privatanteile.ts bleibt für Belege aus der Zeit davor.
 * Telefon 30,00 € netto, davon 81,63 % privat.
 */

describe.skipIf(!testDatabaseUrl)("Privatanteil-Satz an der Entnahme (Postgres)", () => {
  let documents: typeof import("./documents.ts");
  let positionenModul: typeof import("./positionen.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let fileSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    positionenModul = await import("./positionen.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset() {
    await leeren(sql)`truncate document_cancellations, write_offs, allocations, bank_transactions, bank_imports, bank_accounts, cash_entries,
      journal_lines, journal_entries, document_splits, document_amounts, documents, recurring_documents, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'soll', 'SKR03', false)`;
  }

  type Eingabe = Parameters<typeof documents.updateDocument>[2];

  const position = (category: string, net: number, extra: { parentId?: number; privateRate?: number } = {}) => ({
    category,
    ownAccountId: null,
    taxRate: 1900,
    net,
    description: "",
    parentId: extra.parentId ?? null,
    ...(extra.privateRate === undefined ? {} : { privateRate: extra.privateRate }),
  });

  /** Telefon 30,00 € und 5,70 € Steuer, davon 24,49 € + 4,65 € privat (81,63 %) */
  const mitSatz = () => [position("telefon", 551), position("privatentnahme", 2_449, { parentId: 1, privateRate: 8_163 })];

  const eingabe = (positionen: unknown[]) =>
    ({
      supplierName: "Funknetz Mobil GmbH",
      supplierUstId: "",
      invoiceNumber: `MF-${fileSeq}`,
      documentDate: "2026-09-15",
      dueDate: null,
      category: null,
      payment: "bank",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: 3_000, tax: 570 }],
      positions: positionen,
    }) as Eingabe;

  const datei = () => {
    fileSeq++;
    return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x52, fileSeq % 256, Math.floor(fileSeq / 256), 91]);
  };

  async function beleg(positionen: unknown[]) {
    const { id } = await documents.uploadDocument(actor, { bytes: datei(), filename: `privat-${fileSeq}.jpg` });
    await documents.updateDocument(actor, id, eingabe(positionen));
    return id;
  }

  it("schreibt den Satz an die Entnahme und liefert ihn beim Laden zurück", async () => {
    await reset();
    const id = await beleg(mitSatz());
    const [betrieb, entnahme] = await positionenModul.loadPositionen(id);
    expect([betrieb!.category, betrieb!.privateRate ?? null]).toEqual(["telefon", null]);
    expect([entnahme!.category, entnahme!.privateRate]).toEqual(["privatentnahme", 8_163]);
  });

  it("ein Beleg aus der Zeit davor trägt keinen Satz (null) und bleibt so", async () => {
    await reset();
    const id = await beleg([position("telefon", 551), position("privatentnahme", 2_449, { parentId: 1 })]);
    expect((await positionenModul.loadPositionen(id))[1]!.privateRate ?? null).toBeNull();
  });

  it("der Satz überlebt Speichern und erneutes Laden", async () => {
    await reset();
    const id = await beleg(mitSatz());
    const gelesen = await positionenModul.loadPositionen(id);
    const { withActor } = await import("../../db/actor.ts");
    await withActor(actor, (tx) => positionenModul.schreibePositionen(tx, id, positionenModul.ohnePlatz(gelesen)));
    expect(await sql`select category, private_rate from document_splits where document_id = ${id} order by position`).toEqual([
      { category: "telefon", private_rate: null },
      { category: "privatentnahme", private_rate: 8_163 },
    ]);
  });

  it("weist einen Satz an einer betrieblichen Position ab", async () => {
    await reset();
    await expect(beleg([position("telefon", 3_000, { privateRate: 8_163 }), position("privatentnahme", 1, { parentId: 1 })])).rejects.toThrow(
      "Der Privatanteil-Satz steht nur an einer Entnahme.",
    );
  });
});
