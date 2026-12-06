import { expect, type Locator, type Page, test } from "@playwright/test";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { SESSION } from "./daten.ts";
import { axeVerstoesse, belegLoeschen } from "./einrichtung.ts";
import { HANDY, LAPTOP } from "./kopfzeile.ts";

/** Vorschau eines Belegs in Haben statt in der PDF-Anzeige des Browsers (#2155). Alle Daten sind erfunden. */

test.use({ storageState: SESSION, viewport: LAPTOP });
test.describe.configure({ mode: "serial" });

const RECHNUNG = "seiten-rechnung.pdf";
const LANG = "seiten-lang.pdf";
const KAPUTT = "seiten-kaputt.pdf";
const BON = "seiten-bon.png";
/** 40 × 100 Pixel, hochkant wie ein Kassenbon */
const BON_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAACgAAABkCAIAAAB7BuUtAAAAQklEQVR42u3NAQkAAAwDoPUv/ccYAy1gAsy7ErFYLBaLxWKxWCwWi8VisVgsFovFYrFYLBaLxWKxWCwWi8VisXgsfgpF91eMVij0AAAAAElFTkSuQmCC";

const DATEIEN: { name: string; mimeType: string; buffer: Buffer }[] = [
  { name: RECHNUNG, mimeType: "application/pdf", buffer: Buffer.from(textPdf(["Rechnung 4711\nSumme 119,00 EUR", "Zahlbar bis 14.12.2026"])) },
  // Mehr Seiten, als die Vorschau zeigt (SEITEN_HOECHSTENS)
  { name: LANG, mimeType: "application/pdf", buffer: Buffer.from(textPdf(Array.from({ length: 51 }, (_, i) => `Anlage ${i + 1}`))) },
  { name: KAPUTT, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 kaputt, seitenansicht") },
  { name: BON, mimeType: "image/png", buffer: Buffer.from(BON_PNG, "base64") },
];

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: SESSION });
  await page.goto("/belege");
  await page.waitForLoadState("networkidle");
  for (const datei of DATEIEN) {
    await page.locator("input[type=file][multiple]").setInputFiles([datei]);
    await expect(page.getByText(`${datei.name}: abgelegt.`)).toBeVisible();
  }
  await page.close();
});

test.afterAll(async ({ browser }) => {
  // Andere Tests zählen die Belege
  const page = await browser.newPage({ storageState: SESSION });
  for (const { name } of DATEIEN) {
    await oeffnen(page, name);
    const beleg = page.url();
    await belegLoeschen(page);
    await page.waitForURL((url) => url.href !== beleg);
  }
  await page.close();
});

/** Öffnet den Beleg aus der Liste und gibt die Adresse seiner Datei zurück */
async function oeffnen(page: Page, name: string): Promise<string> {
  await page.goto("/belege");
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.waitForLoadState("networkidle");
  return `/api/beleg/${page.url().split("/").at(-1)}`;
}

const leiste = (von: Page | Locator) => von.getByRole("group", { name: "Ansicht", exact: true });
const seiten = (page: Page) => page.getByRole("region", { name: "Seitenansicht" });
const geladen = (bild: Locator) => expect.poll(() => bild.evaluate((b: HTMLImageElement) => b.complete && b.naturalWidth)).toBeGreaterThan(0);
const groesse = async (element: Locator) => (await element.boundingBox())!;

