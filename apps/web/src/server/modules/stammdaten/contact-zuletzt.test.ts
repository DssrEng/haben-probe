import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Kontakte: zuletzt verwendet für die Auswahl (Postgres)", () => {
  let sql: postgres.Sql;
  let contacts: typeof import("./contacts.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    contacts = await import("./contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate invoices, quotes, documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  /** Daten von außen als Akteur „test“ für die Audit-Trigger */
  const alsTest = (arbeit: (tx: postgres.TransactionSql) => Promise<unknown>) =>
    sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      await arbeit(tx);
    });

  async function kontakt(name: string, rollen: { kunde?: boolean; lieferant?: boolean } = { kunde: true }): Promise<string> {
    const [row] = await sql<{ id: string }[]>`
      insert into contacts (name, is_customer, is_supplier) values (${name}, ${rollen.kunde ?? false}, ${rollen.lieferant ?? false}) returning id`;
    return row!.id;
  }

  it("nimmt bei Kunden die neueste Rechnung oder das neueste Angebot, bei Lieferanten den zuletzt geänderten Beleg", async () => {
    const nordwerk = await kontakt("Nordwerk");
    const alpenblick = await kontakt("Alpenblick");
    const ohne = await kontakt("Ohne Rechnung");
    const hetzner = await kontakt("Hetzner", { lieferant: true });
    await alsTest(async (tx) => {
      await tx`insert into invoices (contact_id, issue_date, due_date, created_at) values
        (${nordwerk}, '2026-01-10', '2026-01-24', '2026-01-10T09:00:00Z'),
        (${nordwerk}, '2026-03-01', '2026-03-15', '2026-03-01T12:30:00Z'),
        (${alpenblick}, '2026-02-01', '2026-02-15', '2026-02-01T08:00:00Z')`;
      // Das Angebot ist neuer als die Rechnung: Es zählt
      await tx`insert into quotes (contact_id, issue_date, valid_until, created_at) values (${alpenblick}, '2026-04-01', '2026-05-01', '2026-04-01T07:15:00Z')`;
      await tx`insert into documents (sha256, filename, mime_type, size, supplier_contact_id, updated_at)
        values (${"a".repeat(64)}, 'hetzner.pdf', 'application/pdf', 100, ${hetzner}, '2026-02-20T10:00:00Z')`;
    });

    const kunden = await contacts.kontakteZuletzt("kunde");
    expect(Object.fromEntries(kunden)).toEqual({ [nordwerk]: "2026-03-01T12:30:00.000Z", [alpenblick]: "2026-04-01T07:15:00.000Z" });
    expect(kunden.has(ohne)).toBe(false);
    expect(Object.fromEntries(await contacts.kontakteZuletzt("lieferant"))).toEqual({ [hetzner]: "2026-02-20T10:00:00.000Z" });
  });

  it("gibt den Zeitpunkt mit der Auswahl heraus, null ohne Verwendung", async () => {
    const nordwerk = await kontakt("Nordwerk");
    await kontakt("Rheinpixel");
    await alsTest(
      (tx) => tx`insert into invoices (contact_id, issue_date, due_date, created_at) values (${nordwerk}, '2026-01-10', '2026-01-24', '2026-01-10T09:00:00Z')`,
    );
    expect((await contacts.listContactChoices("kunde")).map((c) => [c.name, c.zuletzt])).toEqual([
      ["Nordwerk", "2026-01-10T09:00:00.000Z"],
      ["Rheinpixel", null],
    ]);
  });
});
