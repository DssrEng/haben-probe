import { DEFAULT_OPTIONS, dunningAmounts, type FooterAlign, type LetterheadOptions } from "@haben/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDunningPdf } from "./dunning.ts";
import { renderInvoicePdf } from "./pdf.ts";
import { gmbhSeller, sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import type { Letterhead } from "./types.ts";
import { templateInputs } from "./vorlage-eingaben.ts";

/** Leere Zeilen und Ausrichtung der Spalten im Fuß (#2046), an der Lage der Wörter im gesetzten PDF */
type Wort = { text: string; x: number; y: number; end: number };

function worte(pdf: Uint8Array): Wort[] | null {
  const dir = mkdtempSync(join(tmpdir(), "haben-fuss-ausrichtung-"));
  try {
    writeFileSync(join(dir, "beleg.pdf"), pdf);
    const xml = execFileSync("pdftotext", ["-bbox", "-l", "1", join(dir, "beleg.pdf"), "-"], { encoding: "utf8" });
    return [...xml.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)</g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      end: Number(m[3]),
      text: m[4]!,
    }));
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const hatPdftotext = worte(renderInvoicePdf(sampleDocument())) !== null;

// Vier, zwei, eine und drei Zeilen; leere Zeilen am Anfang und in der Mitte
const SPALTEN = ["{firma}\n{strasse}\n{plz} {ort}\nLETZTEZEILE", "\nBANKMARKE", "STEUERMARKE {steuernummer}", "MITTEOBEN\n\nMITTEUNTEN"];

const optionen = (footerAlign: FooterAlign) => ({ ...DEFAULT_OPTIONS, footerColumns: SPALTEN, footerCustom: true, footerAlign });

const VORLAGEN: { name: string; layout?: Letterhead["layout"] }[] = [
  { name: "Klar Klassisch (rechnung.typ, mahnung.typ)" },
  { name: "Klar Standard (layout-basis.typ)", layout: { id: "klar", optionen: { fassung: "standard" } } },
  { name: "Modern", layout: { id: "modern" } },
];

const rechnung = (layout: Letterhead["layout"], align: FooterAlign) =>
  renderInvoicePdf({ ...sampleDocument(), ...(layout ? { layout } : {}), options: optionen(align) });

const mahnung = (layout: Letterhead["layout"], align: FooterAlign, options: LetterheadOptions = optionen(align)) =>
  buildDunningPdf({
    level: 2,
    date: "2026-10-16",
    dueDate: "2026-10-26",
    seller: sampleSeller,
    buyer: sampleBuyer,
    invoice: { number: "2026-034", issueDate: "2026-09-02", dueDate: "2026-09-16" },
    amounts: dunningAmounts({ open: 1_740_958, dueDate: "2026-09-16", date: "2026-10-16", fee: 5_000, flatFee: true, interestRate: 1_027 }),
    intro: "leider haben wir keinen Zahlungseingang erhalten.",
    closing: "Sollten Sie bereits gezahlt haben, ist dieses Schreiben gegenstandslos.",
    ...(layout ? { layout } : {}),
    options,
  });

/** Höhe der Oberkante eines Worts; die erste Fundstelle von unten, also im Fuß */
function hoehe(alle: Wort[], text: string): number {
  const treffer = alle.filter((wort) => wort.text === text);
  expect(treffer.length, `„${text}“ nicht im PDF`).toBeGreaterThan(0);
  return Math.max(...treffer.map((wort) => wort.y));
}

