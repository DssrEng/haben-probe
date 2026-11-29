import { expect, type Locator } from "@playwright/test";

/**
 * Eine Auswahl (components/Auswahl.tsx) bedienen wie `selectOption` ein `<select>`: Knopf klicken, Eintrag nach seiner
 * Bezeichnung wählen. Der Knopf zeigt danach die Bezeichnung; Beschreibung und Grund gehören nicht zum Namen des Eintrags.
 */
export async function auswaehlen(feld: Locator, eintrag: string): Promise<void> {
  await feld.click();
  await (await liste(feld)).getByRole("option", { name: eintrag, exact: true }).click();
  await expect(feld).toHaveText(eintrag);
  await expect(feld).toHaveAttribute("aria-expanded", "false");
}

/**
 * Dasselbe nur mit der Tastatur: öffnen, mit Pos1 zum ersten Eintrag, Pfeil runter bis zum gesuchten, Enter. Am Handy hat
 * im Blatt die Liste den Fokus, darum gehen die Tasten an die Seite, nicht an den Knopf.
 */
export async function perTastaturAuswaehlen(feld: Locator, eintrag: string): Promise<void> {
  const tastatur = feld.page().keyboard;
  await feld.focus();
  await tastatur.press("Alt+ArrowDown");
  const namen = await (await liste(feld))
    .getByRole("option")
    .evaluateAll((optionen) =>
      optionen.map((option) => document.getElementById(option.getAttribute("aria-labelledby") ?? "")?.textContent ?? option.textContent),
    );
  expect(namen).toContain(eintrag);
  await tastatur.press("Home");
  for (let i = 0; i < namen.indexOf(eintrag); i++) await tastatur.press("ArrowDown");
  await tastatur.press("Enter");
  await expect(feld).toHaveText(eintrag);
}

/**
 * Die aufgeklappte Liste einer Auswahl, über `aria-controls` des Knopfs: die erste id, die Liste vor der Fußzeile; am
 * Handy das Blatt um die Liste
 */
export async function liste(feld: Locator): Promise<Locator> {
  await expect(feld).toHaveAttribute("aria-expanded", "true");
  const [id] = (await feld.getAttribute("aria-controls"))?.split(" ") ?? [];
  return feld.page().locator(`[id="${id}"]`);
}
