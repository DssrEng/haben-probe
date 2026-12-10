import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";

const migration = readFileSync(new URL("../../../drizzle/0458_dauerbelege_ohne_prozent.sql", import.meta.url), "utf8").split("--> statement-breakpoint");

describe.skipIf(!testDatabaseUrl)("Dauerbelege: Update nach der Umstellung auf Positionen (#2311, Postgres)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  it("bricht mit dem Updateweg ab und erhält alle Werte, bis auch die letzte Vorlage umgestellt ist", async () => {
    await sql.begin(async (tx) => {
      await tx`create temporary table recurring_documents (
        private_share smallint not null constraint recurring_documents_private_share check (private_share between 0 and 100),
        amounts jsonb not null
      ) on commit drop`;
      await tx`insert into recurring_documents values (0, '[]'), (25, '[]')`;
      const migrieren = () =>
        tx.savepoint(async (sp) => {
          for (const statement of migration) await sp.unsafe(statement);
        });
      await expect(migrieren()).rejects.toThrow(/0\.17\.0/);
      expect(await tx`select private_share from recurring_documents order by private_share`).toEqual([{ private_share: 0 }, { private_share: 25 }]);
      const zeilen = [
        { category: "telefon", net: 3000 },
        { category: "privatentnahme", net: 1000 },
      ];
      await tx`update recurring_documents set private_share = 0, amounts = ${JSON.stringify(zeilen)}::jsonb where private_share = 25`;
      await migrieren();
      expect(await tx`select * from recurring_documents order by jsonb_array_length(amounts)`).toEqual([{ amounts: [] }, { amounts: zeilen }]);
      expect(
        await tx`select conname from pg_constraint where conrelid = 'pg_temp.recurring_documents'::regclass and conname = 'recurring_documents_private_share'`,
      ).toEqual([]);
    });
  });
});
