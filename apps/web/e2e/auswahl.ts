import { expect, type Locator, type Page } from "@playwright/test";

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

/** Dasselbe nur mit der Tastatur: öffnen, mit Pos1 zum ersten Eintrag, Pfeil runter bis zum gesuchten, Enter */
export async function perTastaturAuswaehlen(feld: Locator, eintrag: string): Promise<void> {
  await feld.focus();
  await feld.press("Alt+ArrowDown");
  const namen = await (await liste(feld))
    .getByRole("option")
    .evaluateAll((optionen) =>
      optionen.map((option) => document.getElementById(option.getAttribute("aria-labelledby") ?? "")?.textContent ?? option.textContent),
    );
  expect(namen).toContain(eintrag);
  await feld.press("Home");
  for (let i = 0; i < namen.indexOf(eintrag); i++) await feld.press("ArrowDown");
  await feld.press("Enter");
  await expect(feld).toHaveText(eintrag);
}

/** Eine Aktion in der Fußzeile der offenen Liste (Optionsliste), etwa „Neuen Kunden anlegen“: ein Knopf, keine Option */
export const aktion = (page: Page, name: string | RegExp): Locator =>
  page.getByRole("group", { name: "Aktionen", exact: true }).getByRole("button", { name, exact: typeof name === "string" });

/** Die aufgeklappte Liste einer Auswahl, über `aria-controls` des Knopfs */
export async function liste(feld: Locator): Promise<Locator> {
  await expect(feld).toHaveAttribute("aria-expanded", "true");
  const id = await feld.getAttribute("aria-controls");
  return feld.page().locator(`[id="${id}"]`);
}
