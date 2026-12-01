import { expect, type Page, test } from "@playwright/test";
import { hasPdftoppm, textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { SESSION } from "./daten.ts";
import { axeVerstoesse, bestaetigen } from "./einrichtung.ts";
import { HANDY, LAPTOP } from "./kopfzeile.ts";

/** Vorschaubild je Zeile in Beleg- und Rechnungsliste und das Fenster dazu (#2253) */

test.use({ storageState: SESSION, viewport: LAPTOP });
test.describe.configure({ mode: "serial" });

const DATEIEN = ["vorschau-eins.pdf", "vorschau-zwei.pdf"] as const;
const knopf = (page: Page, datei: string) => page.getByRole("button", { name: `Vorschau von ${datei}, ${datei}` });

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: SESSION });
  await page.goto("/belege");
  await page.waitForLoadState("networkidle");
  // Nacheinander, damit die Reihenfolge der Liste feststeht: zuletzt hochgeladen oben
  for (const name of DATEIEN) {
    await page.locator("input[type=file][multiple]").setInputFiles([{ name, mimeType: "application/pdf", buffer: Buffer.from(textPdf([name])) }]);
    await expect(page.getByText(`${name}: abgelegt.`)).toBeVisible();
  }
  await page.close();
});

test.afterAll(async ({ browser }) => {
  // Andere Tests zählen die Belege
  const page = await browser.newPage({ storageState: SESSION });
  for (const name of DATEIEN) {
    await page.goto("/belege");
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: new RegExp(name) }).click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    const beleg = page.url();
    await page.getByRole("button", { name: "Löschen", exact: true }).click();
    await bestaetigen(page, "Beleg löschen");
    // Nach dem Löschen steht die Liste da oder der nächste Beleg zum Prüfen
    await page.waitForURL((url) => url.href !== beleg);
  }
  await page.close();
});

test("Belege: erste Seite in der Zeile, Fenster mit nächstem Beleg, Fokus zurück", async ({ page }) => {
  await page.goto("/belege");
  await page.waitForLoadState("networkidle");
  const [alt, neu] = DATEIEN.slice() as [string, string];
  const oeffner = knopf(page, neu);
  if (hasPdftoppm) await expect.poll(() => oeffner.locator("img").evaluate((bild: HTMLImageElement) => bild.naturalWidth)).toBeGreaterThan(0);

  await oeffner.click();
  const fenster = page.getByRole("dialog", { name: neu });
  await expect(fenster.getByRole("link", { name: "PDF öffnen" })).toHaveAttribute("target", "_blank");
  await expect(fenster.getByRole("region", { name: "Belegdaten" })).toContainText(neu);
  expect(await axeVerstoesse(page)).toEqual([]);

  await fenster.getByRole("button", { name: "Nächster Beleg" }).click();
  await expect(page.getByRole("dialog", { name: alt }).getByRole("region", { name: "Belegdaten" })).toContainText(alt);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(oeffner).toBeFocused();

  // Der Rest der Zeile öffnet wie bisher den Beleg
  await page.getByRole("link", { name: new RegExp(neu) }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
});

test("Belege: „Nächster Beleg“ folgt der Suche und endet beim letzten Treffer", async ({ page }) => {
  const [alt] = DATEIEN;
  await page.goto("/belege");
  await page.waitForLoadState("networkidle");
  await page.getByRole("searchbox", { name: "Belege durchsuchen" }).fill(alt);
  await expect(page.getByRole("region", { name: "Belegliste" }).locator("a.table-row")).toHaveCount(1);
  await knopf(page, alt).click();
  await expect(page.getByRole("dialog", { name: alt }).getByRole("button", { name: "Nächster Beleg" })).toBeDisabled();
});

test("Rechnungen: Fenster mit Rechnungsdaten, am Handy bedienbar", async ({ page }) => {
  await page.setViewportSize(HANDY);
  await page.goto("/rechnungen");
  await page.waitForLoadState("networkidle");
  const liste = page.getByRole("region", { name: "Rechnungsliste" });
  await liste
    .getByRole("button", { name: /^Vorschau von / })
    .first()
    .click();
  await expect(page.getByRole("dialog").getByRole("region", { name: "Rechnungsdaten" })).toContainText("%");
  expect(await axeVerstoesse(page)).toEqual([]);
  await page.getByRole("dialog").getByRole("button", { name: "Schließen" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
