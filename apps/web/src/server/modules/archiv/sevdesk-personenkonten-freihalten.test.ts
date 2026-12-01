import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import accountingFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/accounting-contact.json" with { type: "json" };
import contactFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/accounting-contact-kontakte.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * Refs #2315: Kreditoren 70003 und 70004 hängen in der Fixture an gelöschten sevDesk-Kontakten. Bei der Steuerberatung
 * tragen diese Personenkonten Buchungen des alten Partners; Haben darf sie keinem neuen Kontakt geben.
 */
describe.skipIf(!testDatabaseUrl)("sevDesk-Personenkonten gelöschter Kontakte freihalten (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  const actor = "test-user";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let vergabe: typeof import("../stammdaten/personenkonten-vergabe.ts");
  // Zusätzliche Einträge nach der Fixture
  let weitere: object[] = [];
  const kontakte = contactFixture.objects.map((c) => ({ ...c, name: `Kontakt ${c.id}` }));
  const input = (name: string, extra: Record<string, unknown> = {}) => ({
    kundennummer: "",
    name,
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
    isCustomer: false,
    isSupplier: true,
    ...extra,
  });

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    contacts = await import("../stammdaten/contacts.ts");
    vergabe = await import("../stammdaten/personenkonten-vergabe.ts");
    const importPkg = await import("@haben/import");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, list }) => {
            if (path === "/Contact") return list(kontakte);
            if (path === "/AccountingContact") return list([...accountingFixture.objects, ...weitere]);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey(actor, TOKEN);
    await sevdesk.startSevdeskImport(actor, { wait: true });
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("hält die Nummern gelöschter Kontakte fest und nennt sie im Hinweis", async () => {
    expect(await sql`select role, number, source, partner_name from reserved_ledger_accounts order by number`).toEqual([
      { role: "kreditor", number: 70003, source: "sevdesk", partner_name: "<anon>" },
      { role: "kreditor", number: 70004, source: "sevdesk", partner_name: "<anon>" },
    ]);
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.progress.failed.find((f) => f.lexofficeId === "personenkonten/geloescht")?.message).toBe(
      "In sevDesk an gelöschten Kontakten, in Haben freigehalten: 70003 (<anon>), 70004 (<anon>).",
    );
    expect(await sql`select count(*)::int as n from audit_log where table_name = 'reserved_ledger_accounts'`).toEqual([{ n: 2 }]);
  });

  it("vergibt automatisch keine freigehaltene Nummer", async () => {
    const neu = await contacts.createContact(actor, input("Neuer Lieferant GmbH"));
    const result = await vergabe.vergibPersonenkonten(actor, [{ contactId: neu.id, rolle: "kreditor" }]);
    expect(result.get(vergabe.personenkontoKey(neu.id, "kreditor"))).toBe(70005);
  });

  it("lehnt eine freigehaltene Nummer von Hand ab, beim Anlegen und beim Ändern", async () => {
    await expect(contacts.createContact(actor, input("Hand GmbH", { kreditorNr: 70003 }))).rejects.toThrow(
      "Kreditor 70003 ist freigehalten: In sevDesk gehörte sie dem gelöschten Kontakt „<anon>“.",
    );
    const ohne = await contacts.createContact(actor, input("Ohne GmbH"));
    await expect(contacts.updateContact(actor, ohne.id, input("Ohne GmbH", { kreditorNr: 70004 }))).rejects.toThrow("Kreditor 70004 ist freigehalten");
  });

  it("legt bei einem zweiten Abruf nichts doppelt an", async () => {
    await sevdesk.startSevdeskImport(actor, { wait: true });
    expect(await sql`select count(*)::int as n from reserved_ledger_accounts`).toEqual([{ n: 2 }]);
    expect((await sevdesk.latestSevdeskImport())!.status).toBe("fertig");
  });

  it("hält eine Nummer nicht frei, die ein Kontakt in Haben trägt, und nennt ihn", async () => {
    await contacts.createContact(actor, input("Hand GmbH", { kreditorNr: 70006 }));
    weitere = [{ id: "493", objectName: "AccountingContact", contact: null, contactName: "Früher KG", debitorNumber: null, creditorNumber: "70006" }];
    await sevdesk.startSevdeskImport(actor, { wait: true });
    weitere = [];
    expect(await sql`select count(*)::int as n from reserved_ledger_accounts where number = 70006`).toEqual([{ n: 0 }]);
    expect((await sevdesk.latestSevdeskImport())!.progress.failed.find((f) => f.lexofficeId === "personenkonto/geloescht/kreditor/70006")?.message).toBe(
      "Kreditor 70006 eines gelöschten Kontakts aus sevDesk nicht freigehalten: Die Nummer gehört in Haben zu Hand GmbH. Prüfe mit der Steuerberatung, ob unter ihr Buchungen zweier Partner stehen.",
    );
  });

  it("lässt die Tabelle nur anhängen", async () => {
    await expect(sql`delete from reserved_ledger_accounts`).rejects.toThrow();
    await expect(sql`update reserved_ledger_accounts set number = 70099`).rejects.toThrow();
  });
});