/** Zieht mit der Maus von der linken Kante des ersten bis zur rechten Kante des zweiten Wortes */
async function markieren(page: Page, von: Locator, bis: Locator): Promise<string> {
  // Auf schon Markiertem zöge die Maus den Text, statt neu zu markieren
  await page.evaluate(() => document.getSelection()?.removeAllRanges());
  const start = await groesse(von);
  const ende = await groesse(bis);
  await page.mouse.move(start.x + 1, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(ende.x + ende.width - 1, ende.y + ende.height / 2, { steps: 8 });
  await page.mouse.up();
  return page.evaluate(() => document.getSelection()?.toString() ?? "");
}

test("PDF-Beleg: Seiten in Haben auch ohne PDF-Anzeige des Browsers, Text markieren und kopieren", async ({ page }) => {
  // Wie Chrome mit „PDFs herunterladen“; ein Rahmen mit dem PDF bliebe dort leer
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "pdfViewerEnabled", { get: () => false, configurable: true }));
  const datei = await oeffnen(page, RECHNUNG);
  await expect(leiste(page)).toContainText("Seite 1 von 2");
  await expect(page.locator("iframe")).toHaveCount(0);
  await geladen(seiten(page).getByRole("img", { name: "Seite 1" }));
  // Die Datei selbst lädt die Seite nicht; „Öffnen“ führt im eigenen Tab zum Original
  const original = leiste(page).getByRole("link", { name: "Öffnen" });
  await expect(original).toHaveAttribute("href", datei);
  await expect(original).toHaveAttribute("target", "_blank");

  const wort = (text: string) => seiten(page).locator(".pdf-text-word").filter({ hasText: text }).first();
  await expect(wort("Rechnung")).toBeVisible();
  expect(await markieren(page, wort("Rechnung"), wort("4711"))).toBe("Rechnung 4711");
  // Strg+C kopiert, was markiert ist
  await page.evaluate(() => {
    document.addEventListener("copy", () => document.body.setAttribute("data-kopiert", document.getSelection()?.toString() ?? ""), { once: true });
  });
  await page.keyboard.press("ControlOrMeta+c");
  await expect(page.locator("body")).toHaveAttribute("data-kopiert", "Rechnung 4711");
  // Über zwei Zeilen: mit Zeilenumbruch wie auf der Seite
  expect((await markieren(page, wort("Rechnung"), wort("EUR"))).trim()).toBe("Rechnung 4711\nSumme 119,00 EUR");
  await page.evaluate(() => document.getSelection()?.removeAllRanges());
  expect(await axeVerstoesse(page)).toEqual([]);
});

test("PDF-Beleg: Zoom und Drehen ändern nur die Ansicht, die Leiste nennt die Seite", async ({ page }) => {
  const datei = await oeffnen(page, RECHNUNG);
  const blatt = seiten(page).locator(".seite").first();
  await geladen(blatt.getByRole("img"));
  const breite = (await groesse(blatt)).width;

  await leiste(page).getByRole("button", { name: "Heranzoomen" }).click();
  await expect(leiste(page).getByRole("button", { name: /^125 %/ })).toBeVisible();
  expect((await groesse(blatt)).width).toBeCloseTo(breite * 1.25, 0);
  // Die Wörter liegen weiter auf ihrem Platz im Bild: „Rechnung“ beginnt 50 von 595 Punkt vom linken Rand
  const wort = await groesse(seiten(page).locator(".pdf-text-word").filter({ hasText: "Rechnung" }).first());
  const seite = await groesse(blatt);
  expect((wort.x - seite.x) / seite.width).toBeCloseTo(50 / 595, 2);
  await leiste(page)
    .getByRole("button", { name: /auf Breite einpassen/ })
    .click();
  expect((await groesse(blatt)).width).toBeCloseTo(breite, 0);
  for (let i = 0; i < 2; i++) await leiste(page).getByRole("button", { name: "Herauszoomen" }).click();
  await expect(leiste(page).getByRole("button", { name: /^50 %/ })).toBeVisible();
  await expect(leiste(page).getByRole("button", { name: "Herauszoomen" })).toBeDisabled();
  await leiste(page)
    .getByRole("button", { name: /auf Breite einpassen/ })
    .click();

  // Hochkant wird quer, nach vier Vierteln steht die Seite wieder wie zuvor
  const hochkant = await groesse(blatt);
  expect(hochkant.height).toBeGreaterThan(hochkant.width);
  await leiste(page).getByRole("button", { name: "Drehen" }).click();
  const quer = await groesse(blatt);
  expect(quer.width / quer.height).toBeCloseTo(842 / 595, 1);
  for (let i = 0; i < 3; i++) await leiste(page).getByRole("button", { name: "Drehen" }).click();
  expect((await groesse(blatt)).height).toBeCloseTo(hochkant.height, 0);
  // Das Original bleibt, wie es hochgeladen wurde
  const original = await page.request.get(datei);
  expect(Buffer.compare(await original.body(), DATEIEN[0]!.buffer)).toBe(0);

  await seiten(page).evaluate((bereich) => bereich.scrollTo(0, bereich.scrollHeight));
  await expect(leiste(page)).toContainText("Seite 2 von 2");
});

