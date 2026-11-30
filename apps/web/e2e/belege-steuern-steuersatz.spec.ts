import { expect, type Locator, type Page, test } from "@playwright/test";
import postgres from "postgres";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { day } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import { axeVerstoesse, durchlaufSeite, gehe } from "./einrichtung.ts";
import { waehleKategorie } from "./kategorie.ts";
import { HANDY } from "./kopfzeile.ts";

/**
 * Abschnitt von belege-steuern mit eigenem Server und eigener Datenbank: der Steuersatz am Eingangsbeleg (#696), eine
 * Combobox mit den Vorgaben 19, 7 und 0 % und freiem Text für einen eigenen Satz wie 7,8 % eines Land- oder Forstwirts
 * (§ 24 UStG). Tippen, Pfeile, Enter und Tab, Verlassen mit nicht Eindeutigem, Bestätigung § 24, Buchung auf „Abziehbare
 * Vorsteuer“; axe mit offener Liste hell und dunkel, am Desktop und am Handy. Beginnt mit dem Abzug nach Einrichtung
 * und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-steuersatz" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("belege-steuern", DURCHLAUF)));
});

test.afterAll(async () => {
  expect(pageErrors).toEqual([]);
  await page.context().close();
});

/** Das Feld „Satz“ der n-ten Betragszeile (ab 0) */
const satz = (n = 0) => page.locator(".amount-row").nth(n).getByRole("combobox", { name: "Satz" });

