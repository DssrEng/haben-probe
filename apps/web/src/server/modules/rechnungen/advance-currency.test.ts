import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/**
 * Abschlags- und Schlussrechnungen in Fremdwährung (#516): ohne deutsche Umsatzsteuer und als Teilleistung bei
 * Soll-Versteuerung. Eine Anzahlung vor Leistung mit deutscher Umsatzsteuer bleibt gesperrt, weil ihre Steuer erst mit
 * der Zahlung entsteht und mit dem Kurs des Zahlungsmonats umzurechnen ist (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4,
 * § 16 Abs. 6 Satz 1 UStG).
 */
describe.skipIf(!testDatabaseUrl)("Abschlagsrechnungen in Fremdwährung (Postgres)", () => {
  let invoices: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let chId: string;

  const line = (unitPrice: number, taxRate: 1900 | 700 | 0 = 1900, quantity = 1000) => ({
    description: "Website für die Filiale Zürich",
    quantity,
    unit: "Std." as string,
    unitPrice,
    taxRate,
  });

  const draft = (overrides = {}) => ({
    contactId: chId,
    issueDate: "2026-10-02",
    serviceFrom: "2026-09-01",
    serviceTo: "2026-09-30",
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    currency: "CHF",
    exchangeRate: "0,94",
    lines: [line(95_000)],
    ...overrides,
  });

  /** Nicht im Inland steuerbare Leistung an den Schweizer Kunden: keine deutsche Umsatzsteuer */
  const drittland = (overrides = {}) =>
    draft({ taxTreatment: "drittland" as const, exemptionReason: "Nicht im Inland steuerbare Leistung", lines: [line(95_000, 0)], ...overrides });

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, exchange_rates,
      units, company cascade`;
    // Soll-Versteuerung: Nur dort entsteht die Steuer einer Teilleistung mit der Leistung statt mit der Zahlung
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, bic, bank, versteuerung)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 123456',
              '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 'soll')`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "10001",
      name: "Zürich Digital AG",
      strasse: "Bahnhofstrasse 1",
      plz: "8001",
      ort: "Zürich",
      land: "CH",
      email: "einkauf@zuerich-digital.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: "zugferd",
    });
    chId = contact.id;
  });

  it("sperrt eine Anzahlung vor Leistung mit deutscher Umsatzsteuer", async () => {
    const abschlag = await invoices.createDraft(actor, draft({ variant: "abschlag" }));
    expect(await invoices.finalizeIssues(abschlag.id)).toContain(
      "Abschlagsrechnungen in Fremdwährung mit deutscher Umsatzsteuer gehen nur als Teilleistung; eine Anzahlung vor Leistung entsteht erst mit der Zahlung, und ihr Kurs steht beim Ausstellen noch nicht fest. Rechne in Euro ab oder teile die Leistung ab",
    );
    await expect(invoices.finalizeInvoice(actor, abschlag.id, kleinunternehmerStand)).rejects.toThrow(/nur als Teilleistung/);
  });

  it("schreibt eine Teilleistung mit deutscher Umsatzsteuer fest", async () => {
    const teilleistung = await invoices.createDraft(actor, draft({ variant: "abschlag", advanceType: "teilleistung" }));
    expect(await invoices.finalizeIssues(teilleistung.id)).toEqual([]);
    const final = await invoices.finalizeInvoice(actor, teilleistung.id, kleinunternehmerStand);
    expect(final).toMatchObject({ variant: "abschlag", advanceType: "teilleistung", currency: "CHF", status: "final" });
    // Steuer in Euro mit dem Kurs des Leistungsmonats, wie bei jeder Rechnung in Fremdwährung
    expect(final.exchangeRate).toBe("0.940000");
    expect(final.tax).toBeGreaterThan(0);
  });

  it("schreibt einen Abschlag ohne deutsche Umsatzsteuer fest und zieht ihn in der Schlussrechnung ab", async () => {
    const abschlag = await invoices.createDraft(actor, drittland({ variant: "abschlag", lines: [line(30_000, 0)] }));
    expect(await invoices.finalizeIssues(abschlag.id)).toEqual([]);
    const finalAbschlag = await invoices.finalizeInvoice(actor, abschlag.id, kleinunternehmerStand);
    expect(finalAbschlag).toMatchObject({ variant: "abschlag", currency: "CHF", tax: 0 });

    const schluss = await invoices.createDraft(actor, drittland({ variant: "schluss", deducts: [finalAbschlag.id] }));
    expect(await invoices.finalizeIssues(schluss.id)).toEqual([]);
    const final = await invoices.finalizeInvoice(actor, schluss.id, kleinunternehmerStand);
    // Die Leistung über 950,00 CHF netto minus 300,00 CHF Abschlag, in der Währung der Rechnung
    expect(final).toMatchObject({ variant: "schluss", currency: "CHF", tax: 0 });
    expect(await invoices.invoiceDocumentTotals(final.id)).toMatchObject({ net: 65_000, tax: 0 });
  });

  it("zieht keine Abschlagsrechnung einer anderen Währung ab", async () => {
    const eur = await invoices.createDraft(actor, drittland({ variant: "abschlag", currency: "EUR", exchangeRate: null, lines: [line(30_000, 0)] }));
    await invoices.finalizeInvoice(actor, eur.id, kleinunternehmerStand);
    await expect(invoices.createDraft(actor, drittland({ variant: "schluss", deducts: [eur.id] }))).rejects.toThrow(/anderen Währung/);
  });

  it("bleibt bei Ist-Versteuerung gesperrt, auch als Teilleistung", async () => {
    await sql`update company set versteuerung = 'ist'`;
    const teilleistung = await invoices.createDraft(actor, draft({ variant: "abschlag", advanceType: "teilleistung" }));
    expect(await invoices.finalizeIssues(teilleistung.id)).toContain(
      "Rechnungen in Fremdwährung mit deutscher Umsatzsteuer gehen nur bei Soll-Versteuerung; bei Ist-Versteuerung in Euro abrechnen",
    );
  });

  it("lässt als Kleinunternehmer den Abschlag in Fremdwährung zu", async () => {
    await sql`update company set kleinunternehmer = true`;
    const abschlag = await invoices.createDraft(actor, draft({ variant: "abschlag", taxTreatment: "kleinunternehmer", lines: [line(95_000, 0)] }));
    expect(await invoices.finalizeIssues(abschlag.id)).toEqual([]);
    expect(await invoices.finalizeInvoice(actor, abschlag.id, kleinunternehmerStand)).toMatchObject({ currency: "CHF", tax: 0 });
  });
});