test("PDF-Beleg mit vielen Seiten: höchstens 50 in der Vorschau, geladen wird, was in die Nähe kommt", async ({ page }) => {
  const datei = await oeffnen(page, LANG);
  await expect(leiste(page)).toContainText("Seite 1 von 51");
  await expect(seiten(page).locator(".seite")).toHaveCount(50);
  await geladen(seiten(page).getByRole("img", { name: "Seite 1", exact: true }));
  expect(await seiten(page).getByRole("img").count()).toBeLessThan(8);
  await expect(seiten(page)).toContainText("Die Vorschau zeigt die ersten 50 von 51 Seiten.");
  await expect(seiten(page).getByRole("link", { name: "Ganze Datei öffnen" })).toHaveAttribute("href", datei);

  await seiten(page).evaluate((bereich) => bereich.scrollTo(0, bereich.scrollHeight));
  await geladen(seiten(page).getByRole("img", { name: "Seite 50" }));
  await expect(leiste(page)).toContainText("Seite 50 von 51");
});

test("Beschädigtes PDF: Meldung am Beleg statt eines leeren Rahmens", async ({ page }) => {
  const datei = await oeffnen(page, KAPUTT);
  const beleg = page.getByRole("region", { name: "Beleg" });
  await expect(beleg).toContainText("Die Datei lässt sich nicht als PDF lesen. Sie ist beschädigt oder kein PDF.");
  await expect(beleg.getByRole("link", { name: "Datei öffnen" })).toHaveAttribute("href", datei);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(leiste(page)).toHaveCount(0);
  expect(await axeVerstoesse(page)).toEqual([]);
});

test("Bildbeleg: dasselbe Blatt mit Zoom und Drehen, ohne Seitenzahl", async ({ page }) => {
  const datei = await oeffnen(page, BON);
  const bild = seiten(page).getByRole("img", { name: `Beleg ${BON}` });
  await geladen(bild);
  await expect(bild).toHaveAttribute("src", datei);
  await expect(leiste(page)).not.toContainText("Seite");
  await expect(leiste(page).getByRole("link", { name: "Öffnen" })).toHaveAttribute("href", datei);

  const blatt = seiten(page).locator(".seite");
  const hochkant = await groesse(blatt);
  expect(hochkant.width / hochkant.height).toBeCloseTo(40 / 100, 1);
  await leiste(page).getByRole("button", { name: "Drehen" }).click();
  const quer = await groesse(blatt);
  expect(quer.width / quer.height).toBeCloseTo(100 / 40, 1);
  await leiste(page).getByRole("button", { name: "Heranzoomen" }).click();
  expect((await groesse(blatt)).width).toBeCloseTo(quer.width * 1.25, 0);
});

test("Handy: Der Beleg öffnet als Blatt von unten, auch ein PDF", async ({ page }) => {
  await page.setViewportSize(HANDY);
  const datei = await oeffnen(page, RECHNUNG);
  await page.locator(".action-bar").getByRole("button", { name: "Beleg" }).click();
  const blatt = page.getByRole("dialog", { name: "Beleg" });
  await expect(blatt).toBeVisible();
  await geladen(blatt.getByRole("img", { name: "Seite 1" }));
  // In der schmalen Leiste stehen nur die Zahlen, vorgelesen wird der ganze Satz
  await expect(leiste(blatt)).toContainText("Seite 1 von 2");
  await expect(leiste(blatt).getByRole("link", { name: "Öffnen" })).toHaveAttribute("href", datei);
  // Hereingefahren steht das Blatt unten am Rand und füllt die Breite
  await expect.poll(async () => Math.round((await groesse(blatt)).y + (await groesse(blatt)).height)).toBe(HANDY.height);
  expect(Math.round((await groesse(blatt)).width)).toBe(HANDY.width);
  expect(await axeVerstoesse(page)).toEqual([]);
});