/** Text einer Zeile: Satz und Zeile darunter, getrennt durch ein Leerzeichen („7 % Ermäßigt“) */
const zeilenText = (zeile: Element) =>
  [...zeile.children]
    .map((teil) => teil.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

/** Die Namen der Zeilen in der offenen Liste des Felds, über aria-controls */
async function zeilen(feld: Locator): Promise<string[]> {
  await expect(feld).toHaveAttribute("aria-expanded", "true");
  const liste = page.locator(`[id="${await feld.getAttribute("aria-controls")}"]`);
  // Im Browser ausgewertet: zeilenText selbst käme nicht mit
  const texte = await liste
    .getByRole("option")
    .evaluateAll((optionen) => optionen.map((zeile) => [...zeile.children].map((teil) => teil.textContent ?? "").join(" ")));
  return texte.map((text) => text.replace(/\s+/g, " ").trim());
}

/** Die Zeile, auf die aria-activedescendant zeigt */
async function aktiveZeile(feld: Locator): Promise<string> {
  const id = await feld.getAttribute("aria-activedescendant");
  expect(id).toBeTruthy();
  return page.locator(`[id="${id}"]`).evaluate(zeilenText);
}

async function neuerBeleg(browser: import("@playwright/test").Browser, name: string) {
  await gehe(page, "/belege");
  // Je Beleg ein eigenes Bild, sonst legt Haben die gleiche Datei nicht noch einmal ab
  const bild = await receiptJpeg(browser, `Hofladen Kramer ${name}`);
  await page.locator("input[type=file][multiple]").setInputFiles([{ name, mimeType: "image/jpeg", buffer: bild }]);
  await expect(page.getByText(`${name}: abgelegt.`)).toBeVisible();
  // Über die Adresse des Links statt per Klick: Der erste Aufruf der Seite kompiliert im Entwicklungsserver lange
  const href = await page
    .getByRole("link", { name: new RegExp(name.replace(".", "\\.")) })
    .first()
    .getAttribute("href");
  await gehe(page, href!);
  await expect(page).toHaveURL(/belege\/[0-9a-f-]{36}$/);
}

test("Steuersatz: Tippen, Pfeile, Esc, Enter und Tab; Verlassen nur mit Eindeutigem", async ({ browser }) => {
  await neuerBeleg(browser, "hofladen-1.jpg");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hofladen Kramer");
  await page.getByLabel("Rechnungsnummer").fill("2026/118");
  await page.getByLabel("Belegdatum").fill(day(-5));
  await waehleKategorie(page.getByLabel("Kategorie"), "wareneinkauf");
  await page.getByLabel("Netto", { exact: true }).fill("250,00");

  // Offen ohne Eingabe: alle Vorgaben, aktiv der gewählte Satz; der Pfeil steht im Feld
  const feld = satz();
  await expect(feld).toHaveValue("19 %");
  await feld.click();
  expect(await zeilen(feld)).toEqual(["19 % Regelsatz", "7 % Ermäßigt", "0 % Ohne Umsatzsteuer"]);
  expect(await aktiveZeile(feld)).toBe("19 % Regelsatz");

  // „1“: zuerst die passende Vorgabe, der eigene Satz zuletzt; Pfeile bewegen, Esc stellt den Wert wieder her
  await feld.fill("1");
  expect(await zeilen(feld)).toEqual(["19 % Regelsatz", "1 % als eigenen Satz verwenden"]);
  expect(await aktiveZeile(feld)).toBe("19 % Regelsatz");
  await feld.press("ArrowDown");
  expect(await aktiveZeile(feld)).toBe("1 % als eigenen Satz verwenden");
  await feld.press("ArrowUp");
  expect(await aktiveZeile(feld)).toBe("19 % Regelsatz");
  await feld.press("Escape");
  await expect(feld).toHaveValue("19 %");
  await expect(feld).toHaveAttribute("aria-expanded", "false");

  // Verlassen ohne Wahl mit nicht Eindeutigem („1“: 19 % oder 1 %): zurück auf den vorigen Satz, ohne Fehlertext
  await feld.fill("1");
  await page.getByLabel("Rechnungsnummer").click();
  await expect(feld).toHaveValue("19\u00a0%");
  await expect(feld).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".amount-row").first().locator(".field-error")).toHaveCount(0);

  // Enter bei geschlossener Liste schickt nicht mit dem Getippten ab, sondern stellt ebenso zurück
  await feld.fill("1");
  await feld.press("Alt+ArrowUp");
  await expect(feld).toHaveAttribute("aria-expanded", "false");
  await feld.press("Enter");
  await expect(feld).toHaveValue("19\u00a0%");
  await expect(feld).toBeFocused();

  // Über 25 % bleibt stehen, rot, ohne Merkmal; Speichern hält am Feld
  await feld.fill("26");
  await page.getByLabel("Rechnungsnummer").click();
  await expect(feld).toHaveValue("26\u00a0%");
  await expect(feld).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".amount-row").first().locator(".field-error")).toHaveText("Höchstens 25 %.");
  await expect(page.locator(".amount-row").first().locator(".tag")).toHaveCount(0);
  await page.locator(".doc-actions").getByRole("button", { name: "Speichern" }).click();
  await expect(feld).toBeFocused();

  // Eindeutig ohne Wahl: „16“ beginnt keine Vorgabe und gilt beim Verlassen als eigener Satz; danach wieder 19 %
  await feld.fill("16");
  await page.getByLabel("Rechnungsnummer").click();
  await expect(feld).toHaveValue("16\u00a0%");
  await feld.fill("19");
  await page.getByLabel("Rechnungsnummer").click();
  await expect(feld).toHaveValue("19\u00a0%");

  // Eigener Satz, Enter übernimmt die aktive Zeile; die Vorsteuer folgt dem Satz, das Merkmal bleibt sichtbar
  await feld.fill("7,8");
  expect(await zeilen(feld)).toEqual(["7,8 % als eigenen Satz verwenden"]);
  await feld.press("Enter");
  await expect(feld).toHaveValue("7,8 %");
  await expect(page.locator(".amount-row").first().locator(".tag")).toHaveText("Eigener Satz, § 24 UStG");
  await expect(page.getByLabel("Vorsteuer", { exact: true })).toHaveValue("19,50");

  // Tab übernimmt die aktive Zeile und geht weiter: „0“ in einer zweiten Zeile ist 0 %, der Fokus im Netto daneben
  await page.getByRole("button", { name: "+ Steuersatz" }).click();
  const zweite = satz(1);
  // Die erste freie Vorgabe: Die erste Zeile trägt jetzt 7,8 %, also 19 %
  await expect(zweite).toHaveValue("19\u00a0%");
  await zweite.fill("0");
  await zweite.press("Tab");
  await expect(zweite).toHaveValue("0 %");
  await expect(page.locator(".amount-row").nth(1).getByLabel("Netto", { exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Zeile 2 entfernen" }).click();
});

test("Steuersatz: Bestätigung § 24, sonst bucht Haben nicht; gebucht auf „Abziehbare Vorsteuer“ (Kz 66)", async () => {
  const bestaetigung = page.getByRole("checkbox", { name: "7,8 % ist der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG)" });
  await expect(bestaetigung).not.toBeChecked();
  await expect(bestaetigung).toHaveAccessibleDescription(/Ausländische Umsatzsteuer, etwa 20 % aus Österreich, ist keine Vorsteuer/);

  // Erst die Rückfrage, dann lehnt der Server ab und nennt den Grund
  const buchen = async () => {
    await page.getByRole("button", { name: "Bestätigen und buchen" }).click();
    await page.getByRole("dialog", { name: "Beleg buchen?" }).getByRole("button", { name: "Buchen", exact: true }).click();
  };
  await buchen();
  await expect(page.locator(".doc-editor")).toContainText("Bestätige den Durchschnittssatz nach § 24 UStG");

  await bestaetigung.check();
  // Auf dem Beleg bleiben, um den Stand zu sehen
  await page.getByRole("checkbox", { name: "Nach dem Buchen zum nächsten offenen Beleg" }).uncheck();
  await buchen();
  await expect(page.locator(".page-head")).toContainText("Gebucht");

  const sql = postgres(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    const zeilen = await sql`select l.account, l.debit, l.tax_code from journal_lines l join journal_entries e on e.id = l.entry_id
      join documents d on d.id = e.source_id where e.source_type = 'document' and d.invoice_number = '2026/118' and l.tax_code = 'VStAndere'
      order by l.account`;
    // Aufwand zu 7,8 % und die Vorsteuer auf SKR03 1570 bzw. SKR04 1400
    expect(zeilen.map((z) => [z.debit, z.tax_code])).toEqual(expect.arrayContaining([[1_950, "VStAndere"]]));
    expect(zeilen.some((z) => ["1570", "1400"].includes(z.account as string))).toBe(true);
  } finally {
    await sql.end();
  }
});

test("Steuersatz nach dem Tag der Leistung: 16 % im 2. Halbjahr 2020, danach markiert; Vorsteuer wartet auf § 24", async ({ browser }) => {
  await neuerBeleg(browser, "hofladen-2020.jpg");
  await page.getByLabel("Belegdatum").fill("2020-11-10");
  await page.getByLabel("Netto", { exact: true }).fill("100,00");
  const feld = satz();
  await feld.click();
  // Der bisher gewählte Satz 19 % galt am 10.11.2020 nicht: Er steht als eigener Satz zuletzt
  expect(await zeilen(feld)).toEqual([
    "16 % Regelsatz 01.07.–31.12.2020",
    "5 % Ermäßigt 01.07.–31.12.2020",
    "0 % Ohne Umsatzsteuer",
    "19 % Eigener Satz, § 24 UStG",
  ]);
  await feld.fill("16");
  await feld.press("Enter");
  await expect(feld).toHaveValue("16\u00a0%");
  // Im Zeitraum eine Vorgabe: kein Merkmal, keine Bestätigung
  await expect(page.locator(".amount-row").first().locator(".tag")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /Durchschnittssatz/ })).toHaveCount(0);

  // Ein anderes Datum ändert den Satz nicht still: er bleibt, ist als eigener Satz markiert, und die Vorsteuer wartet
  await page.getByLabel("Belegdatum").fill("2026-09-15");
  await expect(feld).toHaveValue("16\u00a0%");
  await expect(page.locator(".amount-row").first().locator(".field-hint")).toContainText("Eigener Satz, §\u00a024 UStG Gilt nicht am Tag der Leistung.");
  await expect(page.getByRole("checkbox", { name: /Durchschnittssatz/ })).not.toBeChecked();
  await expect(page.getByRole("status", { name: "Vorsteuervorschau" })).toContainText("Abziehbare Vorsteuer 0,00");
  await expect(page.getByText("Noch nicht abziehbar: 16,00\u00a0€ zu 16\u00a0%, erst mit Bestätigung nach § 24 UStG.")).toBeVisible();
  await page.locator(".doc-actions").getByRole("button", { name: "Löschen" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /löschen/i })
    .click();
  await page.waitForURL(/\/belege$/);
});

