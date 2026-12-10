import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Abnahmebeispiel aus dem Datenentwurf in #497: Eine Rechnung über 100 € Aufwand ohne Umsatzsteuer betrifft mit 60 € den
 * ideellen Bereich und mit 40 € einen Zweckbetrieb, beide auf demselben Aufwandskonto. Die Zahlung ändert die Beträge nicht,
 * nach dem Vollstorno stehen beide Sphären bei 0 €, und der Sammelposten 9 bleibt von leerem KOST1 unterscheidbar.
 */
describe.skipIf(!testDatabaseUrl)("Sphärenbericht (Postgres, #497)", () => {
  let sql: postgres.Sql;
  let bericht: typeof import("./sphaeren-bericht.ts").sphaerenBericht;
  const jahr = { von: "2026-01-01", bis: "2026-12-31", seite: 1 };

  beforeAll(async () => {
    sql = await setupTestDb();
    bericht = (await import("./sphaeren-bericht.ts")).sphaerenBericht;
    await leeren(sql)`truncate journal_lines, journal_entries, cost_centers, company cascade`;
    await sql`insert into company (id, name, kontenrahmen, rechtsform, sphaeren) values (1, 'Sportfreunde gGmbH', 'SKR03', 'gmbh', true)`;
    await sql`insert into cost_centers (dimension, code, name, sphaere, created_by) values
      ('kost1', '1', 'Ideeller Bereich', 'ideell', 'test'), ('kost1', '31', 'Sportbetrieb', 'zweckbetrieb', 'test'),
      ('kost1', '9', 'Sammelposten', null, 'test'), ('kost1', 'ALT', 'Ohne Sphäre', null, 'test')`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function buchen(datum: string, text: string, zeilen: readonly { konto: string; saldo: number; kost?: string }[]) {
    return sql.begin(async (tx) => {
      const [e] = await tx<{ id: string }[]>`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values (${datum}, ${text}, 'manuell', gen_random_uuid(), 'SKR03') returning id`;
      for (const z of zeilen) {
        await tx`insert into journal_lines (entry_id, account, debit, credit, kost1) values
          (${e!.id}, ${z.konto}, ${Math.max(z.saldo, 0)}, ${Math.max(-z.saldo, 0)}, ${z.kost ?? null})`;
      }
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
      return e!.id;
    });
  }

  const gruppe = async (name: string) => (await bericht(jahr)).gruppen.find((g) => g.gruppe === name);

  it("teilt eine Rechnung auf zwei Sphären; die Zahlung ändert nichts, das Vollstorno setzt beide auf 0 €", async () => {
    const rechnung = [
      { konto: "4210", saldo: 6_000, kost: "1" },
      { konto: "4210", saldo: 4_000, kost: "31" },
      { konto: "1600", saldo: -10_000 },
    ];
    const beleg = await buchen("2026-04-01", "Hallenmiete", rechnung);
    await buchen("2026-04-05", "Zahlung Hallenmiete", [
      { konto: "1600", saldo: 10_000 },
      { konto: "1200", saldo: -10_000 },
    ]);
    expect(await gruppe("ideell")).toMatchObject({ name: "Ideeller Bereich", ertrag: 0, aufwand: 6_000, ergebnis: -6_000 });
    expect(await gruppe("zweckbetrieb")).toMatchObject({ name: "Zweckbetrieb", aufwand: 4_000, ergebnis: -4_000 });
    expect(await gruppe("ohneZuordnung")).toMatchObject({ ertrag: 0, aufwand: 0 });

    const ideell = await bericht({ ...jahr, gruppe: "ideell" });
    expect(ideell.buchungen).toEqual([
      { id: expect.any(String), buchungId: beleg, datum: "2026-04-01", text: "Hallenmiete", konto: "4210", kost1: "1", art: "aufwand", betrag: 6_000 },
    ]);

    const storno = await buchen(
      "2026-04-10",
      "Storno Hallenmiete",
      rechnung.map((z) => ({ ...z, saldo: -z.saldo })),
    );
    expect(await gruppe("ideell")).toMatchObject({ aufwand: 0, ergebnis: 0 });
    expect(await gruppe("zweckbetrieb")).toMatchObject({ aufwand: 0, ergebnis: 0 });
    const zweckbetrieb = await bericht({ ...jahr, gruppe: "zweckbetrieb" });
    expect(zweckbetrieb.buchungen.map((b) => [b.buchungId, b.kost1, b.betrag])).toEqual([
      [storno, "31", -4_000],
      [beleg, "31", 4_000],
    ]);
  });

  it("hält den Sammelposten 9 von leerem KOST1 getrennt und ergibt zusammen das Ergebnis der GuV", async () => {
    await buchen("2026-05-02", "Spende", [
      { konto: "1200", saldo: 20_000 },
      { konto: "8400", saldo: -20_000, kost: "9" },
    ]);
    await buchen("2026-05-03", "Kontoführung", [
      { konto: "4970", saldo: 1_500 },
      { konto: "1200", saldo: -1_500 },
    ]);
    await buchen("2026-05-04", "Altbestand", [
      { konto: "4530", saldo: 700, kost: "ALT" },
      { konto: "1200", saldo: -700 },
    ]);
    const { gruppen, gesamt } = await bericht(jahr);
    expect(gruppen.find((g) => g.gruppe === "sammelposten")).toMatchObject({ name: "Sammelposten (KOST1 9)", ertrag: 20_000, aufwand: 0 });
    expect(gruppen.find((g) => g.gruppe === "ohneZuordnung")).toMatchObject({ ertrag: 0, aufwand: 1_500 });
    expect(gruppen.find((g) => g.gruppe === "ohneSphaere")).toMatchObject({ name: "KOST1 ohne Sphäre", aufwand: 700 });
    expect(gesamt).toEqual({ ertrag: 20_000, aufwand: 2_200, ergebnis: 17_800 });

    const { jahresabschluss } = await import("../jahresabschluss/index.ts");
    const abschluss = await jahresabschluss(2026, "2027-02-01");
    expect(abschluss.kapitalgesellschaft && abschluss.report.jahresergebnis).toBe(gesamt.ergebnis);

    const ohne = await bericht({ ...jahr, gruppe: "ohneZuordnung" });
    expect(ohne.buchungen.map((b) => [b.text, b.konto, b.kost1, b.betrag])).toEqual([["Kontoführung", "4970", null, 1_500]]);
  });

  it("zeigt Kennungen ohne Sphäre nur, wenn sie im Zeitraum gebucht sind", async () => {
    const { gruppen } = await bericht({ ...jahr, von: "2026-04-01", bis: "2026-04-30" });
    expect(gruppen.map((g) => g.gruppe)).toEqual(["ideell", "vermoegensverwaltung", "zweckbetrieb", "wirtschaftlich", "sammelposten", "ohneZuordnung"]);
  });
});
