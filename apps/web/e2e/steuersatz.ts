import { expect, type Locator } from "@playwright/test";

/**
 * Steuersatz am Eingangsbeleg wählen (SteuersatzFeld, #696): Das Feld ist eine Combobox mit Freitext statt eines
 * `<select>`. Die Zahl tippen („19“, „7“, „0“ oder „7,8“) und mit Enter die passende Zeile übernehmen.
 */
export async function satzWaehlen(feld: Locator, satz: string): Promise<void> {
  await feld.click();
  await feld.fill(satz);
  await feld.press("Enter");
  await expect(feld).toHaveValue(`${satz} %`);
}
