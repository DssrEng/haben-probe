import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";

/**
 * Audit-Log, Kopf der Kette und Siegel schreibt bei getrennten Rollen nur der Trigger, nie die App-Anmeldung selbst
 * (drizzle/0454_audit_nur_trigger.sql, grantApplicationAccess in roles.ts).
 */
describe.skipIf(!testDatabaseUrl)("App-Anmeldung schreibt Audit-Log und Siegel nur über Trigger (Postgres)", () => {
  let admin: postgres.Sql;
  let app: postgres.Sql;
  const appRole = `audit_trigger_app_${process.pid}`;
  let appUrl: string;
  const rollback = new Error("nur zurückgerollte Probe");

  beforeAll(async () => {
    admin = await setupTestDb();
    await admin`create role ${admin(appRole)} login password 'audit-trigger-probe' nosuperuser nocreatedb nocreaterole`;
    const url = new URL(testDatabaseUrl!);
    url.username = appRole;
    url.password = "audit-trigger-probe";
    appUrl = url.toString();
    // Rechte wie im Betrieb: der echte Migrationsstart mit getrennter Eigentümerverbindung (grantApplicationAccess)
    const child = spawnSync(process.execPath, [fileURLToPath(new URL("./migrate.ts", import.meta.url))], {
      env: { ...process.env, DATABASE_URL: appUrl, MIGRATION_DATABASE_URL: testDatabaseUrl! },
      encoding: "utf-8",
      timeout: 60_000,
    });
    expect(child.status, `${child.stdout}\n${child.stderr}`).toBe(0);
    app = postgres(appUrl, { max: 1, onnotice: () => {} });
    await app`select set_config('haben.actor', 'audit-trigger-probe', false)`;
    await app`insert into company (id, name, kontenrahmen) values (1, 'Probe-Firma', 'SKR03') on conflict (id) do nothing`;
  }, 90_000);

  afterAll(async () => {
    await app?.end();
    if (!admin) return;
    await admin`drop owned by ${admin(appRole)}`;
    await admin`drop role if exists ${admin(appRole)}`;
    await admin.end();
  });

  const neueBuchung = async (tx: postgres.TransactionSql) => {
    const [row] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
      values ('2026-01-10', 'Probe', 'manuell', gen_random_uuid(), 'SKR03') returning id`;
    await tx`insert into journal_lines (entry_id, account, debit, credit)
      values (${row!.id}, '4920', 10000, 0), (${row!.id}, '1200', 0, 10000)`;
    return row!.id as string;
  };

  it("lehnt einen direkten Eintrag ins Audit-Log ab", async () => {
    // Ohne Änderung an Daten, mit erfundenem Akteur und Inhalt: die Kette hängt ihn als gültiges Glied an.
    await expect(
      app.begin(async (tx) => {
        await tx`insert into audit_log (actor, table_name, row_id, action, old_value, new_value)
          values ('user:erfunden', 'vat_returns', gen_random_uuid()::text, 'DELETE', '{"zahllast": 1}'::jsonb, null)`;
        throw rollback;
      }),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("lehnt ein Siegel ab, das nicht die Festschreibung schreibt", async () => {
    // Ein vorab eingetragenes Siegel blockiert sonst die spätere Festschreibung (seals_row) oder täuscht eine vor.
    await expect(
      app.begin(async (tx) => {
        const entry = await neueBuchung(tx);
        await tx`insert into seals (table_name, row_id, columns, digest) values ('journal_entries', ${entry}, '{}'::jsonb, 'erfunden')`;
        throw rollback;
      }),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("schreibt ins echte Audit-Log, auch wenn die Sitzung temporäre Tabellen anlegen darf", async () => {
    // Tiefenverteidigung: TEMP entzieht grantApplicationAccess und prüft es beim Start. Erhält die Rolle es danach
    // (Betreiber), dürfen die Triggerfunktionen trotzdem keine gleichnamige temporäre Tabelle treffen.
    const [contact] = await app`insert into contacts (name) values ('Kundin vorher') returning id`;
    const database = new URL(testDatabaseUrl!).pathname.slice(1);
    await admin`grant temporary on database ${admin(database)} to ${admin(appRole)}`;
    const probe = postgres(appUrl, { max: 1, onnotice: () => {} });
    try {
      await probe.begin(async (tx) => {
        await tx`select set_config('haben.actor', 'audit-trigger-probe', true)`;
        await tx`create temp table audit_log (actor text, table_name text, row_id text, action text, old_value jsonb,
          new_value jsonb) on commit drop`;
        await tx`update contacts set name = 'Kundin nachher' where id = ${contact!.id}`;
      });
      expect(await admin`select action from public.audit_log where table_name = 'contacts' and row_id = ${contact!.id}::text order by seq`).toEqual([
        { action: "INSERT" },
        { action: "UPDATE" },
      ]);
    } finally {
      await probe.end();
      await admin`revoke temporary on database ${admin(database)} from ${admin(appRole)}`;
    }
  });

  it("behält Suchpfad und Eigentümerrechte, auch wenn eine Migration eine Triggerfunktion neu anlegt", async () => {
    // CREATE OR REPLACE FUNCTION setzt SECURITY DEFINER und SET zurück; der Sollbestand übernähme das stillschweigend.
    const functions = await admin<{ name: string; definer: boolean; config: string[] | null }[]>`
      select p.proname as name, p.prosecdef as definer, p.proconfig as config from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype order by p.proname`;
    expect(functions.length).toBeGreaterThan(0);
    expect(functions.filter((f) => !f.config?.includes("search_path=public, pg_temp")).map((f) => f.name)).toEqual([]);
    expect(functions.filter((f) => f.definer).map((f) => f.name)).toEqual(["haben_audit", "haben_audit_chain_head", "haben_seal", "haben_seal_asset"]);
  });
});
