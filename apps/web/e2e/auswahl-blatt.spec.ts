import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { kundeWaehlen } from "./einrichtung.ts";
import { HANDY } from "./kopfzeile.ts";

/**
 * Die aufgeklappte Liste von Auswahl und Combobox (Optionsliste, OptionsBlatt; DESIGN.md: Felder, Blätter am Handy): am
 * Handy ein Blatt von unten, am Desktop ein Popover, das nach links ausweicht. Läuft in „mit-daten-3“ (Chromium) und in
 * „handy-webkit“ (WebKit wie Safari am iPhone, nur die Tests am Handy). Nur lesend: Kein Test speichert die Rechnung.
 */

test.use({ storageState: SESSION });

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Höhe der nachgestellten Bildschirmtastatur */
const TASTATUR = 300;

async function laden(page: Page, modus: "hell" | "dunkel"): Promise<void> {
  await page.addInitScript((m) => localStorage.setItem("haben-modus", m), modus);
  await page.goto("/rechnungen/neu", { waitUntil: "networkidle" });
  await expect(page.locator("html")).toHaveAttribute("data-mode", modus === "hell" ? "light" : "dark");
}

async function ohneVerstoesse(page: Page, bereich: Locator): Promise<void> {
  const id = await bereich.getAttribute("id");
  const { violations } = await new AxeBuilder({ page }).include(`[id="${id}"]`).withTags(WCAG).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

/** Das offene Blatt eines Felds, über dessen aria-controls */
async function blattVon(feld: Locator): Promise<Locator> {
  await expect(feld).toHaveAttribute("aria-expanded", "true");
  await expect(feld).toHaveAttribute("aria-haspopup", "dialog");
  return feld.page().locator(`dialog[id="${await feld.getAttribute("aria-controls")}"]`);
}

/** Wie eine Bildschirmtastatur: Das Layout behält seine Höhe, nur `visualViewport` wird kleiner (Safari, Chrome unter Android) */
async function tastaturAuf(page: Page): Promise<void> {
  await page.evaluate((hoehe) => {
    const sicht = window.visualViewport!;
    const sichtbar = window.innerHeight - hoehe;
    Object.defineProperty(sicht, "height", { configurable: true, get: () => sichtbar });
    sicht.dispatchEvent(new Event("resize"));
  }, TASTATUR);
}

const rahmen = async (element: Locator) => (await element.boundingBox())!;

test.describe("Handy: Liste als Blatt von unten", () => {
  test.use({ viewport: HANDY, hasTouch: true, isMobile: true });

  for (const modus of ["hell", "dunkel"] as const) {
    test(`Auswahl: Blatt mit Titel und Haken, schließt per Wahl, Tipp daneben, Esc und Wischen (${modus})`, async ({ page, browserName }) => {
      await laden(page, modus);
      const feld = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
      await feld.scrollIntoViewIfNeeded();
      const vorher = await feld.textContent();
      const gerollt = await page.evaluate(() => window.scrollY);

      await feld.tap();
      const blatt = await blattVon(feld);
      await expect(blatt).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Umsatzsteuer" })).toBeVisible();
      // Unten bündig über die ganze Breite
      const box = await rahmen(blatt);
      expect(Math.round(box.x)).toBe(0);
      expect(Math.round(box.width)).toBe(HANDY.width);
      expect(Math.round(box.y + box.height)).toBe(HANDY.height);
      // Die Liste hat den Fokus, der gewählte Eintrag den Haken
      const liste = blatt.getByRole("listbox");
      await expect(liste).toBeFocused();
      // Den Wert zeigen Haken und Fettdruck (gewaehlt); aria-selected trägt nach APG der aktive Eintrag
      await expect(blatt.locator(".combobox-option.gewaehlt")).toContainText(vorher ?? "");
      await expect(blatt.locator(".gewaehlt .optionsliste-haken")).toBeVisible();
      await ohneVerstoesse(page, blatt);

      // Die Seite dahinter rollt nicht mit; das Mausrad gibt es im mobilen WebKit von Playwright nicht
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).toBe("hidden");
      if (browserName === "chromium") {
        await page.mouse.move(HANDY.width / 2, 12);
        await page.mouse.wheel(0, 600);
        expect(await page.evaluate(() => window.scrollY)).toBe(gerollt);
      }

      // Tipp daneben: zu, Wert bleibt, Fokus im Feld
      await page.touchscreen.tap(HANDY.width / 2, 8);
      await expect(blatt).toBeHidden();
      await expect(feld).toHaveText(vorher ?? "");
      await expect(feld).toBeFocused();

      // Esc
      await feld.tap();
      await expect(await blattVon(feld)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(feld).toHaveAttribute("aria-expanded", "false");
      await expect(feld).toBeFocused();
      // Ohne Wahl springt die Seite beim Schließen nicht; nach einer Wahl kann das Formular wachsen
      expect(await page.evaluate(() => window.scrollY)).toBe(gerollt);

      // Am Griff nach unten wischen
      await feld.tap();
      const griff = (await blattVon(feld)).locator(".sheet-grip");
      const g = await rahmen(griff);
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await page.mouse.down();
      await page.mouse.move(g.x + g.width / 2, g.y + 200, { steps: 5 });
      await page.mouse.up();
      await expect(feld).toHaveAttribute("aria-expanded", "false");
      await expect(feld).toBeFocused();

      // Für Screenreader ein Knopf „Schließen“ am Ende, sichtbar nur mit Fokus
      await feld.tap();
      const schliessen = (await blattVon(feld)).getByRole("button", { name: "Schließen" });
      await schliessen.evaluate((knopf: HTMLElement) => knopf.click());
      await expect(feld).toHaveAttribute("aria-expanded", "false");

      // Wahl: übernimmt, schließt, Fokus zurück ins Feld
      await feld.tap();
      const eintrag = (await blattVon(feld)).getByRole("option", { name: "EU, Reverse Charge: Dienstleistung oder Nutzungsrecht" });
      await eintrag.tap();
      await expect(feld).toHaveText("EU, Reverse Charge: Dienstleistung oder Nutzungsrecht");
      await expect(feld).toHaveAttribute("aria-expanded", "false");
      await expect(feld).toBeFocused();
    });

    test(`Combobox: Suchfeld oben im Blatt, Blatt endet über der Tastatur (${modus})`, async ({ page }) => {
      await laden(page, modus);
      const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
      await feld.tap();
      const blatt = await blattVon(feld);
      await expect(page.getByRole("dialog", { name: "Kunde" })).toBeVisible();
      // Das Feld öffnet keine zweite Tastatur, getippt wird im Blatt; nicht readOnly, sonst hieße es „schreibgeschützt“
      await expect(feld).toHaveAttribute("inputmode", "none");
      await expect(feld).not.toHaveAttribute("readonly");
      const suche = blatt.getByRole("combobox", { name: "Kunde suchen" });
      await expect(suche).toBeFocused();
      await ohneVerstoesse(page, blatt);

      await tastaturAuf(page);
      await expect
        .poll(async () => {
          const box = await rahmen(blatt);
          return Math.round(box.y + box.height);
        })
        .toBe(HANDY.height - TASTATUR);
      // Suchfeld oben und die letzte Zeile (anlegen) bleiben über der Tastatur sichtbar
      const oben = await rahmen(suche);
      expect(oben.y).toBeGreaterThanOrEqual(0);
      await page.keyboard.type("Rhein");
      const treffer = blatt.getByRole("option", { name: /Rheinpixel GmbH/ });
      await expect(treffer).toBeVisible();
      const anlegen = blatt.getByRole("option", { name: "„Rhein“ als neuen Kunden anlegen" });
      const unten = await rahmen(anlegen);
      expect(unten.y + unten.height).toBeLessThanOrEqual(HANDY.height - TASTATUR);

      await treffer.tap();
      await expect(blatt).toBeHidden();
      await expect(feld).toHaveValue(/^Rheinpixel GmbH/);
      await expect(feld).toBeFocused();
    });
  }

  test("Auswahl: per Tastatur im Blatt wählen", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
    await feld.focus();
    await page.keyboard.press("Alt+ArrowDown");
    const liste = (await blattVon(feld)).getByRole("listbox");
    await expect(liste).toBeFocused();
    await page.keyboard.press("ArrowDown");
    const aktiv = await liste.getAttribute("aria-activedescendant");
    const name = await page.locator(`[id="${aktiv}"]`).textContent();
    await page.keyboard.press("Enter");
    await expect(feld).toHaveAttribute("aria-expanded", "false");
    await expect(feld).toBeFocused();
    expect(name && (await feld.textContent())?.startsWith(name.slice(0, 10))).toBeTruthy();
  });

  test("Auswahl: Tab im Blatt übernimmt, schließt und geht vom Feld aus weiter", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
    await feld.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect((await blattVon(feld)).getByRole("listbox")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Tab");
    await expect(feld).toHaveAttribute("aria-expanded", "false");
    await expect(feld).toHaveText("Inland, Bauleistung: Kunde schuldet die Steuer");
    // Der Fokus steht hinter dem Feld, nicht mehr darin und nicht im Blatt
    await expect(feld).not.toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.closest("dialog"))).toBeNull();
  });

  test("Combobox: die Standardaktion eines Screenreaders öffnet das Blatt, ein Tipp aufs Label fokussiert nur", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
    // Ein Klick ohne Maustaste wie TalkBack: Das Feld öffnet keine Tastatur (inputMode="none"), tippen lässt sich also nicht
    await feld.evaluate((element: HTMLElement) => element.click());
    const blatt = await blattVon(feld);
    await expect(blatt.getByRole("combobox", { name: "Kunde suchen" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(feld).toBeFocused();
    // Wie bei der Auswahl und am Desktop: Das Label setzt nur den Fokus
    await feld.evaluate((element) => element.blur());
    await page.locator(`[id="${await feld.getAttribute("id")}-label"]`).tap();
    await expect(feld).toBeFocused();
    await expect(feld).toHaveAttribute("aria-expanded", "false");
  });

  test("Combobox: Schließen ohne Wahl stellt den Text im Feld wieder her (Esc, Tipp daneben, Schließen)", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
    const vorher = await feld.inputValue();
    // Tab übernimmt beim Kunden den ersten Treffer (commitOnTab), das prüft rechnungen-artikel.spec.ts am Desktop
    for (const schliessen of ["Escape", "daneben", "Schließen"] as const) {
      await feld.tap();
      const blatt = await blattVon(feld);
      await blatt.getByRole("combobox", { name: "Kunde suchen" }).fill("Rhein");
      if (schliessen === "daneben") await page.touchscreen.tap(HANDY.width / 2, 8);
      else if (schliessen === "Schließen") await blatt.getByRole("button", { name: "Schließen" }).evaluate((knopf: HTMLElement) => knopf.click());
      else await page.keyboard.press(schliessen);
      await expect(blatt).toBeHidden();
      await expect(feld, schliessen).toHaveValue(vorher);
      await expect(feld).toBeFocused();
    }
  });

  test("Combobox: nach Schließen ohne Wahl zeigt das Blatt beim nächsten Öffnen wieder alle Einträge", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
    await kundeWaehlen(page);
    const gewaehlt = await feld.inputValue();
    expect(gewaehlt).not.toBe("");
    await feld.tap();
    const alle = await (await blattVon(feld)).getByRole("option").count();
    expect(alle).toBeGreaterThan(2);
    await (await blattVon(feld)).getByRole("combobox", { name: "Kunde suchen" }).fill("Rhein");
    await page.keyboard.press("Escape");
    await expect(feld).toHaveValue(gewaehlt);
    // Wie nach dem ersten Öffnen: alle Kunden, nicht nur der Treffer zum Text im Feld
    await feld.tap();
    await expect((await blattVon(feld)).getByRole("option")).toHaveCount(alle);
  });

  test("Combobox: Leeren und Tab entfernt den Kunden wie am Desktop, Leeren und Esc behält ihn", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
    await kundeWaehlen(page);
    const gewaehlt = await feld.inputValue();
    expect(gewaehlt).not.toBe("");
    // Esc bricht ab: Der Kunde bleibt, auch wenn das Suchfeld leer war
    await feld.tap();
    await (await blattVon(feld)).getByRole("combobox", { name: "Kunde suchen" }).fill("");
    await page.keyboard.press("Escape");
    await expect(feld).toHaveValue(gewaehlt);
    // Tab schließt nur; das Verlassen des Felds wertet das leere Feld aus und entfernt den Kunden
    await feld.tap();
    await (await blattVon(feld)).getByRole("combobox", { name: "Kunde suchen" }).fill("");
    await page.keyboard.press("Tab");
    await expect(page.locator("dialog.optionsblatt[open]")).toHaveCount(0);
    await expect(feld).toHaveValue("");
    await expect(feld).not.toBeFocused();
  });

  test("Wird das Fenster bei offener Suche schmal, bricht das Blatt auf den Text vom Öffnen ab", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 812 });
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
    await kundeWaehlen(page);
    const gewaehlt = await feld.inputValue();
    await feld.fill("Rhein");
    await expect(page.getByRole("listbox", { name: "Treffer" })).toBeVisible();
    await page.setViewportSize(HANDY);
    const blatt = await blattVon(feld);
    await expect(blatt.getByRole("combobox", { name: "Kunde suchen" })).toHaveValue("Rhein");
    await page.keyboard.press("Escape");
    await expect(blatt).toBeHidden();
    await expect(feld).toHaveValue(gewaehlt);
  });

  test("Combobox: ein Zeichen im geschlossenen Feld öffnet das Blatt mit markiertem Treffer, erst dann übernimmt Enter", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
    await feld.focus();
    await page.keyboard.press("R");
    const blatt = await blattVon(feld);
    await expect(blatt.getByRole("combobox", { name: "Kunde suchen" })).toHaveValue("R");
    // Der Treffer, den Enter nähme, trägt den Fokusring der Tastatur
    const markiert = blatt.locator(".combobox-popup.optionsliste-tastatur .combobox-option.active");
    await expect(markiert).toHaveCount(1);
    const name = (await markiert.locator("span").first().textContent()) ?? "";
    expect(name).toMatch(/^R/);
    await page.keyboard.press("Enter");
    await expect(feld).toHaveValue(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });

  test("Combobox: geleert, denselben Namen neu getippt und Esc: Das nächste Öffnen zeigt wieder alle Einträge", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Kunde", exact: true });
    await kundeWaehlen(page);
    const gewaehlt = await feld.inputValue();
    await feld.tap();
    const alle = await (await blattVon(feld)).getByRole("option").count();
    const suche = (await blattVon(feld)).getByRole("combobox", { name: "Kunde suchen" });
    await suche.fill("");
    await suche.fill(gewaehlt);
    await page.keyboard.press("Escape");
    await expect(feld).toHaveValue(gewaehlt);
    await feld.tap();
    await expect((await blattVon(feld)).getByRole("option")).toHaveCount(alle);
  });

  test("Wird das Fenster bei offener Liste breiter, wird aus dem Blatt das Popover", async ({ page }) => {
    await laden(page, "hell");
    const feld = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
    await feld.tap();
    await expect(await blattVon(feld)).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 812 });
    await expect(page.locator("dialog.optionsblatt")).toHaveCount(0);
    await expect(feld).toHaveAttribute("aria-haspopup", "listbox");
    await expect(page.getByRole("listbox", { name: "Umsatzsteuer Einträge" })).toBeVisible();
  });
});

