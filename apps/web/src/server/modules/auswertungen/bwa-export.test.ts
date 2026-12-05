import { bwaZeitraum, depreciationAccount, EXPENSE_CATEGORIES, form01Zeile, form43Zeile, type Kontenrahmen } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeseAnfrage } from "../../lese-route.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { AssetInput } from "../buchhaltung/assets.ts";

/*
 * Export der BWA (#1635) als CSV und PDF: Kopf aus den Firmendaten, Kontennachweis im Zeitraum, für Einzelunternehmen (Form 43)
 * und GmbH (Form 01), SKR03 und SKR04, Ist und Soll, je einmal statt in jeder Kombination. Die Route wie die Steuerberatung sie
 * abruft: im Nur-Lesen-Rahmen (lese-route.ts). Alle Daten sind erfunden.
 */

vi.mock("../../rollen.ts", () => ({ pruefeZugriff: async () => ({ id: "stb", name: "Kanzlei", email: "k@example.de", role: "steuerberatung" }) }));

const actor = "test-user";
const maerz = bwaZeitraum("monat", 2026, 3);

/** Breite der ersten Seite in Punkt, aus der MediaBox im PDF (ohne pdf-lib, das nur @haben/dokumente kennt) */
async function seitenbreite(antwort: Response) {
  const text = new TextDecoder("latin1").decode(await antwort.arrayBuffer());
  return Math.round(Number(/\/MediaBox \[0 0 ([\d.]+) /.exec(text)?.[1]));
}

// Kamera: linear 48 Monate ab März, 50 € im Monat
const kamera = {
  name: "Kamera",
  kind: "sonstiges",
  method: "linear",
  acquisitionDate: "2026-03-10",
  cost: 240_000,
  usefulLifeMonths: 48,
  openingDate: null,
  openingBookValue: null,
  disposalDate: null,
  note: "",
} as unknown as AssetInput;

describe.skipIf(!testDatabaseUrl)("Export der BWA (Postgres, #1635)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("../belege/documents.ts");
  let assets: typeof import("../buchhaltung/assets.ts");
  let bwa: typeof import("./bwa.ts");
  let bwaExport: typeof import("./bwa-export.ts");
  let docSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../belege/documents.ts");
    assets = await import("../buchhaltung/assets.ts");
    bwa = await import("./bwa.ts");
    bwaExport = await import("./bwa-export.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(versteuerung: "ist" | "soll", kontenrahmen: Kontenrahmen, rechtsform: string) {
    await leeren(sql)`truncate iab_zuordnungen, iab_abzuege, asset_depreciations, assets, allocations, bank_transactions, bank_imports, bank_accounts,
      journal_lines, journal_entries, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland, rechtsform)
      values (1, 'Lindgrün Gestaltung', ${versteuerung}, ${kontenrahmen}, 'BY', ${rechtsform})`;
  }

  /** Gebuchter Beleg, privat bezahlt: zählt am Belegdatum */
  async function beleg(date: string, net: number, category: "edv" | "software") {
    docSeq++;
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, docSeq % 256, 8, 9]), filename: `b${docSeq}.jpg` });
    await documents.updateDocument(actor, id, {
      supplierName: "Rechenzentrum Süd",
      supplierUstId: "",
      invoiceNumber: `R${docSeq}`,
      documentDate: date,
      dueDate: null,
      category,
      payment: "privat",
      note: "",
      amounts: [{ taxRate: 1900, net, tax: Math.round(net * 0.19) }],
      privateShare: 0,
      reverseCharge: null,
    });
    await documents.bookDocument(actor, id);
  }

  async function datenAnlegen() {
    // Im Februar: kumuliert, aber nicht im Nachweis des März
    await beleg("2026-02-10", 3_000, "edv");
    await beleg("2026-03-05", 20_000, "edv");
    await beleg("2026-03-20", 5_000, "edv");
    // Im April: nicht im Nachweis des März
    await beleg("2026-04-02", 7_000, "edv");
    await assets.createAsset(actor, kamera);
  }

  const zeileVon = (e: { nachweis: readonly { key: string }[] }, key: string) =>
    e.nachweis.find((z) => z.key === key) as import("@haben/core").BwaNachweisZeile;

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`Einzelunternehmen: Kopf, Zeilen wie die Seite, Kontennachweis je Konto und Anlage (${kontenrahmen}, ${versteuerung})`, async () => {
      await reset(versteuerung, kontenrahmen, "einzelunternehmen");
      await datenAnlegen();
      const e = await bwaExport.bwaExport({ zeitraum: maerz, vergleich: "vorjahr", leer: false }, "2026-04-03");
      expect([e.form, e.firma, e.kontenrahmen, e.versteuerung, e.stand]).toEqual(["form43", "Lindgrün Gestaltung", kontenrahmen, versteuerung, "2026-04-03"]);
      expect(e.zeilen).toEqual((await bwa.bwaBericht(maerz, "vorjahr", undefined, "2026-04-03")).zeilen);
      expect(e.afaAnteilig).toBe(true);

      const edvZeile = form43Zeile(kontenrahmen, "ausgabe:edv");
      expect(zeileVon(e, edvZeile).posten).toEqual([
        { konto: EXPENSE_CATEGORIES.edv[kontenrahmen], bezeichnung: EXPENSE_CATEGORIES.edv.label, betrag: 25_000 },
      ]);
      expect(zeileVon(e, "abschreibungen").posten).toEqual([{ konto: null, bezeichnung: "Kamera", betrag: 5_000, vermerk: "anteilig" }]);
      // Je Zeile ergibt der Nachweis den Betrag der Zeile; Zeilen ohne Beträge fehlen
      expect(e.nachweis.every((z) => z.posten.length > 0)).toBe(true);
      for (const z of e.nachweis)
        expect(
          z.posten.reduce((s, p) => s + p.betrag, 0),
          z.key,
        ).toBe(e.zeilen.find((w) => w.key === z.key)!.betrag);

      const csv = await bwaExport.bwaDatei({ zeitraum: maerz, vergleich: "vorjahr", leer: false }, "csv", "a4", "2026-04-03");
      expect(csv.filename).toBe("BWA-2026-03.csv");
      expect(csv.format === "csv" && csv.csv).toContain(
        `${zeileVon(e, edvZeile).label};${EXPENSE_CATEGORIES.edv[kontenrahmen]};${EXPENSE_CATEGORIES.edv.label};250,00;`,
      );
    }, 60_000);
  }

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const) {
    it(`GmbH: Form 01 mit Konten aus den Salden und den Anlagen darin (${kontenrahmen}, ${versteuerung})`, async () => {
      await reset(versteuerung, kontenrahmen, "gmbh");
      await datenAnlegen();
      const e = await bwaExport.bwaExport({ zeitraum: maerz, vergleich: "keiner", leer: true }, "2026-04-03");
      expect([e.form, e.kontenrahmen, e.versteuerung, e.vergleich, e.leer]).toEqual(["form01", kontenrahmen, versteuerung, null, true]);
      const edvKonto = EXPENSE_CATEGORIES.edv[kontenrahmen];
      const edv = zeileVon(e, form01Zeile(kontenrahmen, edvKonto)!);
      expect(edv.posten.map((p) => [p.konto, p.betrag])).toEqual([[edvKonto, 25_000]]);
      const afa = zeileVon(e, "abschreibungen");
      const afaKonto = depreciationAccount("sonstiges", "linear", kontenrahmen);
      expect(afa.posten.map((p) => [p.konto, p.betrag])).toEqual([[afaKonto, 5_000]]);
      expect(afa.davon).toEqual([{ konto: null, bezeichnung: "Kamera", betrag: 5_000, vermerk: "anteilig" }]);
      expect(e.nachweis.every((z) => z.posten.length > 0)).toBe(true);
      for (const z of e.nachweis)
        expect(
          z.posten.reduce((s, p) => s + p.betrag, 0),
          z.key,
        ).toBe(e.zeilen.find((w) => w.key === z.key)!.betrag);
    }, 60_000);
  }

  describe("Route /api/auswertungen/bwa/<format> für die Steuerberatung", () => {
    const abrufen = async (format: string, abfrage: string) => {
      const { Route } = await import("../../../routes/api/auswertungen/bwa.$format.ts");
      const { handlers } = Route.options.server as { handlers: { GET: (args: LeseAnfrage<"format">) => Promise<Response> } };
      return handlers.GET({ request: new Request(`http://localhost/api/auswertungen/bwa/${format}?${abfrage}`), params: { format } });
    };

    it("GmbH: PDF quer auf A3 als Download, nur lesend; die Auswahl wie auf der Seite", async () => {
      await reset("soll", "SKR04", "gmbh");
      await datenAnlegen();
      const antwort = await abrufen("pdf", "jahr=2026&zeitraum=q1&vergleich=vorperiode&papier=a3");
      expect(antwort.status).toBe(200);
      expect(antwort.headers.get("Content-Disposition")).toBe("attachment; filename*=UTF-8''BWA-2026-Q1.pdf");
      expect(await seitenbreite(antwort)).toBe(1191);
    }, 60_000);

    it("Einzelunternehmen: CSV eines freien Zeitraums mit leeren Zeilen; A4 ohne Angabe", async () => {
      await reset("ist", "SKR03", "einzelunternehmen");
      await datenAnlegen();
      const csv = await abrufen("csv", "jahr=2026&zeitraum=frei&von=2026-03-04&bis=2026-03-25&vergleich=keiner&leer=1");
      expect(csv.headers.get("Content-Disposition")).toBe("attachment; filename*=UTF-8''BWA-2026-03-04-bis-2026-03-25.csv");
      const text = await csv.text();
      expect(text).toContain("Zeitraum;04.03.2026–25.03.2026");
      // „leer=1“: auch Zeilen ohne Beträge
      expect(text).toContain("Material- und Wareneinkauf;0,00;");
      const pdf = await abrufen("pdf", "jahr=2026&zeitraum=m3");
      expect(await seitenbreite(pdf)).toBe(842);
    }, 60_000);

    it.each([
      ["xlsx", "jahr=2026&zeitraum=m3", 404],
      ["pdf", "jahr=2026&zeitraum=m3&papier=a5", 404],
      ["csv", "jahr=2026&zeitraum=woche", 404],
      ["csv", "jahr=2026&zeitraum=frei&von=2026-03-10&bis=2026-03-01", 400],
      ["csv", "jahr=2026&zeitraum=frei&von=2020-01-01&bis=2026-03-01", 400],
    ])("%s?%s ergibt %i", async (format, abfrage, status) => {
      expect((await abrufen(format, abfrage)).status).toBe(status);
    });
  });
});
