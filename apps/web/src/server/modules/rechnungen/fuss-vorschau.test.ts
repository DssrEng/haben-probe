import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Vorschau der Karte „Fußzeile“: Auch die eigenen Spalten zeigen die Werte, die auf dem Blatt stehen, also die Anschrift
 * auf Belegen mit Zusatz (#923) statt der Firmenanschrift. Daten erfunden.
 */
describe.skipIf(!testDatabaseUrl)("Vorschau der Fußzeile (Postgres, #923)", () => {
  let sql: postgres.Sql;
  let vorschau: typeof import("./fuss-vorschau.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    vorschau = await import("./fuss-vorschau.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const firma = (beleg: { zusatz: string; strasse: string; plz: string; ort: string }) =>
    sql`insert into company(id, name, strasse, plz, ort, beleg_adresszusatz, beleg_strasse, beleg_plz, beleg_ort)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', ${beleg.zusatz}, ${beleg.strasse}, ${beleg.plz}, ${beleg.ort})
      on conflict (id) do update set name = excluded.name, strasse = excluded.strasse, plz = excluded.plz, ort = excluded.ort,
        beleg_adresszusatz = excluded.beleg_adresszusatz, beleg_strasse = excluded.beleg_strasse, beleg_plz = excluded.beleg_plz,
        beleg_ort = excluded.beleg_ort`;

  it("füllt die Platzhalter der eigenen Spalten mit der Anschrift auf Belegen", async () => {
    await firma({ zusatz: "c/o Musterbüro#12", strasse: "Hafenweg 3", plz: "20457", ort: "Hamburg" });
    expect((await vorschau.footerPreview()).values).toMatchObject({
      firma: "Erika Mustermann",
      adresszusatz: "c/o Musterbüro#12",
      strasse: "Hafenweg 3",
      plz: "20457",
      ort: "Hamburg",
    });
  });

  it("ohne Anschrift auf Belegen mit der Firmenanschrift und ohne Zusatz", async () => {
    await firma({ zusatz: "", strasse: "", plz: "", ort: "" });
    expect((await vorschau.footerPreview()).values).toMatchObject({ adresszusatz: "", strasse: "Lindenstraße 12", plz: "10969", ort: "Berlin" });
  });
});