test("Steuersatz: 19, 7 und 0 % belegt, dann eine vierte Zeile für den eigenen Satz, danach keine weitere", async ({ browser }) => {
  await neuerBeleg(browser, "hofladen-vier-saetze.jpg");
  await page.getByLabel("Belegdatum").fill("2026-11-20");
  const neueZeile = page.getByRole("button", { name: "+ Steuersatz" });
  await neueZeile.click();
  await neueZeile.click();
  await expect(satz(1)).toHaveValue("7\u00a0%");
  await expect(satz(2)).toHaveValue("0\u00a0%");
  await expect(neueZeile).toHaveCount(0);
  // #696: jede Vorgabe einmal und dazu höchstens ein eigener Satz. Die Zeile beginnt beim Regelsatz, der Fokus steht im Satz
  await page.getByRole("button", { name: "+ Eigener Satz" }).click();
  await expect(satz(3)).toBeFocused();
  await page.keyboard.type("7,8");
  await page.keyboard.press("Enter");
  await expect(satz(3)).toHaveValue("7,8\u00a0%");
  await expect(page.locator(".amount-row").nth(3).locator(".tag")).toHaveText("Eigener Satz, §\u00a024 UStG");
  await expect(page.getByRole("button", { name: /^\+ (Steuersatz|Eigener Satz)$/ })).toHaveCount(0);
  await page.locator(".doc-actions").getByRole("button", { name: "Löschen" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /löschen/i })
    .click();
  await page.waitForURL(/\/belege$/);
});

for (const modus of ["hell", "dunkel"] as const) {
  for (const [geraet, viewport] of [
    ["Desktop", { width: 1280, height: 900 }],
    ["Handy", HANDY],
  ] as const) {
    test(`Steuersatz mit offener Liste ohne axe-Verstöße, ${modus}, ${geraet}`, async ({ browser }) => {
      await page.setViewportSize(viewport);
      await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
      await neuerBeleg(browser, `hofladen-${modus}-${geraet}.jpg`);
      const feld = satz();
      await feld.fill("7,8");
      expect(await zeilen(feld)).toEqual(["7,8 % als eigenen Satz verwenden"]);
      // Die Liste bleibt im Bild: rechts nicht über den Rand, sonst rechtsbündig am Feld
      const liste = page.locator(`[id="${await feld.getAttribute("aria-controls")}"]`).locator("xpath=..");
      const box = (await liste.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect.soft(await axeVerstoesse(page)).toEqual([]);
      await feld.press("Escape");
      await page.locator(".doc-actions").getByRole("button", { name: "Löschen" }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /löschen/i })
        .click();
      await page.waitForURL(/\/belege$/);
    });
  }
}
