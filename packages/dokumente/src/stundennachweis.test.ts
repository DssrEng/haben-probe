import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { texts } from "./i18n.ts";
import { gmbhSeller, sampleBuyer, sampleSeller } from "./samples.ts";
import { timesheetPdf, timesheetPdfData, type TimesheetDocument, type TimesheetEntry } from "./stundennachweis.ts";

const hasPoppler = spawnSync("pdftotext", ["-v"]).status === 0;

/** Text eines PDFs mit pdftotext -layout (poppler-utils); nur mit hasPoppler aufrufen */
function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-stundennachweis-"));
  try {
    writeFileSync(join(dir, "nachweis.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "nachweis.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const entries: TimesheetEntry[] = [
  { workedOn: "2026-10-01", minutes: 90, description: "Konzeption Schnittstelle", project: "Portal", hourlyRateCents: 9500 },
  { workedOn: "2026-10-02", minutes: 100, description: "Umsetzung; Tests", project: "", hourlyRateCents: 9500 },
  { workedOn: "2026-10-05", minutes: 480, description: "Workshop", project: "Portal", hourlyRateCents: 9500 },
];

const doc = (overrides: Partial<TimesheetDocument> = {}): TimesheetDocument => ({
  number: "2026-042",
  issueDate: "2026-11-02",
  currency: "EUR",
  seller: sampleSeller,
  buyer: sampleBuyer,
  entries,
  ...overrides,
});

describe("Stundennachweis (#417)", () => {
  it("zeigt je Eintrag Datum, Projekt, Tätigkeit und Dauer, die Summe in Stunden und Minuten und als Dezimalzahl", () => {
    const data = timesheetPdfData(doc());
    expect(data.title).toBe("Stundennachweis");
    expect(data.meta).toEqual([
      { label: "Zur Rechnung", value: "2026-042 vom 02.11.2026" },
      { label: "Kunde", value: sampleBuyer.name },
      { label: "Leistungszeitraum", value: "01.10.2026 – 05.10.2026" },
    ]);
    expect(data.columns.map((c) => c.label)).toEqual(["Datum", "Projekt", "Tätigkeit", "Dauer"]);
    expect(data.rows).toEqual([
      ["01.10.2026", "Portal", "Konzeption Schnittstelle", "1:30"],
      ["02.10.2026", "", "Umsetzung; Tests", "1:40"],
      ["05.10.2026", "Portal", "Workshop", "8:00"],
    ]);
    // 670 Minuten = 11,1666… Std., gerundet wie die Menge der Position auf Tausendstel
    expect(data.totals).toEqual([{ label: "Summe", value: "11:10 (11,167 Std.)" }]);
  });

  it("lässt die Spalte Projekt weg, wenn kein Eintrag eins hat, und zeigt einen einzelnen Arbeitstag als Datum", () => {
    const data = timesheetPdfData(doc({ entries: [{ ...entries[0]!, project: "" }] }));
    expect(data.columns.map((c) => c.label)).toEqual(["Datum", "Tätigkeit", "Dauer"]);
    expect(data.meta.at(-1)).toEqual({ label: "Leistungszeitraum", value: "01.10.2026" });
  });

  it("zeigt den Stundensatz nur bei verschiedenen Sätzen, dann mit einer Summe je Satz", () => {
    const mixed = [...entries, { workedOn: "2026-10-06", minutes: 60, description: "Rufbereitschaft", project: "", hourlyRateCents: 12000 }];
    const data = timesheetPdfData(doc({ entries: mixed }));
    expect(data.columns.map((c) => c.label)).toEqual(["Datum", "Projekt", "Tätigkeit", "Stundensatz", "Dauer"]);
    // Betrag wie überall auf den Belegen, mit geschütztem Leerzeichen vor dem Währungszeichen
    const money = texts("de").money;
    expect(data.rows.at(-1)).toEqual(["06.10.2026", "", "Rufbereitschaft", money(12_000), "1:00"]);
    expect(money(12_000)).toMatch(/^120,00\s€$/);
    expect(data.totals).toEqual([
      { label: `Summe zu ${money(9500)}`, value: "11:10 (11,167 Std.)" },
      { label: `Summe zu ${money(12_000)}`, value: "1:00 (1 Std.)" },
      { label: "Summe", value: "12:10 (12,167 Std.)" },
    ]);
  });

  it("auf Englisch mit englischen Beschriftungen und Datumsangaben", () => {
    const data = timesheetPdfData(doc({ language: "en" }));
    expect(data.title).toBe("Timesheet");
    expect(data.meta[0]).toEqual({ label: "Relating to invoice", value: "2026-042 of 2 Nov 2026" });
    expect(data.columns.map((c) => c.label)).toEqual(["Date", "Project", "Activity", "Duration"]);
    expect(data.totals).toEqual([{ label: "Total", value: "11:10 (11.167 hrs)" }]);
  });

  it("die Dezimalsumme ist die Summe der Positionen: je Satz einmal gerundet, nicht über alle Minuten", () => {
    const twenty = (hourlyRateCents: number): TimesheetEntry => ({ workedOn: "2026-10-01", minutes: 20, description: "", project: "", hourlyRateCents });
    // Je Satz 0,333 Std. wie in den Positionen, zusammen 0,666; über 40 Minuten gerundet wären es 0,667
    expect(timesheetPdfData(doc({ entries: [twenty(9500), twenty(12_000)] })).totals.at(-1)).toEqual({ label: "Summe", value: "0:40 (0,666 Std.)" });
  });

  it("ergibt ein PDF mit Dateinamen aus der Rechnungsnummer, ohne Zeichen, die in Dateinamen nicht gehen", () => {
    const nachweis = timesheetPdf(doc({ number: "RE/2026/042", seller: gmbhSeller }));
    expect(nachweis?.filename).toBe("Stundennachweis-RE-2026-042.pdf");
    expect(Buffer.from(nachweis!.pdf.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    expect(timesheetPdf(doc({ language: "en" }))?.filename).toBe("Timesheet-2026-042.pdf");
  });

  it("ohne Einträge gibt es keinen Nachweis", () => {
    expect(timesheetPdf(doc({ entries: [] }))).toBeNull();
  });

  it.skipIf(!hasPoppler)("das PDF trägt Kopf, Einträge, Summe und den Fuß mit den Pflichtangaben der GmbH", () => {
    const text = pdfText(timesheetPdf(doc({ number: "RE/2026/042", seller: gmbhSeller }))!.pdf);
    expect(text).toContain("Stundennachweis");
    expect(text).toMatch(/Zur Rechnung\s+RE\/2026\/042 vom 02\.11\.2026/);
    expect(text).toMatch(/01\.10\.2026\s+Portal\s+Konzeption Schnittstelle\s+1:30/);
    expect(text).toMatch(/Summe\s+11:10 \(11,167 Std\.\)/);
    expect(text).toContain("Geschäftsführung");
  });
});
