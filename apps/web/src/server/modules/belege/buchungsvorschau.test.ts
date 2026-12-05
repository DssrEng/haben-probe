import type { ExpenseCategory } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { LAUT_BELEG } from "./laut-beleg.ts";

/*
 * „So wird gebucht“ (#1975): Die Vorschau rechnet aus dem Stand des Formulars dieselben Zeilen, die das Buchen schreibt,
 * ohne zu speichern. Telefonrechnung wie im Entwurf: Tarif 29,40 €, Datenoption 8,32 €, Ausland 0,85 € netto zu 19 %,
 * der Tarif mit 14,00 € brutto privat (11,76 € netto, 2,24 € Steuer).
 */

const KONTEN = {
  SKR03: { telefon: "4920", internet: "4925", vorsteuer: "1576", privat: "1800", verbindlichkeiten: "1600" },
  SKR04: { telefon: "6805", internet: "6810", vorsteuer: "1406", privat: "2100", verbindlichkeiten: "3300" },
} as const;

describe.skipIf(!testDatabaseUrl)("Buchungsvorschau eines Belegs (Postgres, #1975)", () => {
  let documents: typeof import("./documents.ts");
  let vorschau: typeof import("./buchungsvorschau.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    vorschau = await import("./buchungsvorschau.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04") {
    await leeren(sql)`truncate document_cancellations, write_offs, allocations, cash_entries, journal_lines, journal_entries,
      document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'soll', ${kontenrahmen}, false)`;
  }

  type Eingabe = Parameters<typeof documents.updateDocument>[2];

  const position = (category: ExpenseCategory, net: number, extra: { tax?: number; parentId?: number; description?: string } = {}) => ({
    category,
    taxRate: 1900,
    net,
    tax: extra.tax ?? null,
    description: extra.description ?? "",
    parentId: extra.parentId ?? null,
  });

  const eingabe = (fall: Partial<Eingabe> = {}) =>
    ({
      supplierName: "Funknetz Mobil GmbH",
      supplierUstId: "",
      invoiceNumber: `MF-${seq}`,
      documentDate: "2026-11-04",
      dueDate: null,
      category: null,
      ownAccountId: null,
      payment: "bank",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      positions: [
        position("telefon", 2_940 - 1_176, { description: "Tarif Business M" }),
        position("internet", 832, { description: "Datenoption 10 GB" }),
        position("telefon", 85, { description: "Verbindungen Ausland" }),
        position("privatentnahme", 1_176, { tax: 224, parentId: 1 }),
      ],
      amounts: [{ taxRate: 1900, net: 0, tax: 733 }],
      statedGross: 4_590,
      ...fall,
    }) as Eingabe;

  async function beleg(fall: Partial<Eingabe> = {}) {
    seq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, seq % 256, Math.floor(seq / 256), 72]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `vorschau-${seq}.jpg` });
    await documents.updateDocument(actor, id, eingabe(fall));
    return id;
  }

  const gebucht = async (id: string) =>
    (
      await sql<{ account: string; debit: string; credit: string }[]>`
        select l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_type = 'document' and e.source_id = ${id}`
    )
      .map((l) => ({ account: l.account, debit: Number(l.debit), credit: Number(l.credit) }))
      .filter((l) => l.debit !== 0 || l.credit !== 0);

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`zeigt genau die Zeilen, die das Buchen schreibt, mit Namen (${kontenrahmen})`, async () => {
      await reset(kontenrahmen);
      const k = KONTEN[kontenrahmen];
      const id = await beleg();
      const ergebnis = await vorschau.buchungsvorschau(id, eingabe());
      if (!("zeilen" in ergebnis)) throw new Error(ergebnis.problem);
      await documents.bookDocument(actor, id);
      // Das Journal hält keine Reihenfolge der Zeilen fest
      const sortiert = <Z extends { account: string; debit: number }>(zeilen: Z[]) =>
        [...zeilen].sort((a, b) => a.account.localeCompare(b.account) || a.debit - b.debit);
      expect(sortiert(ergebnis.zeilen.map(({ account, debit, credit }) => ({ account, debit, credit })))).toEqual(sortiert(await gebucht(id)));
      // Aufwand nur betrieblich, Vorsteuer ohne den privaten Teil, die Entnahme brutto
      const soll = (account: string) => ergebnis.zeilen.filter((z) => z.account === account).reduce((s, z) => s + z.debit, 0);
      expect(soll(k.telefon)).toBe(1_764 + 85);
      expect(soll(k.internet)).toBe(832);
      expect(soll(k.vorsteuer)).toBe(733 - 224);
      expect(soll(k.privat)).toBe(1_400);
      expect(ergebnis.zeilen.find((z) => z.account === k.verbindlichkeiten)).toMatchObject({ credit: 4_590, debit: 0 });
      expect(ergebnis.zeilen.find((z) => z.account === k.vorsteuer)?.name).toMatch(/Vorsteuer/);
    });
  }

  it("rechnet mit dem Stand des Formulars und speichert nichts", async () => {
    await reset("SKR03");
    const id = await beleg();
    const [vorher] = await sql<{ updated_at: Date }[]>`select updated_at from documents where id = ${id}`;
    const ergebnis = await vorschau.buchungsvorschau(
      id,
      eingabe({ positions: [position("internet", 10_000)], amounts: [{ taxRate: 1900, net: 0, tax: 1_900 }] }),
    );
    expect(ergebnis).toEqual({
      kontenrahmen: "SKR03",
      zeilen: [
        { account: "4925", name: expect.any(String), debit: 10_000, credit: 0 },
        { account: "1576", name: expect.any(String), debit: 1_900, credit: 0 },
        { account: "1600", name: expect.any(String), debit: 0, credit: 11_900 },
      ],
    });
    const [nachher] = await sql<{ updated_at: Date }[]>`select updated_at from documents where id = ${id}`;
    expect(nachher!.updated_at).toEqual(vorher!.updated_at);
    expect(await sql`select 1 from document_splits where document_id = ${id} and category = 'internet' and net = 10000`).toHaveLength(0);
  });

  it("nennt den Grund, wenn sich so nicht buchen lässt", async () => {
    await reset("SKR03");
    const id = await beleg();
    const ergebnis = await vorschau.buchungsvorschau(
      id,
      eingabe({
        reverseCharge: "ig_erwerb",
        positions: [position("wareneinkauf", 10_000), position("buero", 5_000)],
        amounts: [{ taxRate: 1900, net: 0, tax: 0 }],
      }),
    );
    expect(ergebnis).toEqual({ problem: expect.stringMatching(/Erwerb/) });
  });

  it("ohne Belegdatum nennt sie, was zum Buchen fehlt", async () => {
    await reset("SKR03");
    const id = await beleg();
    expect(await vorschau.buchungsvorschau(id, eingabe({ documentDate: null }))).toEqual({
      problem: expect.stringMatching(/^Noch nicht bereit: .*Belegdatum/),
    });
  });

  it("ein im Formular verworfener Satz laut Beleg fällt beim Speichern aus der Auslesung, die übrigen bleiben", async () => {
    await reset("SKR03");
    const id = await beleg();
    await sql`update documents set extracted_by = 'ki', extraction = ${JSON.stringify({ [LAUT_BELEG]: { gesamt: 4_590, steuer: { 1900: 733, 700: 733 }, zeilen: true } })}::jsonb where id = ${id}`;
    await documents.updateDocument(actor, id, eingabe({ lautBelegVerworfen: [700] }));
    const [doc] = await sql<{ extraction: Record<string, unknown> }[]>`select extraction from documents where id = ${id}`;
    expect(doc!.extraction[LAUT_BELEG]).toEqual({ gesamt: 4_590, steuer: { 1900: 733 }, zeilen: true });
  });
});