test.describe("Desktop: Liste weicht nach links aus", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Popover am Desktop nur in Chromium");
  /** Schmal, aber über der Breite des Blatts (640px): Die Spalte des Formulars reicht bis an den rechten Rand */
  const FENSTER = { width: 720, height: 900 };
  test.use({ viewport: FENSTER });

  /** Das Feld rückt an den rechten Rand seiner Spalte; `breite` bekommt das Feld und gibt die Mindestbreite der Liste */
  async function vorbereiten(page: Page, modus: "hell" | "dunkel", breite: (feld: { x: number; width: number }) => number) {
    await laden(page, modus);
    const feld = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
    await feld.evaluate((knopf) => Object.assign((knopf.parentElement as HTMLElement).style, { alignSelf: "flex-end", width: "240px" }));
    await feld.scrollIntoViewIfNeeded();
    const f = await rahmen(feld);
    const mindestens = Math.round(breite(f));
    await page.addStyleTag({ content: `.auswahl .combobox-popup { min-width: ${mindestens}px; }` });
    await feld.click();
    const popup = page.locator(".combobox-popup");
    await expect(popup).toBeVisible();
    return { feld, f, p: await rahmen(popup), mindestens };
  }

  for (const modus of ["hell", "dunkel"] as const) {
    test(`rechtsbündig ans Feld, wenn sie rechts nicht passt (${modus})`, async ({ page }) => {
      // Rechtsbündig endet die Liste 40px vor dem linken Rand des Fensters
      const { f, p, mindestens } = await vorbereiten(page, modus, (feld) => feld.x + feld.width - 40);
      // Die Bedingung des Tests: links bündig ragte die Liste über das Fenster
      expect(f.x + mindestens).toBeGreaterThan(FENSTER.width - 8);
      expect(Math.abs(p.x + p.width - (f.x + f.width))).toBeLessThanOrEqual(1);
      expect(Math.round(p.x)).toBe(40);
      await ohneVerstoesse(page, page.getByRole("listbox", { name: "Umsatzsteuer Einträge" }));
    });
  }

  test("wird die offene Liste breiter, rückt sie neu ein, ohne dass das Fenster sich ändert", async ({ page }) => {
    // Erst so breit wie das Feld, also bündig; dann wächst die Liste, wie mit längeren Treffern
    const { feld, f } = await vorbereiten(page, "hell", (feld) => feld.width);
    await feld.evaluate(
      (knopf, breite) => {
        const popup = knopf.parentElement?.querySelector<HTMLElement>(".combobox-popup");
        if (popup) popup.style.minWidth = `${breite}px`;
      },
      Math.round(f.x + f.width - 40),
    );
    const popup = page.locator(".combobox-popup");
    await expect.poll(async () => Math.round((await rahmen(popup)).x)).toBe(40);
    expect((await rahmen(popup)).x + (await rahmen(popup)).width).toBeLessThanOrEqual(FENSTER.width - 8 + 1);
  });

  test("an den linken Rand, wenn sie auch rechtsbündig nicht passt", async ({ page }) => {
    const { p } = await vorbereiten(page, "hell", (feld) => feld.x + feld.width + 8);
    expect(Math.round(p.x)).toBe(8);
    expect(p.x + p.width).toBeLessThanOrEqual(FENSTER.width - 8 + 1);
  });

  test("ohne Not bleibt sie links bündig unter dem Feld", async ({ page }) => {
    const { f, p } = await vorbereiten(page, "hell", (feld) => feld.width);
    expect(Math.abs(p.x - f.x)).toBeLessThanOrEqual(1);
    expect(await page.locator("dialog.optionsblatt").count()).toBe(0);
  });
});
