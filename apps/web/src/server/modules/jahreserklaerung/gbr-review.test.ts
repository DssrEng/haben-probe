import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Keine KI-Auslesung im Test
vi.mock("../belege/extraction.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../belege/extraction.ts")>()),
  extractionAvailable: () => false,
}));

const actor = "test-user";
const text = (bytes: Uint8Array | undefined) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

// Review #2183: Feststellung, Verteilungsschlüssel und Jahresarchiv der GbR. Alle Daten sind erfunden.
describe.skipIf(!testDatabaseUrl)("GbR im Review (Postgres)", () => {
  let sql: postgres.Sql;
  let stammdaten: typeof import("../stammdaten/index.ts");
  let jahreserklaerung: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let exporter: typeof import("../archiv/export.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    stammdaten = await import("../stammdaten/index.ts");
    jahreserklaerung = await import("./index.ts");
    bank = await import("../bank/index.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    exporter = await import("../archiv/export.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate cash_entries, allocations, journal_entries, gbr_partners, gbr_shares, company cascade`;
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04") {
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, rechtsform, kontenrahmen, versteuerung)
      values (1, 'Testgesellschaft GbR', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', 'gbr', ${kontenrahmen}, 'ist')`;
    await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B" });
  }

  // DATEV „Zuwendungen, Spenden“: SKR03 1840, SKR04 2250 (ACCOUNTS[kr].spenden); beide sind Privatkonten
  for (const [kontenrahmen, spende, einlage] of [
    ["SKR03", "1840", "1890"],
    ["SKR04", "2250", "2180"],
  ] as const) {
    it(`zählt die Spende als Entnahme wie die Gegenbuchung als Einlage (${kontenrahmen} ${spende})`, async () => {
      await firma(kontenrahmen);
      await buchhaltung.createManualEntry(
        actor,
        {
          date: "2025-05-10",
          description: "Spende, privat bezahlt",
          lines: [
            { account: spende, debit: 5_000, credit: 0 },
            { account: einlage, debit: 0, credit: 5_000 },
          ],
        },
        "2026-01-15",
      );
      expect((await jahreserklaerung.gbrReport(2025, 0)).ohneZuordnung).toEqual({ einlagen: 5_000, entnahmen: 5_000 });
    });
  }

  it("nimmt einen ausgeschiedenen Gesellschafter beim erneuten Speichern aus dem Verteilungsschlüssel", async () => {
    await firma("SKR03");
    await stammdaten.saveGbrPartner(actor, { number: 3, name: "Testperson C" });
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 1 },
      { partnerNumber: 2, weight: 1 },
    ]);
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 3 },
      { partnerNumber: 3, weight: 1 },
    ]);
    const report = await jahreserklaerung.gbrReport(2025, 40_000);
    expect(report.gewichtSumme).toBe(4);
    expect(report.rows.map((r) => [r.number, r.gewinnanteil])).toEqual([
      [1, 30_000],
      [2, null],
      [3, 10_000],
    ]);
  });

  it("legt die Feststellung und die Beteiligtennummer der Buchung ins Jahresarchiv", async () => {
    await firma("SKR04");
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 2 },
      { partnerNumber: 2, weight: 1 },
    ]);
    await bank.createCashEntry(actor, { kind: "einlage", date: "2025-03-03", amount: 12_345, partnerNumber: 2 }, "2026-01-15");
    expect(await exporter.exportYears(new Date("2026-01-15T10:00:00Z"))).toContain(2025);
    const chunks: Uint8Array[] = [];
    for await (const chunk of exporter.exportYear(2025, new Date("2026-01-15T10:00:00Z"))) chunks.push(chunk);
    const files = unzipSync(Buffer.concat(chunks));
    const feststellung = text(files["steuer/feststellung.csv"]).split("\r\n").filter(Boolean);
    expect(feststellung[0]).toContain("Beteiligtennummer");
    expect(feststellung.find((z) => z.includes("Testperson B"))).toContain("123,45");
    const journal = text(files["buchungen/journal.csv"]).split("\r\n").filter(Boolean);
    const header = journal[0]!.split(";");
    const spalte = header.findIndex((h) => h.includes("Beteiligtennummer"));
    expect(spalte).toBeGreaterThan(-1);
    expect(journal.slice(1).map((z) => z.split(";")[spalte])).toContain("2");
    const kasse = text(files["kasse/kassenbuch.csv"]).split("\r\n").filter(Boolean);
    expect(kasse[0]).toContain('"Beteiligtennummer";"Gesellschafter"');
    expect(kasse.find((z) => z.includes("123,45"))).toMatch(/;2;"Testperson B"$/);
  }, 60_000);
});
