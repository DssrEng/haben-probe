import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { THEMES } from "../src/lib/theme.ts";
import { SESSION } from "./daten.ts";
import { abgearbeitet } from "./warten.ts";

/**
 * Farbschema unten in der Navigation (components/ThemePicker.tsx): ein Feld „Darstellung“, dessen Liste zwei Spalten hat,
 * links die Farbe, rechts der Modus. Standard ohne gespeicherte Wahl ist „System“. Maus, Tastatur, Probe beim Überfahren,
 * Esc, axe in hell und dunkel, Desktop und Handy, alle vier Farben. Jeder Test beginnt ohne gespeicherte Wahl (eigener
 * Browserkontext).
 */

test.use({ storageState: SESSION, viewport: { width: 1280, height: 800 } });

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** axe nur über Feld und Liste: Die übrige Seite prüft barrierefreiheit.spec.ts */
async function ohneVerstoesse(page: Page, wo: string) {
  const { violations } = await new AxeBuilder({ page }).include(".nav-theme").withTags(WCAG).analyze();
  expect(
    violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${v.help} → ${n.target.join(" ")}`)),
    wo,
  ).toEqual([]);
}

/** Das sichtbare Feld; die eingeklappte Leiste hat ein zweites im DOM */
const feld = (page: Page) => page.getByRole("combobox", { name: "Darstellung" }).filter({ visible: true });

/** Die beiden Listen über `aria-controls` des Felds: erst Farbe, dann Modus */
async function spalten(knopf: Locator): Promise<[Locator, Locator]> {
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  const [farbe, modus] = (await knopf.getAttribute("aria-controls"))!.split(" ");
  const page = knopf.page();
  return [page.locator(`[id="${farbe}"]`), page.locator(`[id="${modus}"]`)];
}

/** Der übernommene Eintrag einer Spalte (Haken, fett); aria-selected trägt nach APG der aktive */
const gewaehlt = (spalte: Locator) => spalte.locator(".combobox-option.gewaehlt");

const gespeichert = (page: Page) => page.evaluate(() => [localStorage.getItem("haben-theme"), localStorage.getItem("haben-modus")]);

async function oeffnen(page: Page) {
  await page.goto("/", { waitUntil: "networkidle" });
  await page
    .locator(".nav-body")
    .filter({ visible: true })
    .evaluate((el) => el.scrollTo(0, el.scrollHeight));
  return feld(page);
}

test("ohne gespeicherte Wahl gilt „System“ und folgt dem Gerät; ein gespeicherter Modus bleibt", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const knopf = await oeffnen(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "wald");
  await expect(html).toHaveAttribute("data-mode", "dark");
  await expect(knopf).toHaveText("Wald · System");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-mode", "light");
  expect(await gespeichert(page)).toEqual([null, null]);

  // Wer „Hell“ gespeichert hat, behält es, auch wenn das Gerät dunkel ist
  await page.evaluate(() => localStorage.setItem("haben-modus", "hell"));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload({ waitUntil: "networkidle" });
  await expect(html).toHaveAttribute("data-mode", "light");
  await expect(feld(page)).toHaveText("Wald · Hell");
});

test("Maus: zwei Spalten mit Haken, Probe beim Überfahren, bleibt nach der Wahl offen, Esc stellt zurück", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const knopf = await oeffnen(page);
  const html = page.locator("html");
  await knopf.click();
  const [farbe, modus] = await spalten(knopf);
  await expect(farbe).toHaveAccessibleName("Farbe");
  await expect(modus).toHaveAccessibleName("Modus");
  await expect(farbe.getByRole("option")).toHaveText(["Wald", "Ozean", "Pflaume", "Graphit"]);
  // „System“ zuerst; der Satz darunter ist Beschreibung, nicht Name
  await expect(modus.getByRole("option")).toHaveText(["System", "Hell", "Dunkel"]);
  await expect(modus.getByRole("option", { name: "System", exact: true })).toHaveAccessibleDescription("Gerät gerade hell");
  await expect(gewaehlt(farbe)).toContainText("Wald");
  await expect(gewaehlt(modus)).toContainText("System");
  // Die Liste steht rechts neben der Navigation, ganz im Bild
  const liste = page.locator(".farbschema-liste");
  const box = (await liste.boundingBox())!;
  const nav = (await page.locator("nav.nav, .nav").first().boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(nav.x + nav.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(800);
  await ohneVerstoesse(page, "offen, hell");

  // Probe: Überfahren zeigt die Farbe, speichert aber nichts
  await farbe.getByRole("option", { name: "Ozean" }).hover();
  await expect(html).toHaveAttribute("data-theme", "ozean");
  await modus.getByRole("option", { name: "Dunkel" }).hover();
  await expect(html).toHaveAttribute("data-theme", "wald");
  await expect(html).toHaveAttribute("data-mode", "dark");
  expect(await gespeichert(page)).toEqual([null, null]);

  // Wahl per Klick: gespeichert, die Liste bleibt offen, der Haken wandert
  await farbe.getByRole("option", { name: "Pflaume" }).click();
  await expect(html).toHaveAttribute("data-theme", "pflaume");
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  await expect(gewaehlt(farbe)).toContainText("Pflaume");
  await modus.getByRole("option", { name: "Dunkel" }).click();
  await expect(html).toHaveAttribute("data-mode", "dark");
  expect(await gespeichert(page)).toEqual(["pflaume", "dunkel"]);
  await expect(knopf).toHaveText("Pflaume · Dunkel");
  await ohneVerstoesse(page, "offen, dunkel");

  // Esc nach einer Probe: zu, und wieder die gespeicherte Wahl
  await modus.getByRole("option", { name: "Hell" }).hover();
  await expect(html).toHaveAttribute("data-mode", "light");
  await page.keyboard.press("Escape");
  await expect(knopf).toHaveAttribute("aria-expanded", "false");
  await expect(knopf).toBeFocused();
  await expect(html).toHaveAttribute("data-mode", "dark");
  await expect(html).toHaveAttribute("data-theme", "pflaume");

  // Klick daneben schließt
  await knopf.click();
  await page.locator("main").click({ position: { x: 600, y: 40 } });
  await expect(knopf).toHaveAttribute("aria-expanded", "false");

  // Nach dem Neuladen gilt die Wahl
  await page.reload({ waitUntil: "networkidle" });
  await expect(html).toHaveAttribute("data-theme", "pflaume");
  await expect(html).toHaveAttribute("data-mode", "dark");
  await expect(feld(page)).toHaveText("Pflaume · Dunkel");
});

test("Tastatur: hoch und runter in der Spalte, links und rechts wechseln sie, Enter wählt, Esc stellt zurück", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const knopf = await oeffnen(page);
  const html = page.locator("html");
  const aktiv = () => knopf.evaluate((el) => document.getElementById(el.getAttribute("aria-activedescendant") ?? "")?.textContent);
  await knopf.focus();
  await knopf.press("Enter");
  const [farbe, modus] = await spalten(knopf);
  expect(await aktiv()).toBe("Wald");
  await knopf.press("ArrowDown");
  expect(await aktiv()).toBe("Ozean");
  await expect(html).toHaveAttribute("data-theme", "ozean");

  // Rechts: in den Modus auf den gewählten, die Probe der Farbe endet
  await knopf.press("ArrowRight");
  await expect(knopf).toHaveAttribute("aria-activedescendant", (await modus.getByRole("option", { name: "System", exact: true }).getAttribute("id"))!);
  await expect(html).toHaveAttribute("data-theme", "wald");
  await knopf.press("ArrowDown");
  await knopf.press("ArrowDown");
  expect(await aktiv()).toBe("Dunkel");
  await expect(html).toHaveAttribute("data-mode", "dark");
  await knopf.press("Enter");
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  expect(await gespeichert(page)).toEqual(["wald", "dunkel"]);
  await expect(gewaehlt(modus)).toContainText("Dunkel");

  // Links zurück; ein Buchstabe springt, auch über die Spalten
  await knopf.press("ArrowLeft");
  expect(await aktiv()).toBe("Wald");
  await knopf.press("g");
  expect(await aktiv()).toBe("Graphit");
  await expect(html).toHaveAttribute("data-theme", "graphit");
  await knopf.press("Escape");
  await expect(knopf).toHaveAttribute("aria-expanded", "false");
  await expect(html).toHaveAttribute("data-theme", "wald");
  await expect(html).toHaveAttribute("data-mode", "dark");

  // Leertaste öffnet, Tab übernimmt die aktive Zeile und schließt
  await knopf.press(" ");
  expect(await aktiv()).toBe("Wald");
  await knopf.press("End");
  expect(await aktiv()).toBe("Graphit");
  await knopf.press("Tab");
  await expect(knopf).toHaveAttribute("aria-expanded", "false");
  expect(await gespeichert(page)).toEqual(["graphit", "dunkel"]);
  await expect(farbe).toHaveCount(0);
});

for (const modus of ["Hell", "Dunkel"] as const) {
  test(`alle vier Farben, ${modus}: Feld und offene Liste ohne Verstöße`, async ({ page }) => {
    const knopf = await oeffnen(page);
    await knopf.click();
    const [farben, modi] = await spalten(knopf);
    await modi.getByRole("option", { name: modus }).click();
    for (const { id, label } of THEMES) {
      await farben.getByRole("option", { name: label }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", id);
      await expect(knopf).toHaveText(`${label} · ${modus}`);
      await ohneVerstoesse(page, `${label} ${modus}`);
    }
  });
}

test("Handy: Liste in voller Breite unter dem Feld, Wahl per Tippen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Menü" }).click();
  const knopf = feld(page);
  await knopf.scrollIntoViewIfNeeded();
  await knopf.click();
  const [farbe, modus] = await spalten(knopf);
  const liste = page.locator(".farbschema-liste");
  await expect(liste).toBeInViewport();
  const [k, l] = [(await knopf.boundingBox())!, (await liste.boundingBox())!];
  expect(Math.abs(l.width - k.width)).toBeLessThanOrEqual(1);
  expect(l.y).toBeGreaterThan(k.y + k.height);
  // Tippflächen mindestens 44px
  expect(k.height).toBeGreaterThanOrEqual(44);
  await ohneVerstoesse(page, "Handy hell");
  await farbe.getByRole("option", { name: "Ozean" }).click();
  await modus.getByRole("option", { name: "Dunkel" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ozean");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
  await ohneVerstoesse(page, "Handy dunkel");
});

test("Maus: Streifen probt nicht sofort, Verlassen der Liste beendet die Probe", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const knopf = await oeffnen(page);
  const html = page.locator("html");
  await knopf.click();
  const [farbe] = await spalten(knopf);
  await farbe.getByRole("option", { name: "Ozean" }).hover();
  // Erst nach kurzem Verweilen (150ms) färbt die Probe um
  expect(await html.getAttribute("data-theme")).toBe("wald");
  await expect(html).toHaveAttribute("data-theme", "ozean");
  await page.mouse.move(1000, 100);
  await expect(html).toHaveAttribute("data-theme", "wald");
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  expect(await gespeichert(page)).toEqual([null, null]);
});

test("eingeklappte Leiste: Liste im Menü „Konto & Darstellung“, Pfeile und Esc bleiben bei der Liste", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/", { waitUntil: "networkidle" });
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await nav.getByRole("button", { name: "Seitenleiste einklappen" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-nav", "collapsed");
  const konto = nav.getByRole("button", { name: /Konto & Darstellung/ });
  await konto.click();
  await expect(konto).toHaveAttribute("aria-expanded", "true");
  const knopf = feld(page);
  await knopf.focus();
  await knopf.press("Enter");
  const [, modus] = await spalten(knopf);
  // Neben dem Menü und ganz im Bild
  const [menue, liste] = [
    (await page.locator(".nav-flyout").filter({ visible: true }).boundingBox())!,
    (await page.locator(".farbschema-liste").boundingBox())!,
  ];
  expect(liste.x).toBeGreaterThanOrEqual(menue.x + menue.width);
  expect(liste.y).toBeGreaterThanOrEqual(0);
  expect(liste.y + liste.height).toBeLessThanOrEqual(800);
  // Pfeile bewegen in der Liste, statt im Menü weiterzuspringen oder es zu schließen
  await knopf.press("ArrowDown");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ozean");
  await knopf.press("ArrowRight");
  await knopf.press("ArrowLeft");
  await expect(knopf).toBeFocused();
  await expect(konto).toHaveAttribute("aria-expanded", "true");
  await knopf.press("ArrowRight");
  await knopf.press("ArrowDown");
  await knopf.press("Enter");
  await expect(gewaehlt(modus)).toContainText("Hell");
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  // Esc schließt erst die Liste, dann das Menü
  await page.keyboard.press("Escape");
  await expect(knopf).toHaveAttribute("aria-expanded", "false");
  await expect(konto).toHaveAttribute("aria-expanded", "true");
  await expect(knopf).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(konto).toHaveAttribute("aria-expanded", "false");
  await ohneVerstoesse(page, "eingeklappt");
});

for (const modus of ["hell", "dunkel"] as const) {
  test(`Desktop: Unterkante der offenen Liste liegt auf der Unterkante des Felds (${modus})`, async ({ page }) => {
    await page.addInitScript((m) => localStorage.setItem("haben-modus", m), modus);
    const knopf = await oeffnen(page);
    await knopf.click();
    await spalten(knopf);
    const liste = (await page.locator(".farbschema-liste").boundingBox())!;
    const feld = (await knopf.boundingBox())!;
    expect(Math.abs(liste.y + liste.height - (feld.y + feld.height)), "Rahmen von Feld und Liste").toBeLessThanOrEqual(1);
    // Sichtbar endet das offene Feld am Ring um den Knopf (outline), nicht an seinem Rahmen
    const sichtbar = await knopf.evaluate((el) => {
      const stil = getComputedStyle(el);
      const ring = stil.outlineStyle === "none" ? 0 : Number.parseFloat(stil.outlineWidth) + Number.parseFloat(stil.outlineOffset);
      return el.getBoundingClientRect().bottom + Math.max(0, ring);
    });
    expect(Math.abs(liste.y + liste.height - sichtbar), "sichtbare Unterkante mit Ring").toBeLessThanOrEqual(1);
  });
}

// Befund Codex: In einem niedrigen Fenster rollt die Liste; Ende traf Graphit, ohne die Zeile ins Bild zu holen
test("niedriges Fenster: Pfeiltasten holen die aktive Zeile ganz ins Bild", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 210 });
  const knopf = await oeffnen(page);
  await knopf.focus();
  await knopf.press("Enter");
  const [farbe] = await spalten(knopf);
  await knopf.press("End");
  await expect(farbe.getByRole("option", { name: "Graphit" })).toBeInViewport({ ratio: 1 });
  await expect(knopf).toBeFocused();
});

// Safari meldet ein mousemove ohne Bewegung, wenn die Liste unter dem ruhenden Zeiger rollt: Das zählt nicht als Maus
test("mousemove ohne Bewegung: aktive Zeile, Probe und Fokusring der Tastatur bleiben", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const knopf = await oeffnen(page);
  const html = page.locator("html");
  await knopf.focus();
  await knopf.press("Enter");
  const [farbe] = await spalten(knopf);
  await knopf.press("ArrowDown");
  await expect(html).toHaveAttribute("data-theme", "ozean");
  const ozean = (await farbe.getByRole("option", { name: "Ozean" }).getAttribute("id"))!;
  await expect(knopf).toHaveAttribute("aria-activedescendant", ozean);
  await expect(page.locator(".farbschema-liste")).toHaveClass(/optionsliste-tastatur/);
  await farbe.getByRole("option", { name: "Pflaume" }).dispatchEvent("mousemove", { bubbles: true, movementX: 0, movementY: 0 });
  await abgearbeitet(page);
  await expect(knopf).toHaveAttribute("aria-activedescendant", ozean);
  await expect(html).toHaveAttribute("data-theme", "ozean");
  await expect(page.locator(".farbschema-liste")).toHaveClass(/optionsliste-tastatur/);
});

// Befund Codex: Ruhte die Maus über der Liste, während die Tastatur wählte, setzte ihr Verlassen die aktive Zeile zurück
test("Maus verlässt die Liste nach einer Wahl per Tastatur: die aktive Zeile bleibt", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const knopf = await oeffnen(page);
  await knopf.click();
  const [farbe] = await spalten(knopf);
  await farbe.getByRole("option", { name: "Wald" }).hover();
  await knopf.press("ArrowDown");
  const ozean = (await farbe.getByRole("option", { name: "Ozean" }).getAttribute("id"))!;
  await expect(knopf).toHaveAttribute("aria-activedescendant", ozean);
  await page.mouse.move(1000, 100);
  await abgearbeitet(page);
  await expect(knopf).toHaveAttribute("aria-activedescendant", ozean);
  await knopf.press("Enter");
  expect(await gespeichert(page)).toEqual(["ozean", "system"]);
});

// Befund Codex Runde 3: Eine Taste, die nichts ansteuert (Umschalt), galt als Tastatur; das Verlassen beendete die Probe nicht
test("Maus probt, Umschalt, Maus verlässt die Liste: die Probe endet", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const knopf = await oeffnen(page);
  const html = page.locator("html");
  await knopf.click();
  const [farbe] = await spalten(knopf);
  await farbe.getByRole("option", { name: "Ozean" }).hover();
  await expect(html).toHaveAttribute("data-theme", "ozean");
  await knopf.press("Shift");
  await page.mouse.move(1000, 100);
  await expect(html).toHaveAttribute("data-theme", "wald");
});

// tdd-review und Codex Runde 3: Die Probe einer Spalte zeigt in der anderen den gespeicherten Wert, auch nach einem anderen Tab
test("anderer Tab speichert den Modus während der Probe einer Farbe: die Probe zeigt den neuen Modus", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const zweiter = await context.newPage();
  await zweiter.goto("/", { waitUntil: "networkidle" });
  const knopf = await oeffnen(page);
  await page.bringToFront();
  const html = page.locator("html");
  await knopf.focus();
  await knopf.press("Enter");
  const [, modus] = await spalten(knopf);
  await knopf.press("ArrowDown");
  await expect(html).toHaveAttribute("data-theme", "ozean");
  await expect(html).toHaveAttribute("data-mode", "light");
  await zweiter.evaluate(() => {
    localStorage.setItem("haben-theme", "wald");
    localStorage.setItem("haben-modus", "dunkel");
  });
  await expect(gewaehlt(modus)).toContainText("Dunkel");
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  await expect(html).toHaveAttribute("data-theme", "ozean");
  await expect(html).toHaveAttribute("data-mode", "dark");
});
