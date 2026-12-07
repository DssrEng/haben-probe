import { ACCOUNTS, EXPENSE_CATEGORIES, type Kontenrahmen, type Versteuerung } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Umzug mit dem Journal der Kanzlei (#2647): Im Abschluss verrechnet die Kanzlei Umsatzsteuer, Vorsteuer und Vorauszahlungen
// zum 31.12. auf „Umsatzsteuer laufendes Jahr“. Die Umbuchung ändert weder die Voranmeldung für Dezember noch die Übersicht
// nach Zahlung, und der Abgleich zeigt keine Abweichung. Alle Beträge sind erfunden.
describe.skipIf(!testDatabaseUrl)("Umbuchung der Steuersalden im Abschluss (Postgres)", () => {
  let sql: postgres.Sql;
  let imports: typeof import("../datenimport/index.ts");
  let vat: typeof import("./index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let database: typeof import("../../db/index.ts");
  const actor = "verrechnung-pruefung";
  const LAUFEND = { SKR03: "1789", SKR04: "3840" } as const;
  const dezember = { year: 2026, month: 12 };

  beforeAll(async () => {
    sql = await setupTestDb();
    imports = await import("../datenimport/index.ts");
    vat = await import("./index.ts");
    reports = await import("../auswertungen/reports.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    database = await import("../../db/index.ts");
  }, 30_000);
  afterAll(async () => {
    await database?.closeDatabase();
    await sql?.end();
  });

  async function reset(kr: Kontenrahmen, mode: Versteuerung, rechtsform: "gmbh" | "einzelunternehmen") {
    await leeren(sql)`truncate company, journal_entries, external_imports, lexoffice_imports, vat_returns, vat_frequencies, cash_entries cascade`;
    await sql`insert into company (id,name,strasse,plz,ort,email,steuernummer,bundesland,iban,versteuerung,kontenrahmen,rechtsform)
      values (1,'Erfundene Umzugs GmbH','Musterweg 1','93047','Regensburg','test@example.com','198/113/10010','BY','DE89370400440532013000',${mode},${kr},${rechtsform})`;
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

  /** Vorauszahlung im November, Verkauf und Einkauf im Dezember, alles über die Bank */
  const jahr = (kr: Kontenrahmen) => {
    const a = ACCOUNTS[kr];
    return importieren(kr, "kanzlei-jahr", [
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
        { account: EXPENSE_CATEGORIES.software[kr], debit: 40_000, credit: 0, taxCode: "VSt19" },
        { account: a.vorsteuer[1900], debit: 7_600, credit: 0, taxCode: "VSt19" },
        { account: a.bank, debit: 0, credit: 47_600 },
      ]),
    ]);
  };

  /** Die Umbuchung der Kanzlei zum 31.12. auf „Umsatzsteuer laufendes Jahr“ */
  const abschluss = (kr: Kontenrahmen) => {
    const a = ACCOUNTS[kr];
    return importieren(kr, "kanzlei-abschluss", [
      satz("umbuchung-ust", a.ust[1900], LAUFEND[kr], 19_000),
      satz("umbuchung-vst", LAUFEND[kr], a.vorsteuer[1900], 7_600),
      satz("umbuchung-vorauszahlung", LAUFEND[kr], a.ustVorauszahlung, 5_000),
    ]);
  };

  const abweichungenDezember = async () => abgleich.abweichungen((await abgleich.vatAbgleich(dezember)).zeilen);

  for (const [kr, mode] of [
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)
    it(`${kr}/${mode}, GmbH: Voranmeldung Dezember, Übersicht nach Zahlung und Abgleich bleiben ohne die Umbuchung`, async () => {
      await reset(kr, mode, "gmbh");
      await jahr(kr);
      const vorher = { werte: await vat.computedValues(dezember), euer: await reports.euerForYear(2026) };
      expect(vorher.werte).toMatchObject({ kz81: 100_000, kz66: 7_600, kz83: 11_400 });
      expect(await abweichungenDezember()).toEqual([]);

      await abschluss(kr);
      expect(await vat.computedValues(dezember)).toEqual(vorher.werte);
      const euer = await reports.euerForYear(2026);
      expect({ einnahmen: euer.totalEinnahmen, ausgaben: euer.totalAusgaben }).toEqual({
        einnahmen: vorher.euer.totalEinnahmen,
        ausgaben: vorher.euer.totalAusgaben,
      });
      expect(vorher.euer.totalEinnahmen).toBe(119_000);
      expect(vorher.euer.totalAusgaben).toBe(52_600);
      expect(await abweichungenDezember()).toEqual([]);
    }, 30_000);

  it("SKR04/soll, Einzelunternehmen: EÜR und Gewinn nach der DATEV-Formel bleiben mit der Umbuchung", async () => {
    await reset("SKR04", "soll", "einzelunternehmen");
    await jahr("SKR04");
    const vorher = await reports.euerForYear(2026);
    expect({ einnahmen: vorher.totalEinnahmen, ausgaben: vorher.totalAusgaben }).toEqual({ einnahmen: 119_000, ausgaben: 52_600 });
    await abschluss("SKR04");

    const nachher = await reports.euerForYear(2026);
    expect({ einnahmen: nachher.totalEinnahmen, ausgaben: nachher.totalAusgaben }).toEqual({ einnahmen: 119_000, ausgaben: 52_600 });
    const { zeilen } = await abgleich.euerAbgleich(2026);
    // Einnahmen 1.000 € und 190 € Umsatzsteuer, Ausgaben 400 €, 76 € Vorsteuer und 50 € Vorauszahlung
    expect(zeilen.find((z) => z.posten === "EÜR: Gewinn nach der DATEV-Formel")).toMatchObject({ journal: 66_400, quelle: 66_400 });
    expect(abgleich.abweichungen(zeilen)).toEqual([]);
    expect(await abweichungenDezember()).toEqual([]);
  }, 30_000);
});
