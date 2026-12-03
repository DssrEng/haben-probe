import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Festschreiben einer Auftragsbestätigung aus der Oberfläche (#1572); die REST-API prüft api/order-confirmations.test.ts */
describe.skipIf(!testDatabaseUrl)("Auftragsbestätigungen festschreiben (Postgres)", () => {
  const actor = "auftrag-modul-test";
  const line = { description: "Bausatz Alpha", quantity: 2000, unit: "Stk." as const, unitPrice: 2500, taxRate: 1900 as const };
  let sql: postgres.Sql;
  let contactId: string;
  let rechnungen: typeof import("./index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    const { createContact } = await import("../stammdaten/index.ts");
    const { CONTACT_DEFAULTS } = await import("../api/schemas.ts");
    await sql`insert into "user"(id, name, email, role) values (${actor}, 'Testkonto', 'konto@example.test', 'inhaber')`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank)
      values (1, 'Belegtest Alpha', 'Prüfweg 1', '00001', 'Testort', 'firma@example.test', '123/456/78901', 'BY',
              'DE36000000000000000000', 'TESTDE00XXX', 'Testbank')`;
    contactId = (await createContact(actor, { ...CONTACT_DEFAULTS, name: "Belegtest Beta", strasse: "Prüfweg 2", plz: "00002", ort: "Testort" })).id;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const direct = (issueDate: string, extra: Record<string, unknown> = {}) => ({ contactId, issueDate, lines: [line], ...extra });
  // Wie die Server Function: erst das Schema, dann das Modul
  const festschreiben = (input: unknown, id = crypto.randomUUID()) =>
    rechnungen.createOrderConfirmation(actor, rechnungen.orderConfirmationInputSchema.parse(input), "2029-01-01", { id });

  async function angenommenesAngebot(issueDate: string, decidedAt: string, note = "") {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate,
      validUntil: `${issueDate.slice(0, 4)}-12-31`,
      serviceFrom: null,
      serviceTo: null,
      note,
      lines: [line],
    });
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    // Fester Tag der Annahme, damit das Belegdatum nicht vom Tag des Testlaufs abhängt
    await sql`update quotes set decided_at = ${decidedAt}::timestamptz where id = ${quote.id}`;
    return quote;
  }

  it("liefert bei Wiederholung mit derselben requestId die vorhandene Bestätigung", async () => {
    const requestId = crypto.randomUUID();
    const first = await festschreiben(direct("2029-03-01"), requestId);
    const again = await festschreiben(direct("2029-03-01", { lines: [{ ...line, unitPrice: 9900 }] }), requestId);
    expect(first.created).toBe(true);
    expect(again).toEqual({ confirmation: first.confirmation, created: false });
    expect(await sql`select number from order_confirmations where id = ${requestId}`).toEqual([{ number: first.confirmation.number }]);
  });

  it("vergibt bei zwei gleichzeitigen Bestätigungen fortlaufende Nummern ohne Lücke", async () => {
    const results = await Promise.all([festschreiben(direct("2030-05-01")), festschreiben(direct("2030-05-01"))]);
    expect(results.map(({ confirmation }) => confirmation.number).sort()).toEqual(["AB-2030-001", "AB-2030-002"]);
  });

  it("setzt in Platzhalter Nummer und Datum der Bestätigung ein, nicht die des Angebots", async () => {
    const created = await festschreiben(direct("2031-02-03", { intro: "Bestätigung {nummer} vom {datum}" }));
    const [row] = await sql`select document ->> 'intro' as intro from order_confirmations where id = ${created.confirmation.id}`;
    expect(row!.intro).toBe(`Bestätigung ${created.confirmation.number} vom 03.02.2031`);

    const quote = await angenommenesAngebot("2031-01-10", "2031-01-12T10:00:00+01:00", "Zu {nummer} vom {datum}");
    const fromQuote = await festschreiben({ quoteId: quote.id, issueDate: "2031-01-15" });
    const [doc] = await sql`select document ->> 'note' as note from order_confirmations where id = ${fromQuote.confirmation.id}`;
    expect(fromQuote.confirmation.number).not.toBe(quote.number);
    expect(doc!.note).toBe(`Zu ${fromQuote.confirmation.number} vom 15.01.2031`);
  });

  it("weist ein Belegdatum vor der Annahme des Angebots ab, am Tag der Annahme nicht", async () => {
    const quote = await angenommenesAngebot("2032-03-01", "2032-03-10T00:30:00+01:00");
    await expect(festschreiben({ quoteId: quote.id, issueDate: "2032-03-09" })).rejects.toThrow(
      "Das Belegdatum liegt vor der Annahme des Angebots am 10.03.2032. Wähle den Tag der Annahme oder später.",
    );
    expect((await festschreiben({ quoteId: quote.id, issueDate: "2032-03-10" })).confirmation.number).toBe("AB-2032-001");
  });

  it("zeigt am Angebot die Bestätigungen und im Formular den Kunden wie im PDF", async () => {
    const quote = await angenommenesAngebot("2033-01-10", "2033-01-10T10:00:00+01:00");
    expect((await rechnungen.confirmationQuotePreview(quote.id)).existing).toEqual([]);
    const first = await festschreiben({ quoteId: quote.id, issueDate: "2033-01-11" });
    const second = await festschreiben({ quoteId: quote.id, issueDate: "2033-01-12" });
    const expected = [first, second].map(({ confirmation: { id, number, issueDate } }) => ({ id, number, issueDate }));
    expect(await rechnungen.orderConfirmationsForQuote(quote.id)).toEqual(expected);
    // Die Bestätigung nimmt die aktuelle Anschrift des Kunden, nicht die im Angebot gespeicherte
    await sql`update contacts set name = 'Belegtest Gamma' where id = ${contactId}`;
    try {
      const preview = await rechnungen.confirmationQuotePreview(quote.id);
      expect(preview).toMatchObject({ customer: "Belegtest Gamma", existing: expected, decidedOn: "2033-01-10" });
      const third = await festschreiben({ quoteId: quote.id, issueDate: "2033-01-13" });
      const [row] = await sql`select document #>> '{buyer,name}' as name from order_confirmations where id = ${third.confirmation.id}`;
      expect(row!.name).toBe(preview.customer);
    } finally {
      await sql`update contacts set name = 'Belegtest Beta' where id = ${contactId}`;
    }
  });

  it.each([
    [
      "Kleinunternehmerregelung ohne die Einstellung",
      { taxTreatment: "kleinunternehmer" },
      /Kleinunternehmerregelung ist in den Einstellungen nicht eingeschaltet/,
    ],
    ["Reverse Charge ohne USt-IdNr.", { taxTreatment: "reverse_charge" }, /Reverse Charge braucht die USt-IdNr. des Kunden/],
    ["steuerfrei ohne Vorschrift", { taxTreatment: "steuerfrei" }, /Bei steuerfreien Umsätzen bitte die Vorschrift angeben/],
  ])("prüft die Umsatzsteuer der direkten Bestätigung: %s", async (_name, tax, message) => {
    await expect(festschreiben(direct("2034-01-01", { ...tax, lines: [{ ...line, taxRate: 0 }] }))).rejects.toThrow(message);
  });

  it("weist eine negative Summe und eine unbekannte Einheit ab und vergibt dafür keine Nummer", async () => {
    await expect(festschreiben(direct("2035-01-01", { lines: [{ ...line, unitPrice: -2500 }] }))).rejects.toThrow("Die Auftragssumme darf nicht negativ sein.");
    await expect(festschreiben(direct("2035-01-01", { lines: [{ ...line, unit: "Fass" }] }))).rejects.toThrow(/^Unbekannte Einheit „Fass“/);
    expect((await festschreiben(direct("2035-01-01"))).confirmation.number).toBe("AB-2035-001");
  });

  it("nennt das PDF einer englischen Bestätigung auf Englisch", async () => {
    const english = await festschreiben(direct("2036-01-01", { language: "en" }));
    const german = await festschreiben(direct("2036-01-01"));
    expect((await rechnungen.loadOrderConfirmationPdf(english.confirmation.id))?.filename).toBe("Order-confirmation-AB-2036-001.pdf");
    expect((await rechnungen.loadOrderConfirmationPdf(german.confirmation.id))?.filename).toBe("Auftragsbestaetigung-AB-2036-002.pdf");
  });
});