describe.skipIf(!hatPdftotext)("Fußzeile: leere Zeilen und Ausrichtung der Spalten (#2046)", () => {
  describe.each([
    ["Rechnung", rechnung],
    ["Mahnung", mahnung],
  ] as const)("%s", (_art, setzen) => {
    it.each(VORLAGEN)("$name: oben bündig, leere Zeilen am Anfang und in der Mitte bleiben stehen", ({ layout }) => {
      const alle = worte(setzen(layout, "oben"))!;
      const zeile = hoehe(alle, "Lindenstraße") - hoehe(alle, "Erika");
      expect(zeile).toBeGreaterThan(0);
      expect(hoehe(alle, "STEUERMARKE")).toBeCloseTo(hoehe(alle, "Erika"), 0);
      expect(hoehe(alle, "MITTEOBEN")).toBeCloseTo(hoehe(alle, "Erika"), 0);
      // Die leere erste Zeile schiebt BANKMARKE in die zweite, die leere mittlere MITTEUNTEN in die dritte
      expect(hoehe(alle, "BANKMARKE")).toBeCloseTo(hoehe(alle, "Lindenstraße"), 0);
      expect(hoehe(alle, "MITTEUNTEN")).toBeCloseTo(hoehe(alle, "10969"), 0);
    });

    it.each(VORLAGEN)("$name: unten bündig auf der letzten Zeile, der Fuß bleibt gleich hoch", ({ layout }) => {
      const oben = worte(setzen(layout, "oben"))!;
      const unten = worte(setzen(layout, "unten"))!;
      const letzte = hoehe(unten, "LETZTEZEILE");
      expect(hoehe(unten, "BANKMARKE")).toBeCloseTo(letzte, 0);
      expect(hoehe(unten, "STEUERMARKE")).toBeCloseTo(letzte, 0);
      expect(hoehe(unten, "MITTEUNTEN")).toBeCloseTo(letzte, 0);
      // Die längste Spalte steht wie oben bündig: Rand und Höhe des Fußes ändern sich nicht
      expect(hoehe(unten, "Erika")).toBeCloseTo(hoehe(oben, "Erika"), 1);
      expect(hoehe(unten, "MITTEOBEN")).toBeCloseTo(hoehe(unten, "Lindenstraße"), 0);
    });
  });

  it("die automatische Fußzeile steht unten bündig ebenso", () => {
    const automatisch = (footerAlign: FooterAlign) => worte(renderInvoicePdf({ ...sampleDocument(), options: { ...DEFAULT_OPTIONS, footerAlign } }))!;
    // Kontakt hat mehr Zeilen als die Steuernummern: unten bündig rückt deren erste Zeile nach unten
    expect(hoehe(automatisch("unten"), "Steuernummer")).toBeGreaterThan(hoehe(automatisch("oben"), "Steuernummer") + 1);
  });

  it.each([
    ["Elegant", { id: "elegant", optionen: { fuss: "rechts" } }],
    ["Atelier", { id: "atelier", optionen: { fuss: "rechts" } }],
  ] as const)("%s mit Fuß in der Randspalte setzt die leeren Zeilen mit", (_name, layout) => {
    const alle = worte(rechnung(layout, "unten"))!;
    expect(hoehe(alle, "MITTEUNTEN") - hoehe(alle, "MITTEOBEN")).toBeGreaterThan(1.5 * (hoehe(alle, "Lindenstraße") - hoehe(alle, "Erika")));
  });
});

describe("Ausrichtung im Feldvertrag (#2046)", () => {
  const look = (letterhead: Letterhead) => (templateInputs({}, letterhead) as { look: { footerAlign: FooterAlign } }).look;

  it("gibt die Wahl an eingebaute und eigene Layouts weiter, ab Werk oben", () => {
    expect(look({}).footerAlign).toBe("oben");
    expect(look({ options: { ...DEFAULT_OPTIONS, footerAlign: "unten" } }).footerAlign).toBe("unten");
    expect(look({ layout: { id: "modern" }, options: { ...DEFAULT_OPTIONS, footerAlign: "unten" } }).footerAlign).toBe("unten");
  });

  it("eine ältere Gestaltung ohne die Wahl steht oben", () => {
    const { footerAlign: _footerAlign, ...aelter } = DEFAULT_OPTIONS;
    expect(look({ options: aelter as typeof DEFAULT_OPTIONS }).footerAlign).toBe("oben");
  });
});

