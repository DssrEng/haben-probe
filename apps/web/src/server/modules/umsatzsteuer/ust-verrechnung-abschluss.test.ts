import { ACCOUNTS, EXPENSE_CATEGORIES, type Kontenrahmen, type Versteuerung } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Umzug einer GmbH mit dem Journal der Kanzlei (#2647): Im Abschluss verrechnet die Kanzlei Umsatzsteuer, Vorsteuer und
// Vorauszahlungen zum 31.12. auf „Umsatzsteuer laufendes Jahr“. Die Umbuchung ändert weder die Voranmeldung für Dezember
// noch die Übersicht nach Zahlung. Alle Beträge sind erfunden.
describe.skipIf(!testDatabaseUrl)("Umbuchung der Steuersalden im Abschluss (Postgres)", () => {
  let sql: postgres.Sql;
  let imports: typeof import("../datenimport/index.ts");
  let vat: typeof import("./index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let database: typeof import("../../db/index.ts");
  const actor = "verrechnung-pruefung";
  const LAUFEND = { SKR03: "1789", SKR04: "3840" } as const;

  beforeAll(async () => {
    sql = await setupTestDb();
    imports = await import("../datenimport/index.ts");
    vat = await import("./index.ts");
    reports = await import("../auswertungen/reports.ts");
    database = await import("../../db/index.ts");
  }, 30_000);
  afterAll(async () => {
    await database?.closeDatabase();
    await sql?.end();
  });

  async function reset(kr: Kontenrahmen, mode: Versteuerung) {
    await leeren(sql)`truncate company, journal_entries, external_imports, lexoffice_imports, vat_returns, vat_frequencies, cash_entries cascade`;
    await sql`insert into company (id,name,strasse,plz,ort,email,steuernummer,bundesland,iban,versteuerung,kontenrahmen,rechtsform)
      values (1,'Erfundene Umzugs GmbH','Musterweg 1','93047','Regensburg','test@example.com','198/113/10010','BY','DE89370400440532013000',${mode},${kr},'gmbh')`;
  }

  type Zeile = { account: string; debit: number; credit: number; taxCode?: "USt19" | "VSt19" };
  const buchung = (externalId: string, date: string, lines: Zeile[]) => ({
    kind: "journal" as const,
    externalId,
    date,
    description: `Erfunden: ${externalId}`,
    lines,
  });
  const satz = (externalId: string, soll: string, haben: string, betrag: number) =>
    buchung(externalId, "2026-12-31", [
      { account: soll, debit: betrag, credit: 0 },
      { account: haben, debit: 0, credit: betrag },
    ]);
  const importieren = (kr: Kontenrahmen, source: string, entries: ReturnType<typeof buchung>[]) =>
    imports.runExternalImport(actor, { version: 2, source, kontenrahmen: kr, entries, settlements: [] }, async () => new Uint8Array());

  for (const [kr, mode] of [
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)
    it(`${kr}/${mode}: Voranmeldung Dezember und Übersicht nach Zahlung bleiben ohne die Umbuchung`, async () => {
      await reset(kr, mode);
      const a = ACCOUNTS[kr];
      const aufwand = EXPENSE_CATEGORIES.software[kr];
      await importieren(kr, "kanzlei-jahr", [
        buchung("vorauszahlung-nov", "2026-11-10", [
          { account: a.ustVorauszahlung, debit: 5_000, credit: 0 },
          { account: a.bank, debit: 0, credit: 5_000 },
        ]),
        buchung("verkauf-dez", "2026-12-05", [
          { account: a.bank, debit: 119_000, credit: 0 },
          { account: a.erloese[1900], debit: 0, credit: 100_000, taxCode: "USt19" },
          { account: a.ust[1900], debit: 0, credit: 19_000, taxCode: "USt19" },
        ]),
        buchung("einkauf-dez", "2026-12-10", [
          { account: aufwand, debit: 40_000, credit: 0 },
          { account: a.vorsteuer[1900], debit: 7_600, credit: 0, taxCode: "VSt19" },
          { account: a.bank, debit: 0, credit: 47_600 },
        ]),
      ]);
      const dezember = { year: 2026, month: 12 };
      const vorher = { werte: await vat.computedValues(dezember), euer: await reports.euerForYear(2026) };
      expect(vorher.werte).toMatchObject({ kz81: 100_000, kz66: 7_600, kz83: 11_400 });

      await importieren(kr, "kanzlei-abschluss", [
        satz("umbuchung-ust", a.ust[1900], LAUFEND[kr], 19_000),
        satz("umbuchung-vst", LAUFEND[kr], a.vorsteuer[1900], 7_600),
        satz("umbuchung-vorauszahlung", LAUFEND[kr], a.ustVorauszahlung, 5_000),
      ]);
      expect(await vat.computedValues(dezember)).toEqual(vorher.werte);
      const euer = await reports.euerForYear(2026);
      expect({ einnahmen: euer.totalEinnahmen, ausgaben: euer.totalAusgaben }).toEqual({
        einnahmen: vorher.euer.totalEinnahmen,
        ausgaben: vorher.euer.totalAusgaben,
      });
      expect(vorher.euer.totalEinnahmen).toBe(119_000);
      expect(vorher.euer.totalAusgaben).toBe(52_600);
    }, 30_000);
});
