import type { ExpenseCategory } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Eigener Steuersatz am Eingangsbeleg (#696): der Durchschnittssatz eines Land- oder Forstwirts nach § 24 UStG
 * (https://www.gesetze-im-internet.de/ustg_1980/__24.html), seit 2025 7,8 %. Der Lieferant schuldet die Steuer und weist
 * sie aus, sie ist abziehbare Vorsteuer (§ 15 Abs. 1 Nr. 1 UStG) in Kz 66, gebucht auf „Abziehbare Vorsteuer“ (DATEV SKR03
 * 1570, SKR04 1400). Erst mit der Bestätigung am Beleg, damit ausländische Umsatzsteuer nicht als Vorsteuer durchrutscht.
 * Je Kontenrahmen und Versteuerung; Kz 66 aus dem Journal und aus den Nebenbüchern gleich. Erfundene Beträge.
 */

const KONTEN = {
  SKR03: { ware: "3200", vorsteuer19: "1576", vorsteuer16: "1575", vorsteuer5: "1568", andere: "1570", zwischen: "1548", verbindlichkeiten: "1600" },
  SKR04: { ware: "5200", vorsteuer19: "1406", vorsteuer16: "1405", vorsteuer5: "1403", andere: "1400", zwischen: "1434", verbindlichkeiten: "3300" },
} as const;

describe.skipIf(!testDatabaseUrl)("Durchschnittssatz § 24 UStG am Eingangsbeleg (Postgres, #696)", () => {
  let documents: typeof import("./documents.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "durchschnittssatz";
  let lauf = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
    reports = await import("../auswertungen/reports.ts");
    bank = await import("../bank/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Firma; `journalAb` 2026: Kz 66 aus dem Journal, sonst aus den Nebenbüchern (Belege je Satz) */
  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", optionen: { kleinunternehmer?: boolean; journalAb?: number } = {}) {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, vat_return_submissions, year_closings,
      write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      document_amounts, document_splits, documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban,
        versteuerung, kontenrahmen, rechtsform, kleinunternehmer, payment_term_days, journal_ab)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 'einzelunternehmen',
              ${optionen.kleinunternehmer ?? false}, 14, ${optionen.journalAb ?? 2030})`;
  }

  type Betrag = { taxRate: number; net: number; tax: number };

  /** Entwurf eines Eingangsbelegs vom Hofladen; gebucht wird im Test */
  async function entwurf(input: {
    amounts: Betrag[];
    averageTaxRateApplies?: boolean;
    datum?: string;
    von?: string | null;
    bis?: string | null;
    reverseCharge?: "eu" | null;
    currency?: string;
    category?: ExpenseCategory;
  }) {
    lauf++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 96, lauf % 251, Math.floor(lauf / 251)]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `hofladen-${lauf}.jpg` });
    await documents.updateDocument(actor, id, {
      supplierName: "Hofladen Kramer",
      supplierUstId: "",
      invoiceNumber: `2026/${lauf}`,
      documentDate: input.datum ?? "2026-09-15",
      dueDate: null,
      serviceFrom: input.von ?? null,
      serviceTo: input.bis ?? null,
      category: input.category ?? "wareneinkauf",
      payment: "bank",
      note: "",
      reverseCharge: input.reverseCharge ?? null,
      currency: input.currency ?? "EUR",
      averageTaxRateApplies: input.averageTaxRateApplies ?? false,
      amounts: input.amounts,
    });
    return id;
  }

  async function zeilen(documentId: string, quelle = "document") {
    return sql`select l.account, l.debit, l.credit, l.tax_code from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = ${quelle} and e.source_id = ${documentId} and e.reverses_id is null order by l.account, l.debit, l.credit`;
  }

  /** Kz 66 eines Monats aus dem Journal oder den Nebenbüchern, je nach journal_ab */
  const kz66 = async (month: number) => (await figures.computeVatFigures({ year: 2026, month })).kz66;

  async function bezahlen(documentId: string, betrag: number, datum: string) {
    const euro = (Math.abs(betrag) / 100).toFixed(2).replace(".", ",");
    const [jahr, monat, tag] = datum.split("-");
    const csv =
      `"Girokonto";"DE89 3704 0044 0532 0130 00"\n\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${tag}.${monat}.${jahr!.slice(2)}";"${tag}.${monat}.${jahr!.slice(2)}";"Gebucht";"Testfirma";"Hofladen Kramer";"Rechnung";"Ausgang";"DE02100100100006820101";"-${euro}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `zahlung-${++lauf}.csv` }, null);
    const [umsatz] = await sql`select id from bank_transactions order by created_at desc limit 1`;
    await bank.allocate(actor, { kind: "document", transactionId: umsatz!.id as string, documentId, amount: -betrag });
  }

  const BRENNHOLZ = { taxRate: 780, net: 25_000, tax: 1_950 };
  const WARE = { taxRate: 1900, net: 10_000, tax: 1_900 };

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    const k = KONTEN[kontenrahmen];
    const n = `${kontenrahmen}/${versteuerung}`;

    for (const journalAb of [2026, 2030]) {
      it(`${n}, Kz 66 aus ${journalAb === 2026 ? "dem Journal" : "den Nebenbüchern"}: 19 % und 7,8 % mit Bestätigung, je Satz das eigene Konto`, async () => {
        await firma(kontenrahmen, versteuerung, { journalAb });
        const id = await entwurf({ amounts: [WARE, BRENNHOLZ], averageTaxRateApplies: true });
        await documents.bookDocument(actor, id);

        expect(await zeilen(id)).toEqual(
          [
            { account: k.ware, debit: 10_000, credit: 0, tax_code: "VSt19" },
            { account: k.ware, debit: 25_000, credit: 0, tax_code: "VStAndere" },
            { account: k.andere, debit: 1_950, credit: 0, tax_code: "VStAndere" },
            { account: k.vorsteuer19, debit: 1_900, credit: 0, tax_code: "VSt19" },
            { account: k.verbindlichkeiten, debit: 0, credit: 38_850, tax_code: null },
          ].sort((a, b) => a.account.localeCompare(b.account) || a.debit - b.debit),
        );
        expect(await kz66(9)).toBe(3_850);
        expect((await documents.getDocument(id))!.document.averageTaxRateApplies).toBe(true);

        // Anlage EÜR: Vorsteuer, bei der EÜR mit der Zahlung (Zufluss-/Abflussprinzip)
        await bezahlen(id, 38_850, "2026-09-25");
        const euer = await reports.euerForYear(2026);
        expect(euer.ausgaben.find((l) => l.key === "vorsteuer")?.amount).toBe(3_850);
      }, 60_000);
    }

    it(`${n}: Gutschrift zu 7,8 % mindert Kz 66`, async () => {
      await firma(kontenrahmen, versteuerung, { journalAb: 2026 });
      const rechnung = await entwurf({ amounts: [BRENNHOLZ], averageTaxRateApplies: true });
      await documents.bookDocument(actor, rechnung);
      const gutschrift = await entwurf({ amounts: [{ taxRate: 780, net: -5_000, tax: -390 }], averageTaxRateApplies: true, datum: "2026-09-20" });
      await documents.bookDocument(actor, gutschrift);
      expect(await zeilen(gutschrift)).toContainEqual({ account: k.andere, debit: 0, credit: 390, tax_code: "VStAndere" });
      expect(await kz66(9)).toBe(1_560);
    }, 60_000);

    it(`${n}: Leistung im Folgemonat — Vorsteuer wartet auf dem Zwischenkonto und geht mit der Ausführung auf „Abziehbare Vorsteuer“`, async () => {
      await firma(kontenrahmen, versteuerung, { journalAb: 2026 });
      const id = await entwurf({ amounts: [BRENNHOLZ], averageTaxRateApplies: true, von: "2026-10-01", bis: "2026-10-31" });
      await documents.bookDocument(actor, id);
      expect(await zeilen(id)).toContainEqual({ account: k.zwischen, debit: 1_950, credit: 0, tax_code: "VStAndere" });
      expect(await zeilen(id, "freigabe")).toEqual(
        [
          { account: k.andere, debit: 1_950, credit: 0, tax_code: "VStAndere" },
          { account: k.zwischen, debit: 0, credit: 1_950, tax_code: "VStAndere" },
        ].sort((a, b) => a.account.localeCompare(b.account)),
      );
      expect([await kz66(9), await kz66(10)]).toEqual([0, 1_950]);
      // Eine Teilzahlung vor der Ausführung macht ihren Anteil sofort abziehbar (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG):
      // 100,00 von 269,50 € → 7,24 € im September, der Rest mit der Ausführung; das Zwischenkonto endet bei null
      await bezahlen(id, 10_000, "2026-09-28");
      const [saldo] = await sql`select coalesce(sum(debit - credit), 0)::int as saldo from journal_lines where account = ${k.zwischen}`;
      expect(saldo!.saldo).toBe(0);
      expect([await kz66(9), await kz66(10)]).toEqual([724, 1_226]);
    }, 60_000);
  }

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    const k = KONTEN[kontenrahmen];
    it(`${kontenrahmen}/${versteuerung}: 16 % und 5 % im 2. Halbjahr 2020 sind Vorgaben (§ 28 UStG), ohne Bestätigung, Vorsteuer auf eigenen Konten`, async () => {
      await firma(kontenrahmen, versteuerung, { journalAb: 2020 });
      const id = await entwurf({
        amounts: [
          { taxRate: 1600, net: 10_000, tax: 1_600 },
          { taxRate: 500, net: 20_000, tax: 1_000 },
        ],
        datum: "2020-11-10",
      });
      await documents.bookDocument(actor, id);
      // DATEV-Serviceinformation Dok.-Nr. 1018040: Schlüssel 9 und 8 zeitabhängig; Konten nach den Änderungslisten 2020
      expect(await zeilen(id)).toEqual(
        [
          { account: k.ware, debit: 10_000, credit: 0, tax_code: "VSt16" },
          { account: k.vorsteuer16, debit: 1_600, credit: 0, tax_code: "VSt16" },
          { account: k.ware, debit: 20_000, credit: 0, tax_code: "VSt5" },
          { account: k.vorsteuer5, debit: 1_000, credit: 0, tax_code: "VSt5" },
          { account: k.verbindlichkeiten, debit: 0, credit: 32_600, tax_code: null },
        ].sort((a, b) => a.account.localeCompare(b.account) || a.debit - b.debit),
      );
      expect((await figures.computeVatFigures({ year: 2020, month: 11 })).kz66).toBe(2_600);
    }, 60_000);
  }

  it("16 % nach 2020 ist ein eigener Satz: ohne Bestätigung bucht Haben nicht", async () => {
    await firma("SKR03", "soll");
    const id = await entwurf({ amounts: [{ taxRate: 1600, net: 10_000, tax: 1_600 }], datum: "2026-09-15" });
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/16\u00a0%: Bestätige den Durchschnittssatz nach § 24 UStG/);
  }, 60_000);

  it("ohne Bestätigung § 24 bucht Haben den eigenen Satz nicht und nennt den Grund am Beleg", async () => {
    await firma("SKR03", "ist");
    const id = await entwurf({ amounts: [BRENNHOLZ] });
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/7,8 %: Bestätige den Durchschnittssatz nach § 24 UStG/);
    const { document, amounts, positionen } = (await documents.getDocument(id))!;
    expect(documents.bookingIssueList(document, amounts, "2026-09-20", positionen)).toContainEqual({
      text: "7,8 %: Bestätige den Durchschnittssatz nach § 24 UStG. Ausländische Umsatzsteuer ist keine Vorsteuer: dort 0 % wählen und die Steuer im Aufwand lassen",
      feld: "averageTaxRateApplies",
    });
    expect(await sql`select count(*)::int as n from journal_entries`).toEqual([{ n: 0 }]);
  }, 60_000);

  it("lehnt ab: § 13b, Fremdwährung, zwei eigene Sätze; der Server prüft wie das Formular", async () => {
    await firma("SKR04", "soll");
    const rc = await entwurf({ amounts: [{ taxRate: 780, net: 10_000, tax: 780 }], averageTaxRateApplies: true, reverseCharge: "eu" });
    await expect(documents.bookDocument(actor, rc)).rejects.toThrow(
      /Bei § 13b und innergemeinschaftlichem Erwerb gelten nur der Regelsatz und der ermäßigte Satz/,
    );
    const zwei = await entwurf({ amounts: [BRENNHOLZ, { taxRate: 550, net: 10_000, tax: 550 }], averageTaxRateApplies: true });
    await expect(documents.bookDocument(actor, zwei)).rejects.toThrow(/Höchstens ein eigener Satz je Beleg/);
    const usd = await entwurf({ amounts: [{ taxRate: 780, net: 10_000, tax: 780 }], averageTaxRateApplies: true, currency: "USD" });
    await expect(documents.bookDocument(actor, usd)).rejects.toThrow(/Einen eigenen Satz gibt es nur bei Belegen in Euro/);
    expect(await sql`select count(*)::int as n from journal_entries`).toEqual([{ n: 0 }]);
  }, 60_000);

  // § 13b bucht nur 19 % und 7 % (document-posting.ts); im 2. Halbjahr 2020 bleibt es dabei wie vor #696, 16 % meldet die
  // Buchungsreife statt die Buchung abzubrechen
  it("§ 13b im November 2020: 19 % bucht wie bisher, 16 % lehnt die Buchungsreife mit Meldung ab", async () => {
    await firma("SKR03", "ist", { journalAb: 2020 });
    const neunzehn = await entwurf({ amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }], datum: "2020-11-10", reverseCharge: "eu", category: "beratung" });
    await documents.bookDocument(actor, neunzehn);
    expect((await zeilen(neunzehn)).some((z) => z.tax_code === "VSt13b")).toBe(true);
    const sechzehn = await entwurf({ amounts: [{ taxRate: 1600, net: 10_000, tax: 1_600 }], datum: "2020-11-10", reverseCharge: "eu", category: "beratung" });
    await expect(documents.bookDocument(actor, sechzehn)).rejects.toThrow(
      /Bei § 13b und innergemeinschaftlichem Erwerb gelten nur der Regelsatz und der ermäßigte Satz/,
    );
  }, 60_000);

  // Der Haken § 24 ist eine Spalte ohne Satz: Ändert sich der eigene Satz und kommt der Haken nur mit, nimmt der Server ihn
  // weg; nennt die Eingabe den bestätigten Satz (das Formular), gilt er nur für ihn
  it("ein anderer eigener Satz nimmt den gespeicherten Haken, außer die Eingabe bestätigt den neuen", async () => {
    await firma("SKR03", "ist");
    const id = await entwurf({ amounts: [{ taxRate: 780, net: 10_000, tax: 780 }], averageTaxRateApplies: true });
    const haken = async () => (await sql`select average_tax_rate_applies as h from documents where id = ${id}`)[0]!.h;
    expect(await haken()).toBe(true);
    const eingabe = (await documents.getDocument(id))!.document;
    const basis = {
      supplierName: eingabe.supplierName,
      supplierUstId: "",
      invoiceNumber: eingabe.invoiceNumber,
      documentDate: "2026-09-15",
      dueDate: null,
      serviceFrom: null,
      serviceTo: null,
      category: "wareneinkauf" as const,
      payment: "bank" as const,
      note: "",
      reverseCharge: null,
      currency: "EUR",
    };
    await documents.updateDocument(actor, id, { ...basis, averageTaxRateApplies: true, amounts: [{ taxRate: 2000, net: 10_000, tax: 2_000 }] });
    expect(await haken()).toBe(false);
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Bestätige den Durchschnittssatz/);
    await documents.updateDocument(actor, id, {
      ...basis,
      averageTaxRateApplies: true,
      averageTaxRate: 2000,
      amounts: [{ taxRate: 2000, net: 10_000, tax: 2_000 }],
    });
    expect(await haken()).toBe(true);
  }, 60_000);

  it("über 25 % nimmt schon das Speichern nicht an", async () => {
    await firma("SKR03", "ist");
    await expect(entwurf({ amounts: [{ taxRate: 2600, net: 10_000, tax: 2_600 }] })).rejects.toThrow();
  }, 60_000);

  it("Kleinunternehmer: brutto als Aufwand ohne Vorsteuer, auch ohne Bestätigung", async () => {
    await firma("SKR04", "ist", { kleinunternehmer: true, journalAb: 2026 });
    const id = await entwurf({ amounts: [BRENNHOLZ] });
    // Die Belegseite verlangt keine Bestätigung, die das Buchen nicht braucht (wie bookDocument nach der Firma)
    const { document, amounts, positionen } = (await documents.getDocument(id))!;
    const hinweise = documents.belegSeitenHinweise(document, amounts, "2026-09-20", positionen, {
      rechtsform: "einzelunternehmen",
      kleinunternehmer: true,
      ohneVorsteuerabzug: false,
    });
    expect(hinweise.filter((hinweis) => hinweis.feld === "averageTaxRateApplies")).toEqual([]);
    await documents.bookDocument(actor, id);
    expect(await zeilen(id)).toEqual([
      { account: "3300", debit: 0, credit: 26_950, tax_code: null },
      { account: "5200", debit: 26_950, credit: 0, tax_code: "keineVSt" },
    ]);
  }, 60_000);
});