describe.skipIf(!hatPdftotext)("Fußzeile: ausgerichtete Werte (#2047)", () => {
  const columns = [
    "Web: | WEBMARKE\n*E-Mail:* | POSTMARKE\n\n*Längere Beschriftung:* | WIEDERVORLAGEMARKE Informationen zur Erreichbarkeit",
    "IBAN: | {iban}\nSteuer: | {steuernummer}",
    "Weitere Angaben",
    "NACHBARSPALTE",
  ];
  const options = { ...DEFAULT_OPTIONS, footerColumns: columns, footerAlignValues: true };
  const layouts = [
    ...VORLAGEN,
    { name: "Elegant rechts", layout: { id: "elegant", optionen: { fuss: "rechts" } } },
    { name: "Atelier rechts", layout: { id: "atelier", optionen: { fuss: "rechts" } } },
  ] satisfies typeof VORLAGEN;

  function wort(alle: Wort[], text: string) {
    const found = alle.findLast((word) => word.text === text);
    expect(found, `„${text}“ nicht im PDF`).toBeDefined();
    return found!;
  }

  it.each(layouts)("$name richtet Werte aus und bricht lange Werte innerhalb ihrer Spalte um", ({ layout }) => {
    const words = worte(renderInvoicePdf({ ...sampleDocument(), ...(layout ? { layout } : {}), options }))!;
    const web = wort(words, "WEBMARKE");
    const mail = wort(words, "POSTMARKE");
    const info = wort(words, "Informationen");
    expect(mail.x).toBeCloseTo(web.x, 1);
    expect(info.x).toBeCloseTo(web.x, 1);
    expect(info.y).toBeGreaterThan(mail.y + (mail.y - web.y));
    if (layout?.optionen?.fuss !== "rechts") {
      expect(wort(words, "Erreichbarkeit").end).toBeLessThan(wort(words, "Weitere").x);
    }
    expect(words.some((word) => word.text === "|")).toBe(false);
  });

  it.each(layouts)("$name richtet Werte auch auf der Mahnung aus und setzt Nutzereingaben wörtlich", ({ layout }) => {
    const footerColumns = ['Web: | WEBMARKE\n*E-Mail:* | POSTMARKE\nCode: | #panic("nur Text")', "Steuer: | {steuernummer}"];
    const words = worte(mahnung(layout, "oben", { ...options, footerColumns }))!;
    expect(wort(words, "WEBMARKE").x).toBeCloseTo(wort(words, "POSTMARKE").x, 1);
    expect(words.some((word) => word.text.startsWith("#panic"))).toBe(true);
  });

  it("richtet Werte auch dann bündig aus, wenn der erste ausgezeichnete Platzhalter leer ist", () => {
    const footerColumns = ["Web: | webshop.example\nKontakt: | *{telefon}* {email}", "Steuer: | {steuernummer}"];
    const seller = { ...sampleSeller, telefon: "" };
    const words = worte(renderInvoicePdf({ ...sampleDocument(), seller, options: { ...options, footerColumns } }))!;
    expect(wort(words, seller.email).x).toBeCloseTo(wort(words, "webshop.example").x, 1);
  });

  function longColumns() {
    const long = (marker: string) => `Hinweis: | ${"W".repeat(350)} ${marker}`;
    return [long("ENDMARKEA"), long("ENDMARKEB"), long("ENDMARKEC"), `Steuer: | {steuernummer}\n${long("ENDMARKED")}`];
  }

  it.each(["elegant", "atelier"])("%s setzt einen zu hohen Randfuß vollständig unten auf das Blatt", (id) => {
    const words = worte(
      renderInvoicePdf({ ...sampleDocument(), layout: { id, optionen: { fuss: "rechts" } }, options: { ...options, footerColumns: longColumns() } }),
    )!;
    for (const text of ["ENDMARKEA", "ENDMARKEB", "ENDMARKEC", "ENDMARKED"]) {
      const end = wort(words, text);
      expect(end.y).toBeGreaterThan(290);
      expect(end.y).toBeLessThan(820);
    }
    expect(wort(words, "ENDMARKEA").x).toBeLessThan(wort(words, "ENDMARKED").x);
  });

  it("setzt Registerangaben unter einen zu hohen Randfuß mit vier eigenen Spalten", () => {
    const words = worte(
      renderInvoicePdf({
        ...sampleDocument(),
        seller: gmbhSeller,
        layout: { id: "elegant", optionen: { fuss: "rechts" } },
        options: { ...options, footerColumns: longColumns() },
      }),
    )!;
    expect(wort(words, "Registergericht:").y).toBeGreaterThan(wort(words, "ENDMARKED").y);
    expect(wort(words, "Geschäftsführung:").y).toBeLessThan(823);
  });
});
