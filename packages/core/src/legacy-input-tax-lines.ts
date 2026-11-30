import { ACCOUNTS, type Kontenrahmen } from "./kontenplan.ts";

/**
 * Die Vorsteuerkonten, die #696 neu bebucht (16 %, 5 %, eigener Satz), mit ihrem Schlüssel. Vorher waren sie für
 * Umbuchungen frei: Eine Zeile dort ohne diesen Schlüssel ist Bestand und zählt weiter nicht als Vorsteuer, weder in Kz 66
 * noch in der EÜR (docs/entwicklung.md, „Neue Systemkonten“: Bestand nicht umdeuten).
 */
export function isLegacyLineOnNewInputTaxAccount(kontenrahmen: Kontenrahmen, line: { account: string; taxCode?: string | null }): boolean {
  const konten = ACCOUNTS[kontenrahmen].vorsteuer;
  const code = { [konten[1600]]: "VSt16", [konten[500]]: "VSt5", [konten.custom]: "VStAndere" }[line.account];
  return code !== undefined && line.taxCode !== code;
}
