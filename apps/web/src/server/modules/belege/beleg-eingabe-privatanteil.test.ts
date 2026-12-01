import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Privatanteil je Aufteilungszeile (#2274): Die Aufteilung trägt ihren Privatanteil in Prozent an der Zeile. Haben spaltet
 * ihn beim Speichern ab wie am Beleg (belegAnteile: privat kaufmännisch gerundet, betrieblich der Rest) und legt die
 * Entnahme als eigene Position hinter ihre Zeile, mit Verweis. Gespeichert wird der Betrag, kein Prozentwert.
 *
 * Fall aus dem Plan: Telefon 8,52 € netto zu 40 %, Internet 33,61 € netto zu 25 %, beide 19 %, Beleg 42,13 € netto und
 * 8,01 € Vorsteuer. Betrieblich 5,11 € und 25,21 €, Entnahmen 3,41 € und 8,40 €; Vorsteuer betrieblich 5,76 €.
 */

describe.skipIf(!testDatabaseUrl)("Privatanteil je Aufteilungszeile (#2274, Postgres)", () => {
  let documents: typeof import("./documents.ts");
  let eingabe: typeof import("./beleg-eingabe.ts");
  let duplizieren: typeof import("./duplizieren.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let fileSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    eingabe = await import("./beleg-eingabe.ts");
    duplizieren = await import("./duplizieren.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Firmendaten; `privat` sind die Vorgaben der Firmendaten je Kategorie */
  async function reset(privat: Record<string, number> = {}) {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, private_shares)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'soll', 'SKR03', false, ${JSON.stringify(privat)}::jsonb)`;
  }

  type Eingabe = Parameters<typeof documents.updateDocument>[2];

  const felder = (extra: Partial<Eingabe>) =>
    ({
      supplierName: "Telekom Deutschland GmbH",
      supplierUstId: "",
      invoiceNumber: `PA-${fileSeq}`,
      documentDate: "2026-09-15",
      dueDate: null,
      category: null,
      payment: "bank",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      ...extra,
    }) as Eingabe;

  async function beleg(felderTeil: Partial<Eingabe>): Promise<string> {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x61, fileSeq % 256, Math.floor(fileSeq / 256), 23]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `privatanteil-${fileSeq}.jpg` });
    await documents.updateDocument(actor, id, felder(felderTeil));
    return id;
  }

  const speichern = (id: string, felderTeil: Partial<Eingabe>) => documents.updateDocument(actor, id, felder(felderTeil));

  const positionen = async (id: string) =>
    (await documents.getDocument(id))!.positionen.map(({ category, taxRate, net, tax, parentId }) => ({
      category,
      taxRate,
      net,
      tax,
      parentId: parentId ?? null,
    }));

  const saetze = async (id: string) => {
    const geladen = (await documents.getDocument(id))!;
    return geladen.amounts.map(({ taxRate, net, tax }) => ({ taxRate, net, tax }));
  };

  const TELEFON_INTERNET = [
    { category: "telefon" as const, taxRate: 1900 as const, net: 852 },
    { category: "internet" as const, taxRate: 1900 as const, net: 3_361 },
  ];
  const BETRAEGE = [{ taxRate: 1900 as const, net: 4_213, tax: 801 }];

  it("teilt je Zeile ab: vier Positionen mit zwei Entnahmen statt zwei Positionen", async () => {
    await reset({ telefon: 40, internet: 25 });
    const id = await beleg({ splits: TELEFON_INTERNET, amounts: BETRAEGE });
    expect(await positionen(id)).toEqual([
      { category: "telefon", taxRate: 1900, net: 511, tax: 97, parentId: null },
      { category: "privatentnahme", taxRate: 1900, net: 341, tax: 65, parentId: 1 },
      { category: "internet", taxRate: 1900, net: 2_521, tax: 479, parentId: null },
      { category: "privatentnahme", taxRate: 1900, net: 840, tax: 160, parentId: 3 },
    ]);
    // Die Vorsteuer des Betriebs ist 5,76 € statt der vollen 8,01 €
    expect((await positionen(id)).filter((p) => p.category !== "privatentnahme").reduce((s, p) => s + p.tax, 0)).toBe(576);
  });

  it("bucht den Prozentpfad: Entnahme brutto, Vorsteuer nur betrieblich", async () => {
    await reset({ telefon: 40, internet: 25 });
    const id = await beleg({ splits: TELEFON_INTERNET, amounts: BETRAEGE });
    const gespeichert = (await documents.getDocument(id))!;
    expect(documents.bookingIssues(gespeichert.document, gespeichert.amounts, "2026-09-20", gespeichert.positionen)).toEqual([]);
    await documents.bookDocument(actor, id);
    const zeilen = await sql`select l.account, l.debit, l.credit, l.tax_code from journal_lines l
      join journal_entries e on e.id = l.entry_id
      where e.source_type = 'document' and e.source_id = ${id} and e.reverses_id is null order by l.account`;
    // Telefon 852 + 162 = 1.014 brutto zu 40 % = 406 (Steuer 65, Netto 341); Internet 3.361 + 639 = 4.000 zu 25 % = 1.000
    // (Steuer 160, Netto 840). Gebucht: Aufwand 511 + 2.521, Entnahme brutto 341 + 840 + 65 + 160 = 1.406,
    // Vorsteuer betrieblich 97 + 479 = 576, Verbindlichkeit 4.213 + 801 = 5.014.
    expect(zeilen).toEqual([
      { account: "1576", debit: 576, credit: 0, tax_code: "VSt19" },
      { account: "1600", debit: 0, credit: 5_014, tax_code: null },
      { account: "1800", debit: 1_406, credit: 0, tax_code: null },
      { account: "4920", debit: 511, credit: 0, tax_code: "VSt19" },
      { account: "4925", debit: 2_521, credit: 0, tax_code: "VSt19" },
    ]);
    const soll = zeilen.reduce((summe, zeile) => summe + (zeile.debit as number), 0);
    const haben = zeilen.reduce((summe, zeile) => summe + (zeile.credit as number), 0);
    expect(soll).toBe(5_014);
    expect(haben).toBe(5_014);
  });

  it("ein eigener Wert an der Zeile überschreibt die Vorgabe der Firmendaten", async () => {
    await reset({ telefon: 40, internet: 25 });
    const id = await beleg({
      splits: [{ ...TELEFON_INTERNET[0]!, privateShare: 10 }, TELEFON_INTERNET[1]!],
      amounts: BETRAEGE,
    });
    expect(await positionen(id)).toEqual([
      { category: "telefon", taxRate: 1900, net: 767, tax: 146, parentId: null },
      { category: "privatentnahme", taxRate: 1900, net: 85, tax: 16, parentId: 1 },
      { category: "internet", taxRate: 1900, net: 2_521, tax: 479, parentId: null },
      { category: "privatentnahme", taxRate: 1900, net: 840, tax: 160, parentId: 3 },
    ]);
  });

  it("0 an der Zeile heißt voll betrieblich, auch gegen eine Vorgabe", async () => {
    await reset({ telefon: 40, internet: 25 });
    const id = await beleg({
      splits: [
        { ...TELEFON_INTERNET[0]!, privateShare: 0 },
        { ...TELEFON_INTERNET[1]!, privateShare: 0 },
      ],
      amounts: BETRAEGE,
    });
    expect(await positionen(id)).toEqual([
      { category: "telefon", taxRate: 1900, net: 852, tax: 162, parentId: null },
      { category: "internet", taxRate: 1900, net: 3_361, tax: 639, parentId: null },
    ]);
  });

  it("weist 100 % und eine Zeile, die gerundet 0 Cent ergäbe, mit Klartext ab", async () => {
    await reset();
    await expect(beleg({ splits: [{ ...TELEFON_INTERNET[0]!, privateShare: 100 }, TELEFON_INTERNET[1]!], amounts: BETRAEGE })).rejects.toThrow(
      /ganzer Prozentsatz über 0 und unter 100/,
    );
    await expect(
      beleg({
        splits: [
          { category: "telefon", taxRate: 1900, net: 1, privateShare: 40 },
          { category: "internet", taxRate: 1900, net: 3_361 },
        ],
        amounts: BETRAEGE,
      }),
    ).rejects.toThrow(/0 Cent/);
  });

  it("weist einen Prozentwert in `positions` und eine Entnahmezeile neben Prozenten in `splits` ab", async () => {
    await reset();
    await expect(
      beleg({
        positions: [{ category: "telefon", taxRate: 1900, net: 1_000, privateShare: 25 }],
        amounts: [{ taxRate: 1900, net: 1_000, tax: 190 }],
      }),
    ).rejects.toThrow(/nicht in Prozent/);
    await expect(
      beleg({
        splits: [
          { category: "telefon", taxRate: 1900, net: 511, privateShare: 40 },
          { category: "privatentnahme", taxRate: 1900, net: 341 },
          { category: "internet", taxRate: 1900, net: 3_361 },
        ],
        amounts: BETRAEGE,
      }),
    ).rejects.toThrow(/nicht als eigene Zeile/);
  });

  it("erneutes Speichern ändert keinen Betrag: die Rückrechnung führt das Netto zurück (R1)", async () => {
    await reset({ telefon: 40, internet: 25 });
    const id = await beleg({ splits: TELEFON_INTERNET, amounts: BETRAEGE });
    const vorher = await positionen(id);
    const geladen = (await documents.getDocument(id))!;
    const ansicht = eingabe.formularansicht(geladen.document, geladen.positionen);
    // Das Formular sieht zwei Zeilen mit ihrem Anteil; die Entnahmen sind keine Zeilen mehr
    expect(ansicht.splits.map((z) => [z.category, z.net, z.tax, z.privateShare])).toEqual([
      ["telefon", 852, 162, 40],
      ["internet", 3_361, 639, 25],
    ]);
    // Ein Prozentwert kommt nur heraus, wenn die Regel vom Brutto die Entnahme exakt ergibt (R2): je für sich gerundet ist
    // der Beleg dann nicht, die Vorschau der Zeile rechnet wie das Speichern
    expect(ansicht.jeFuerSich).toBe(false);
    await speichern(id, {
      splits: ansicht.splits.map((z) => ({
        category: z.category as "telefon" | "internet",
        taxRate: z.taxRate as 1900,
        net: z.net,
        description: z.description,
        parentId: null,
        privateShare: z.privateShare!,
      })),
      amounts: BETRAEGE,
    });
    expect(await positionen(id)).toEqual(vorher);
    expect(await saetze(id)).toEqual([{ taxRate: 1900, net: 4_213, tax: 801 }]);
  });

  it("weist eine Aufteilung ab, deren Netto je Satz um einen Cent von den Beträgen abweicht (R5)", async () => {
    await reset();
    await expect(
      beleg({
        splits: [
          { category: "telefon", taxRate: 1900, net: 800 },
          { category: "internet", taxRate: 1900, net: 2_200 },
        ],
        amounts: [{ taxRate: 1900, net: 3_001, tax: 570 }],
      }),
    ).rejects.toThrow(/Aufteilung 19 %: Zeilen zusammen 30,00\s€ netto, Beleg 30,01\s€/);
  });

  it("vierter Zustand: eine Entnahme ohne ganze Prozentzahl bleibt beim Öffnen und Speichern erhalten", async () => {
    await reset();
    // 33,61 € betrieblich plus 0,17 € Entnahme, also 0,5 %; 6,39 € und 0,03 € Vorsteuer
    const id = await beleg({
      positions: [
        { category: "software", taxRate: 1900, net: 3_361 },
        { category: "privatentnahme", taxRate: 1900, net: 17, parentId: 1 },
      ],
      amounts: [{ taxRate: 1900, net: 3_378, tax: 642 }],
    });
    const vorher = await positionen(id);
    expect(vorher).toEqual([
      { category: "software", taxRate: 1900, net: 3_361, tax: 639, parentId: null },
      { category: "privatentnahme", taxRate: 1900, net: 17, tax: 3, parentId: 1 },
    ]);
    const geladen = (await documents.getDocument(id))!;
    const ansicht = eingabe.formularansicht(geladen.document, geladen.positionen);
    // Kein geratener Prozentwert: der Beleg kommt als Positionsbeleg zurück
    expect(ansicht.splits).toEqual([]);
    expect(ansicht.positions.map((p) => [p.category, p.net, p.tax, p.parentId ?? null])).toEqual([
      ["software", 3_361, 639, null],
      ["privatentnahme", 17, 3, 1],
    ]);
    // Auch hier keine Vorschau: Die Positionen bleiben, wie sie sind, und rechnen nicht neu
    expect(ansicht.jeFuerSich).toBe(false);
    await speichern(id, {
      positions: ansicht.positions.map((p) => ({
        category: p.category as "software" | "privatentnahme",
        ownAccountId: p.ownAccountId,
        taxRate: p.taxRate as 1900,
        net: p.net,
        description: p.description,
        parentId: p.parentId ?? null,
      })),
      amounts: [{ taxRate: 1900, net: 3_378, tax: 642 }],
    });
    expect(await positionen(id)).toEqual(vorher);
    expect(await saetze(id)).toEqual([{ taxRate: 1900, net: 3_378, tax: 642 }]);
  });

  it("Fremdwährungsbeleg mit Aufteilung und gespeicherter Entnahme: `null` am Privatanteil speichert wieder (B1)", async () => {
    await reset({ telefon: 40 });
    // In Fremdwährung gilt die Vorgabe der Firmendaten nicht: Die Zeilen tragen ihre Entnahme selbst, ein Prozentwert würde
    // dort nichts abspalten (beleg-eingabe.ts). Das Formular schickt sie deshalb ohne eigenen Wert zurück.
    const splits = [
      { category: "telefon" as const, taxRate: 1900 as const, net: 7_500 },
      { category: "privatentnahme" as const, taxRate: 1900 as const, net: 2_500 },
    ];
    const id = await beleg({
      currency: "USD",
      exchangeRate: null,
      splits,
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
    });
    const vorher = await positionen(id);
    expect(vorher.map((p) => [p.category, p.net])).toEqual([
      ["telefon", 7_500],
      ["privatentnahme", 2_500],
    ]);
    await speichern(id, {
      currency: "USD",
      exchangeRate: null,
      splits: splits.map((z) => ({ ...z, privateShare: null })),
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
    });
    expect(await positionen(id)).toEqual(vorher);
  });

  it("in Euro bleibt der Riegel: `null` neben einer gespeicherten Entnahme wird weiter abgewiesen", async () => {
    await reset({ telefon: 40 });
    // In Euro heißt `null` „Vorgabe der Firmendaten“; sie überschriebe die gespeicherte Entnahme still (#2274)
    const id = await beleg({
      splits: [{ category: "telefon", taxRate: 1900, net: 852 }],
      amounts: [{ taxRate: 1900, net: 852, tax: 162 }],
    });
    expect((await positionen(id)).map((p) => p.category)).toEqual(["telefon", "privatentnahme"]);
    await expect(
      speichern(id, {
        splits: [{ category: "telefon", taxRate: 1900, net: 852, privateShare: null }],
        amounts: [{ taxRate: 1900, net: 852, tax: 162 }],
      }),
    ).rejects.toThrow(/schon eine Privatentnahme gespeichert/);
  });

  it("ein Duplikat eines aufgeteilten Belegs hat dieselben Positionen und Beträge wie das Original", async () => {
    await reset({ telefon: 40, internet: 25 });
    const id = await beleg({ splits: TELEFON_INTERNET, amounts: BETRAEGE });
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x62, fileSeq % 256, Math.floor(fileSeq / 256), 24]);
    const kopie = await duplizieren.duplicateDocument(actor, id, { bytes, filename: "kopie.jpg" });
    expect(await positionen(kopie.id)).toEqual(await positionen(id));
    expect(await saetze(kopie.id)).toEqual(await saetze(id));
  });
});
