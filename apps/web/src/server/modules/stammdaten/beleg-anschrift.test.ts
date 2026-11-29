import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Anschrift auf Belegen (#923) unter Einstellungen › Rechnungen: ganz oder gar nicht, leer = Firmenanschrift. Daten erfunden. */
describe.skipIf(!testDatabaseUrl)("Anschrift auf Belegen speichern (Postgres, #923)", () => {
  let sql: postgres.Sql;
  let anschrift: typeof import("./beleg-anschrift.ts");
  const ganz = { belegAdresszusatz: "c/o Musterbüro#12", belegStrasse: "Hafenweg 3", belegPlz: "20457", belegOrt: "Hamburg" };
  const leer = { belegAdresszusatz: "", belegStrasse: "", belegPlz: "", belegOrt: "" };

  beforeAll(async () => {
    sql = await setupTestDb();
    anschrift = await import("./beleg-anschrift.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const gespeichert = () => sql`select beleg_adresszusatz, beleg_strasse, beleg_plz, beleg_ort, strasse from company`;

  it("speichert sie neben der Firmenanschrift und leert sie wieder", async () => {
    await sql`insert into company(id, strasse, plz, ort) values (1, 'Lindenstraße 12', '10969', 'Berlin') on conflict (id) do update set strasse = excluded.strasse`;
    await anschrift.saveBelegAnschrift("test-user", anschrift.belegAnschriftSchema.parse(ganz));
    expect(await gespeichert()).toEqual([
      { beleg_adresszusatz: "c/o Musterbüro#12", beleg_strasse: "Hafenweg 3", beleg_plz: "20457", beleg_ort: "Hamburg", strasse: "Lindenstraße 12" },
    ]);
    await anschrift.saveBelegAnschrift("test-user", anschrift.belegAnschriftSchema.parse(leer));
    expect(await gespeichert()).toEqual([{ beleg_adresszusatz: "", beleg_strasse: "", beleg_plz: "", beleg_ort: "", strasse: "Lindenstraße 12" }]);
  });

  it("nimmt Straße, PLZ und Ort nur zusammen an, den Zusatz auch allein", () => {
    const pruefe = (werte: Record<string, string>) => anschrift.belegAnschriftSchema.safeParse({ ...leer, ...werte }).error?.issues.map((i) => i.message);
    expect(pruefe(ganz)).toBeUndefined();
    expect(pruefe({ belegAdresszusatz: "c/o Musterbüro#12" })).toBeUndefined();
    expect(pruefe({ belegStrasse: "Hafenweg 3", belegOrt: "Hamburg" })).toEqual([
      "Anschrift auf Belegen: Straße, PLZ und Ort angeben oder alle drei leer lassen",
    ]);
    expect(pruefe({ ...ganz, belegPlz: "2045" })).toEqual(["PLZ hat fünf Ziffern"]);
  });

  it("lehnt eine halbe Anschrift auch an der Datenbank ab, an Zod vorbei", async () => {
    await sql`insert into company(id) values (1) on conflict (id) do nothing`;
    await expect(sql`update company set beleg_strasse = 'Hafenweg 3', beleg_plz = '', beleg_ort = 'Hamburg'`).rejects.toThrow(/company_beleg_anschrift_ganz/);
    await expect(sql`update company set beleg_strasse = '', beleg_plz = '20457', beleg_ort = ''`).rejects.toThrow(/company_beleg_anschrift_ganz/);
    await sql`update company set beleg_adresszusatz = 'c/o Musterbüro#12', beleg_strasse = '', beleg_plz = '', beleg_ort = ''`;
  });

  it("liest eine Einstellungsdatei ohne Anschrift auf Belegen als leer", () => {
    expect(anschrift.belegAnschriftSchema.parse({ name: "Muster Design", strasse: "Lindenstraße 12" })).toEqual(leer);
  });
});
