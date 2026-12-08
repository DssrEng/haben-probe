import type { FintsUeberweisungsAntwort } from "@haben/import";
import { type FintsTestbank, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Prüfung des Empfängers bei einer Überweisung über FinTS (#2722). Die nachgebaute Bank kennt HKVPP nicht; deshalb
 * kommen hier nur die Antworten zur Überweisung nachgebaut (wie lib-fints sie nach der DK-Spezifikation VoP liefert),
 * Verbinden, Festhalten und Ergebnisse laufen echt.
 */

const antworten = vi.hoisted(() => ({
  ueberweisen: vi.fn(),
  bestaetigen: vi.fn(),
  mitTan: vi.fn(),
  abbrechen: vi.fn(),
}));

vi.mock("@haben/import", async (original) => ({
  ...(await original<typeof import("@haben/import")>()),
  fintsKannUeberweisen: () => true,
  fintsUeberweisungAngeboten: () => true,
  fintsUeberweisen: antworten.ueberweisen,
  fintsUeberweisungBestaetigen: antworten.bestaetigen,
  fintsUeberweisungMitTan: antworten.mitTan,
  fintsUeberweisungAbbrechen: antworten.abbrechen,
}));

const PRODUKT = "HABENTESTPRODUKT01";
const ACTOR = "test-user";
const KONTO_IBAN = "DE02120300000000202051";

const empfaenger: FintsUeberweisungsAntwort = {
  art: "empfaenger",
  pruefung: { ueberweisung: "T1", ergebnis: "noMatch", vorschlag: null, hinweise: ["Der Name passt nicht zur IBAN."] },
};
const tan: FintsUeberweisungsAntwort = {
  art: "tan",
  ueberweisung: "T1",
  anfrage: { referenz: "R1", text: "Bitte geben Sie die TAN ein.", entkoppelt: false },
};

describe.skipIf(!testDatabaseUrl)("Überweisung über FinTS: Prüfung des Empfängers (Postgres, #2722)", () => {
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
    vi.clearAllMocks();
    await leeren(sql)`truncate fints_transfer_results, sepa_transfer_items, sepa_transfers, fints_connections, bank_accounts, journal_lines,
      journal_entries, document_amounts, documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'a@example.com', '198/113/10010', 'BY', ${KONTO_IBAN}, '', 'ist', 'SKR03')`;
    const wahl = await fints.fintsVerbinden(ACTOR, { blz: "12030000", url: testbank.url, benutzer: "max", pin: "12345" }, "2026-10-21");
    if (wahl.art !== "verfahren") throw new Error("Verfahren erwartet");
    const verbunden = await vorgang.vorgangFortsetzen(ACTOR, wahl.vorgang, { verfahren: 912 });
    if (verbunden.art === "konten") await vorgang.vorgangFortsetzen(ACTOR, verbunden.vorgang, { konten: [KONTO_IBAN] });
    kontoId = (await sql`select id from bank_accounts where iban = ${KONTO_IBAN}`)[0]!.id as string;
  }, 30_000);

  async function beleg() {
    const kontakt = await contacts.createContact(ACTOR, {
      kundennummer: "",
      name: "Muster GmbH",
      strasse: "",
      plz: "",
      ort: "",
      land: "DE",
      email: "",
      ustId: "",
      iban: "DE89370400440532013000",
      leitwegId: "",
      defaultFormat: null,
      isCustomer: false,
      isSupplier: true,
    });
    const { id } = await documents.uploadDocument(ACTOR, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7]), filename: "beleg.jpg" });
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

  const ergebnisse = async () => (await sql`select status, payee_check from fints_transfer_results order by created_at`).map((r) => [r.status, r.payee_check]);

  async function bisZumEmpfaenger() {
    antworten.ueberweisen.mockResolvedValue(empfaenger);
    const schritt = await bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId: await beleg(), bankAccountId: kontoId, betrag: 11_900 }, "2026-10-21");
    if (schritt.art !== "empfaenger") throw new Error(`Empfänger erwartet, nicht ${schritt.art}`);
    return schritt;
  }

  it("zeigt die Antwort der Bank; „Trotzdem überweisen“ hält die Entscheidung fest und fragt dann nach der TAN", async () => {
    const schritt = await bisZumEmpfaenger();
    expect(schritt).toMatchObject({ ergebnis: "noMatch", name: "Muster GmbH", iban: "DE89370400440532013000", hinweise: ["Der Name passt nicht zur IBAN."] });
    // Ohne Entscheidung geht nichts weiter, auch keine Bestätigung von selbst
    await expect(vorgang.vorgangFortsetzen(ACTOR, schritt.vorgang, {})).rejects.toThrow(/entscheiden/);
    expect(antworten.bestaetigen).not.toHaveBeenCalled();

    antworten.bestaetigen.mockResolvedValue(tan);
    antworten.mitTan.mockResolvedValue({ art: "ausgefuehrt" });
    const tanSchritt = await vorgang.vorgangFortsetzen(ACTOR, schritt.vorgang, { bestaetigen: true });
    expect(antworten.bestaetigen).toHaveBeenCalledWith(expect.anything(), "T1");
    if (tanSchritt.art !== "tan") throw new Error("TAN erwartet");
    expect(await vorgang.vorgangFortsetzen(ACTOR, tanSchritt.vorgang, { tan: "123456" })).toMatchObject({ art: "fertig", ok: true });
    expect(await ergebnisse()).toEqual([
      ["gesendet", null],
      ["bestaetigt", "noMatch"],
      ["ausgefuehrt", "noMatch"],
    ]);
  }, 60_000);

  it("Abbrechen bei der Prüfung bricht bei der Bank ab und gibt den Beleg wieder frei", async () => {
    const schritt = await bisZumEmpfaenger();
    antworten.abbrechen.mockResolvedValue({ art: "abgelehnt", meldung: "" });
    expect(await vorgang.vorgangFortsetzen(ACTOR, schritt.vorgang, { bestaetigen: false })).toMatchObject({ art: "fertig", ok: true, meldung: /Abgebrochen/ });
    expect(antworten.abbrechen).toHaveBeenCalledWith(expect.anything(), "T1");
    expect(antworten.bestaetigen).not.toHaveBeenCalled();
    expect(await ergebnisse()).toEqual([
      ["gesendet", null],
      ["abgelehnt", "noMatch"],
    ]);
  }, 60_000);

  it("passt der Name, bestätigt Haben ohne Rückfrage", async () => {
    antworten.ueberweisen.mockResolvedValue({ ...empfaenger, pruefung: { ...empfaenger.pruefung, ergebnis: "match" } });
    antworten.bestaetigen.mockResolvedValue(tan);
    const schritt = await bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId: await beleg(), bankAccountId: kontoId, betrag: 11_900 }, "2026-10-21");
    expect(schritt.art).toBe("tan");
    expect(antworten.bestaetigen).toHaveBeenCalledOnce();
  }, 60_000);

  it("eine Ausnahme nach dem Festhalten heißt „unklar“ und sperrt", async () => {
    antworten.ueberweisen.mockRejectedValue(new Error("Verbindung abgebrochen"));
    const id = await beleg();
    const fertig = await bank.fintsUeberweisungStarten(ACTOR, "inhaber", { documentId: id, bankAccountId: kontoId, betrag: 11_900 }, "2026-10-21");
    expect(fertig).toMatchObject({ art: "fertig", ok: false, meldung: /unklar/ });
    expect((await bank.belegFintsUeberweisungFuer("inhaber", id))?.sperre).toMatchObject({ status: "unklar", meldung: "Verbindung abgebrochen" });
  }, 60_000);
});
