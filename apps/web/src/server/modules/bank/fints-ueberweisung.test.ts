import { type FintsTestbank, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Überweisung eines Belegs über FinTS (#2722) gegen die nachgebaute Bank: festhalten vor dem Auftrag, TAN, Ergebnis
 * anhängen, Sperre gegen eine zweite Überweisung, nur der Inhaber.
 */

const PRODUKT = "HABENTESTPRODUKT01";
const ACTOR = "test-user";
const KONTO_IBAN = "DE02120300000000202051";
const LIEFERANT_IBAN = "DE89370400440532013000";

describe.skipIf(!testDatabaseUrl)("Überweisung über FinTS (Postgres, #2722)", () => {
  let bank: typeof import("./index.ts");
  let fints: typeof import("./fints.ts");
  let vorgang: typeof import("./fints-vorgang.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let documents: typeof import("../belege/documents.ts");
  let sql: postgres.Sql;
  let testbank: FintsTestbank;
  let kontoId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.FINTS_PRODUKT_ID = PRODUKT;
    testbank = await startFintsTestbank({ produktId: PRODUKT, bankname: "Testbank", konten: [{ iban: KONTO_IBAN, nummer: "0000202051", name: "Girokonto" }] });
    bank = await import("./index.ts");
    fints = await import("./fints.ts");
    vorgang = await import("./fints-vorgang.ts");
    contacts = await import("../stammdaten/contacts.ts");
    documents = await import("../belege/documents.ts");
  }, 30_000);

  afterAll(async () => {
    await testbank?.schliessen();
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate fints_transfer_results, document_iban_decisions, sepa_transfer_items, sepa_transfers, write_offs, allocations,
      bank_transactions, bank_imports, fints_connections, bank_accounts, journal_lines, journal_entries, document_amounts, documents,
      contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'a@example.com', '198/113/10010', 'BY', ${KONTO_IBAN}, '', 'ist', 'SKR03')`;
    Object.assign(testbank.zustand, { ueberweisungAblehnen: false, ueberweisungOhneAntwort: false, ueberweisungen: [], freigegeben: false });
    // Verbinden mit chipTAN; das Konto legt Haben dabei an
    const wahl = await fints.fintsVerbinden(ACTOR, { blz: "12030000", url: testbank.url, benutzer: "max", pin: "12345" }, "2026-10-21");
    if (wahl.art !== "verfahren") throw new Error("Verfahren erwartet");
    // Mit nur einem Konto übernimmt Haben es ohne Wahl
    const verbunden = await vorgang.vorgangFortsetzen(ACTOR, wahl.vorgang, { verfahren: 912 });
    if (verbunden.art === "konten") await vorgang.vorgangFortsetzen(ACTOR, verbunden.vorgang, { konten: [KONTO_IBAN] });
    else expect(verbunden).toMatchObject({ art: "fertig", ok: true });
    const [konto] = await sql`select id from bank_accounts where iban = ${KONTO_IBAN}`;
    kontoId = konto!.id as string;
  }, 30_000);

  let counter = 0;
  /** Gebuchter Beleg über 119,00 € von Muster GmbH; ohne iban ohne Bankverbindung im Kontakt */
  async function beleg(iban = LIEFERANT_IBAN) {
    const kontakt = await contacts.createContact(ACTOR, {
      kundennummer: "",
      name: "Muster GmbH",
      strasse: "",
      plz: "",
      ort: "",
      land: "DE",
      email: "",
      ustId: "",
      iban,
      leitwegId: "",
      defaultFormat: null,
      isCustomer: false,
      isSupplier: true,
    });
    const { id } = await documents.uploadDocument(ACTOR, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ++counter]), filename: `beleg-${counter}.jpg` });
    await documents.updateDocument(ACTOR, id, {
      supplierName: "Muster GmbH",
      supplierUstId: "",
      supplierContactId: kontakt.id,
      invoiceNumber: "RE-2026-0042",
      documentDate: "2026-10-10",
      dueDate: "2026-10-24",
      category: "buero",
      payment: "bank",
      note: "",
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
    });
    await documents.bookDocument(ACTOR, id);
    return id;
  }

  const ergebnisse = async () => (await sql`select status, message from fints_transfer_results order by created_at`).map((r) => r.status as string);

  /** Startet und gibt die TAN-Anfrage zurück */
  async function bisZurTan(documentId: string) {
    const tan = await bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId, bankAccountId: kontoId }, "2026-10-21");
    if (tan.art !== "tan") throw new Error(`TAN erwartet, nicht ${JSON.stringify(tan)}`);
    return tan;
  }

  it("überweist nach der TAN genau einmal, hält die Überweisung vorher fest und sperrt danach bis zur Freigabe", async () => {
    const id = await beleg();
    expect(await bank.belegFintsUeberweisungFuer("inhaber", id)).toEqual({
      konten: [{ bankAccountId: kontoId, name: expect.any(String), iban: KONTO_IBAN }],
      sperre: null,
    });
    expect(await bank.belegFintsUeberweisungFuer("steuerberatung", id)).toBeNull();

    const tan = await bisZurTan(id);
    // Vor der TAN steht die Überweisung schon fest, mit „gesendet“; die Bank hat noch nichts ausgeführt
    expect(await ergebnisse()).toEqual(["gesendet"]);
    expect(testbank.zustand.ueberweisungen).toEqual([]);

    const fertig = await vorgang.vorgangFortsetzen(ACTOR, tan.vorgang, { tan: "123456" });
    expect(fertig).toMatchObject({ art: "fertig", ok: true });
    expect(await ergebnisse()).toEqual(["gesendet", "ausgefuehrt"]);
    const [item] = await sql`select end_to_end_id, amount, creditor_name, creditor_iban, remittance from sepa_transfer_items`;
    expect(testbank.zustand.ueberweisungen).toEqual([
      { von: KONTO_IBAN, name: "Muster GmbH", iban: LIEFERANT_IBAN, betrag: "119.00", zweck: "RE-2026-0042", endToEndId: item!.end_to_end_id },
    ]);
    expect(item).toMatchObject({ amount: 11_900, creditor_name: "Muster GmbH", creditor_iban: LIEFERANT_IBAN, remittance: "RE-2026-0042" });

    // Keine Datei unter „Erzeugte Dateien“; am Beleg der Vermerk mit Ergebnis
    expect(await bank.listSepaTransfers()).toEqual([]);
    expect((await bank.documentSepaTransfers(id)).map((t) => t.fintsStatus)).toEqual(["ausgefuehrt"]);

    // Bis zur Abbuchung im Abgleich keine zweite Überweisung
    expect((await bank.belegFintsUeberweisungFuer("inhaber", id))?.sperre).toMatchObject({ status: "ausgefuehrt", amount: 11_900 });
    await expect(bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId: id, bankAccountId: kontoId }, "2026-10-21")).rejects.toThrow(/läuft schon/);
    await expect(bank.fintsUeberweisungFreigeben(ACTOR, "steuerberatung", id)).rejects.toThrow(/Inhaber/);
    await bank.fintsUeberweisungFreigeben(ACTOR, "inhaber", id);
    expect((await bank.belegFintsUeberweisungFuer("inhaber", id))?.sperre).toBeNull();
    // Die Ergebnisse lassen sich nicht ändern
    await expect(sql`update fints_transfer_results set status = 'abgelehnt'`).rejects.toThrow();
  }, 60_000);

  it("eine Ablehnung der Bank sperrt nicht; der Beleg lässt sich gleich wieder überweisen", async () => {
    const id = await beleg();
    testbank.zustand.ueberweisungAblehnen = true;
    const fertig = await bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId: id, bankAccountId: kontoId }, "2026-10-21");
    expect(fertig).toMatchObject({ art: "fertig", ok: false });
    if (fertig.art === "fertig") expect(fertig.meldung).toContain("Konto gesperrt");
    expect(await ergebnisse()).toEqual(["gesendet", "abgelehnt"]);
    expect((await bank.belegFintsUeberweisungFuer("inhaber", id))?.sperre).toBeNull();
  }, 60_000);

  it("geht die Antwort auf die TAN verloren, ist der Ausgang unklar und der Beleg gesperrt", async () => {
    const id = await beleg();
    testbank.zustand.ueberweisungOhneAntwort = true;
    const tan = await bisZurTan(id);
    const fertig = await vorgang.vorgangFortsetzen(ACTOR, tan.vorgang, { tan: "123456" });
    expect(fertig).toMatchObject({ art: "fertig", ok: false });
    if (fertig.art === "fertig") expect(fertig.meldung).toMatch(/unklar.*Online-Banking nach/);
    expect(await ergebnisse()).toEqual(["gesendet", "unklar"]);
    expect(testbank.zustand.ueberweisungen).toHaveLength(1);
    expect((await bank.belegFintsUeberweisungFuer("inhaber", id))?.sperre).toMatchObject({ status: "unklar" });
  }, 60_000);

  it("Abbrechen bei der TAN überweist nichts und gibt den Beleg wieder frei", async () => {
    const id = await beleg();
    const tan = await bisZurTan(id);
    vorgang.vorgangVerwerfen(ACTOR, tan.vorgang);
    // Der Abbruch bei der Bank läuft im Hintergrund
    await expect.poll(ergebnisse).toEqual(["gesendet", "abgelehnt"]);
    expect(testbank.zustand.ueberweisungen).toEqual([]);
    expect((await bank.belegFintsUeberweisungFuer("inhaber", id))?.sperre).toBeNull();
  }, 60_000);

  it("zwei Klicks zugleich: Nur einer hält eine Überweisung fest", async () => {
    const id = await beleg();
    const starten = () => bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId: id, bankAccountId: kontoId }, "2026-10-21");
    const [a, b] = await Promise.allSettled([starten(), starten()]);
    expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect(await ergebnisse()).toEqual(["gesendet"]);
  }, 60_000);

  it("nur der Inhaber, und nur Belege, die sich überweisen lassen", async () => {
    const ohneIban = await beleg("");
    expect(await bank.belegFintsUeberweisungFuer("inhaber", ohneIban)).toBeNull();
    await expect(bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId: ohneIban, bankAccountId: kontoId }, "2026-10-21")).rejects.toThrow(/IBAN fehlt/);
    const id = await beleg();
    await expect(bank.fintsUeberweisungStarten(ACTOR, "steuerberatung", { documentId: id, bankAccountId: kontoId }, "2026-10-21")).rejects.toThrow(/Inhaber/);
    expect(await sql`select 1 from sepa_transfer_items`).toHaveLength(0);
  }, 60_000);
});
