import { DEFAULT_OPTIONS, type InvoiceLineInput, orderRateAmounts, planSchedule } from "@haben/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { dunningPdfData } from "./dunning.ts";
import { BEISPIEL_PNG } from "./layout-beispiele.ts";
import { layoutTemplate, pdfData, templateInputs } from "./pdf.ts";
import { createRenderClient } from "./render-client.ts";
import { deliveryNotePdfData } from "./order.ts";
import { quotePdfData } from "./quote.ts";
import { euBuyer, sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Briefkopf (#113): Name und Anschrift des Absenders rechts oben, die Anschrift des Empfängers im Fensterfeld (ab 45 mm),
 * die Kerndaten als Liste mit linksbündigen Werten rechts daneben, Falzmarken am Blattrand, der Fuß ohne Linie. Gemessen an
 * der Lage der Wörter im PDF (pdftotext -bbox) und der Linien im SVG, wie infoblock-platz.test.ts und atelier-kopflinie.test.ts.
 */

const templates = join(PACKAGE_DIR, "templates");
const client = createRenderClient({ timeoutMs: 20_000 });
const MM = 72 / 25.4;
afterAll(() => client.close());

interface Wort {
  wort: string;
  links: number;
  rechts: number;
  oben: number;
}

/** Wörter einer Seite mit linker und rechter Kante und Oberkante in mm; null ohne pdftotext */
function woerter(pdf: Uint8Array, seite = 1): Wort[] | null {
  const dir = mkdtempSync(join(tmpdir(), "haben-briefkopf-"));
  try {
    writeFileSync(join(dir, "beleg.pdf"), pdf);
    const html = execFileSync("pdftotext", ["-bbox", "-f", String(seite), "-l", String(seite), join(dir, "beleg.pdf"), "-"], { encoding: "utf8" });
    return [...html.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g)].map((m) => ({
      wort: m[4]!,
      links: Number(m[1]) / MM,
      rechts: Number(m[3]) / MM,
      oben: Number(m[2]) / MM,
    }));
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Lage (mm von oben) und Länge (mm) aller waagerechten Linien im SVG, aus den verschachtelten translate() der Gruppen */
function linien(svg: string): { y: number; laenge: number }[] {
  const stapel: number[] = [];
  const ergebnis: { y: number; laenge: number }[] = [];
  for (const [tag] of svg.matchAll(/<\/g>|<g\b[^>]*>|<path\b[^>]*>/g)) {
    if (tag === "</g>") stapel.pop();
    else if (tag.startsWith("<g")) {
      if (!tag.endsWith("/>")) stapel.push(Number(/translate\([-\d.]+,\s*([-\d.]+)/.exec(tag)?.[1] ?? 0));
    } else {
      const laenge = /d="M 0 0 L ([\d.]+) 0 "/.exec(tag)?.[1];
      if (laenge) ergebnis.push({ y: stapel.reduce((summe, wert) => summe + wert, 0) / MM, laenge: Number(laenge) / MM });
    }
  }
  return ergebnis;
}

const mahnung = dunningPdfData({
  level: 1,
  date: "2026-10-15",
  dueDate: "2026-10-25",
  seller: sampleSeller,
  buyer: sampleBuyer,
  invoice: { number: "2026-001", issueDate: "2026-09-01", dueDate: "2026-09-15" },
  amounts: { open: 119_000, fee: 0, flatFee: 0, interest: 0, interestRate: 0, interestDays: 0, total: 119_000 },
  intro: "Bitte zahlen.",
  closing: "",
});

type Art = "beleg" | "mahnung";
type Meta = { label: string; value: string }[];

async function auftrag(art: Art, roh: object, mitLogo: boolean) {
  const letterhead = {
    ...(mitLogo ? { logo: { data: BEISPIEL_PNG, format: "png" as const } } : {}),
    options: { ...DEFAULT_OPTIONS },
    layout: { id: "briefkopf", optionen: {} },
  };
  const data = templateInputs(roh, letterhead);
  const job = {
    workspace: templates,
    main: join(templates, layoutTemplate(art, letterhead)),
    data,
    files: mitLogo ? [{ name: "logo.png", base64: Buffer.from(BEISPIEL_PNG).toString("base64") }] : [],
  };
  const felder = data as { meta: Meta; signature: { text: string }; plan: { title: string }; taxNote: string };
  return { job, meta: felder.meta, data: felder };
}

async function setzen(art: Art, mitLogo: boolean) {
  const { job, meta } = await auftrag(art, art === "beleg" ? pdfData(sampleDocument()) : mahnung, mitLogo);
  const liste = woerter(await client.renderPdf(job, "2026-10-02"));
  return { liste: liste!, meta, linien: linien((await client.render(job)).svg) };
}

/** Die ersten `anzahl` Seiten eines Belegs als Wörter, dazu die Feldwerte */
async function seiten(roh: object, anzahl = 1) {
  const { job, data } = await auftrag("beleg", roh, false);
  const pdf = await client.renderPdf(job, "2026-10-02");
  return { seiten: Array.from({ length: anzahl }, (_, i) => woerter(pdf, i + 1)!), data };
}

/** Wörter unterhalb des Anschriftfelds, die mit dem ersten Wort des Texts übereinstimmen */
const unten = (liste: Wort[], text: string) => liste.filter((w) => w.wort === text.split(" ")[0] && w.oben > 105);

describe.skipIf(!hatPoppler())("Briefkopf", () => {
  for (const art of ["beleg", "mahnung"] as const)
    for (const mitLogo of [true, false]) {
      const name = `${art}${mitLogo ? " mit Logo" : " ohne Logo"}`;

      it(`${name}: Name und Anschrift des Absenders rechts oben, über dem Anschriftfeld`, async () => {
        const { liste } = await setzen(art, mitLogo);
        for (const wort of ["Erika", "Lindenstraße"]) {
          const oben = liste.filter((w) => w.wort === wort && w.oben < 45);
          expect(oben.length, `${wort} über 45 mm`).toBeGreaterThan(0);
          expect(oben[0]!.links, `${wort} rechts`).toBeGreaterThanOrEqual(120);
        }
      });

      it(`${name}: Anschrift des Empfängers im Fensterfeld links, ab 45 mm, auf der Fluchtlinie bei 25 mm`, async () => {
        const { liste } = await setzen(art, mitLogo);
        const strasse = liste.find((w) => w.wort === sampleBuyer.strasse.split(" ")[0] && w.links < 60)!;
        expect(strasse.oben).toBeGreaterThanOrEqual(45);
        expect(strasse.oben).toBeLessThan(105);
        expect(strasse.links).toBeCloseTo(25, 0);
      });

      it(`${name}: Kerndaten als Liste rechts neben der Anschrift, Werte linksbündig`, async () => {
        const { liste, meta } = await setzen(art, mitLogo);
        const imInfoblock = (text: string) => liste.find((w) => w.wort === text.split(" ")[0] && w.links >= 120 && w.oben >= 45 && w.oben < 105);
        const zeilen = meta.slice(0, 2).map((m) => ({ label: imInfoblock(m.label), wert: imInfoblock(m.value) }));
        for (const { label, wert } of zeilen) {
          expect(label && wert, "Beschriftung und Wert im Infoblock").toBeTruthy();
          expect(wert!.links, "Wert rechts der Beschriftung").toBeGreaterThan(label!.links + 10);
          expect(wert!.oben, "Wert auf der Zeile der Beschriftung").toBeCloseTo(label!.oben, 0);
        }
        expect(zeilen[0]!.wert!.links, "Werte untereinander bündig").toBeCloseTo(zeilen[1]!.wert!.links, 0);
        expect(zeilen[0]!.label!.links).toBeCloseTo(zeilen[1]!.label!.links, 0);
      });

      it(`${name}: Falzmarken bei 105, 148,5 und 210 mm, der Fuß ohne Linie`, async () => {
        const { linien: alle } = await setzen(art, mitLogo);
        for (const [y, laenge] of [
          [105, 4],
          [148.5, 6],
          [210, 4],
        ] as const) {
          expect(
            alle.some((l) => Math.abs(l.y - y) < 0.3 && Math.abs(l.laenge - laenge) < 0.3),
            `Falzmarke bei ${y} mm`,
          ).toBe(true);
        }
        expect(
          alle.filter((l) => l.y > 240 && l.laenge > 100),
          "keine Linie über dem Fuß",
        ).toEqual([]);
      });
    }
  // Die Zeilen der Kerndaten stehen auch bei den anderen Belegarten ab 125 mm, der Abschluss mit den Zahlungshinweisen in der
  // rechten Hälfte (pad left 125 mm), mit Zahlungsplan oder Unterschrift ganz über die volle Breite (pad left 0)
  const kerndatenAb125 = (liste: Wort[], meta: Meta) => {
    const label = liste.find((w) => w.wort === meta[0]!.label.split(" ")[0] && w.oben >= 45 && w.oben < 105);
    expect(label, "Beschriftung im Infoblock").toBeDefined();
    expect(label!.links).toBeGreaterThanOrEqual(125);
  };

  it("Lieferschein ohne Preise: Unterschrift über die volle Breite, Kerndaten ab 125 mm", async () => {
    const lieferschein = deliveryNotePdfData({
      reference: { kind: "rechnung", number: "2026-034", issueDate: "2026-10-02" },
      deliveryDate: "2026-10-01",
      date: "2026-10-01",
      seller: sampleSeller,
      buyer: sampleBuyer,
      lines: sampleDocument().lines,
    });
    const {
      seiten: [liste],
      data,
    } = await seiten(lieferschein);
    kerndatenAb125(liste!, data.meta);
    expect(
      liste!.some((w) => w.wort.includes("€")),
      "keine Preise",
    ).toBe(false);
    const unterschrift = unten(liste!, data.signature.text);
    expect(unterschrift.length, "Text der Unterschrift").toBeGreaterThan(0);
    expect(unterschrift[0]!.links, "Unterschrift ab dem linken Satzrand").toBeCloseTo(25, 0);
  });

  it("Angebot mit Zahlungsplan: der Plan über die volle Breite, Kerndaten ab 125 mm", async () => {
    const roh = sampleDocument();
    const angebot = quotePdfData({
      ...roh,
      validUntil: "2026-11-30",
      paymentPlan: planSchedule([{ label: "Anzahlung", share: { kind: "rest" }, due: "Bei Auftrag" }], orderRateAmounts(roh.totals, "netto"), "netto"),
    } as never);
    const {
      seiten: [liste],
      data,
    } = await seiten(angebot);
    kerndatenAb125(liste!, data.meta);
    const plan = unten(liste!, data.plan.title);
    expect(plan.length, "Titel des Zahlungsplans").toBeGreaterThan(0);
    expect(plan[0]!.links, "Plan ab dem linken Satzrand").toBeCloseTo(25, 0);
  });

  it("Rechnung mit 40 Positionen und Reverse Charge: mehrere Seiten, der Hinweis in der rechten Hälfte", async () => {
    const lines: InvoiceLineInput[] = Array.from({ length: 40 }, (_, i) => ({
      description: `Leistung Nummer ${i + 1}`,
      quantity: 1000,
      unit: "Std.",
      unitPrice: 9500,
      taxRate: 0,
    }));
    const {
      seiten: [erste, zweite],
      data,
    } = await seiten(pdfData(sampleDocument({ lines, buyer: euBuyer, taxTreatment: "reverse_charge" })), 2);
    kerndatenAb125(erste!, data.meta);
    expect(zweite!.length, "zweite Seite").toBeGreaterThan(0);
    expect(
      zweite!.some((w) => w.wort === "40"),
      "letzte Position auf der zweiten Seite",
    ).toBe(true);
    const hinweis = unten(zweite!, data.taxNote).concat(unten(erste!, data.taxNote));
    expect(hinweis.length, "Hinweis zur Steuerschuld").toBeGreaterThan(0);
    expect(hinweis[0]!.links, "Hinweis in der rechten Hälfte").toBeGreaterThanOrEqual(125);
  });

  it("englischer Beleg: englische Beschriftungen, Kerndaten ab 125 mm, die Anschrift im Fensterfeld", async () => {
    const {
      seiten: [liste],
      data,
    } = await seiten(pdfData({ ...sampleDocument(), language: "en" }));
    kerndatenAb125(liste!, data.meta);
    expect(data.meta[0]!.label).not.toBe("Rechnungsnummer");
    const strasse = liste!.find((w) => w.wort === sampleBuyer.strasse.split(" ")[0] && w.links < 60)!;
    expect(strasse.oben).toBeGreaterThanOrEqual(45);
    expect(strasse.links).toBeCloseTo(25, 0);
  });

  it("Firmenname mit „ · “: der Name steht im Absenderblock genau einmal, bei Beleg und Mahnung", async () => {
    const seller = { ...sampleSeller, name: "Atelier · Studio Mustermann" };
    const mahnungRoh = dunningPdfData({
      level: 1,
      date: "2026-10-15",
      dueDate: "2026-10-25",
      seller,
      buyer: sampleBuyer,
      invoice: { number: "2026-001", issueDate: "2026-09-01", dueDate: "2026-09-15" },
      amounts: { open: 119_000, fee: 0, flatFee: 0, interest: 0, interestRate: 0, interestDays: 0, total: 119_000 },
      intro: "Bitte zahlen.",
      closing: "",
    });
    for (const [art, roh] of [
      ["beleg", pdfData({ ...sampleDocument(), seller })],
      ["mahnung", mahnungRoh],
    ] as const) {
      const { job } = await auftrag(art, roh, false);
      const liste = woerter(await client.renderPdf(job, "2026-10-02"))!;
      const absender = liste.filter((w) => w.wort === "Studio" && w.oben < 45 && w.links >= 120);
      expect(absender.length, `${art}: Name im Absenderblock`).toBe(1);
      for (const wort of [...sampleSeller.strasse.split(" "), sampleSeller.plz, sampleSeller.ort])
        expect(
          liste.some((w) => w.wort === wort && w.oben < 45 && w.links >= 120),
          `${art}: ${wort} im Absenderblock`,
        ).toBe(true);
    }
  });

  // Ein Wert ohne Umbruchstelle (Bestellnummer aus Ziffern) darf nicht über den Satzspiegel (190 mm) hinauslaufen, auch nicht
  // in der eigenen Zeile unter der Beschriftung; ohne Umbruch endete er bei 211 mm. Gemessen reicht die Tinte bis 190,5 mm,
  // darum 1 mm Spiel
  for (const art of ["beleg", "mahnung"] as const)
    it(`${art}: überlange Referenz bleibt im Satzspiegel`, async () => {
      const kerndaten = { label: "Ihre Bestellung", value: `${"1234567890".repeat(4)}12345` };
      const roh = art === "beleg" ? pdfData(sampleDocument()) : mahnung;
      const { job } = await auftrag(art, { ...roh, meta: [...(roh as { meta: Meta }).meta, kerndaten] }, false);
      const liste = woerter(await client.renderPdf(job, "2026-10-02"))!;
      const infoblock = liste.filter((w) => w.links >= 120 && w.oben >= 45 && w.oben < 105);
      expect(
        infoblock.some((w) => w.wort === "Bestellung"),
        "Beschriftung im Infoblock",
      ).toBe(true);
      for (const w of infoblock) expect(w.rechts, `${w.wort} endet im Satzspiegel`).toBeLessThanOrEqual(191);
    });
});

function hatPoppler(): boolean {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
