import { ACCOUNTS, type Kontenrahmen } from "./kontenplan.ts";
import { paymentProviderAccount } from "./posting.ts";

/*
 * Eigenes Sachkonto je Bankkonto (#1853): neben der Bank 1200 (SKR03) bzw. 1800 (SKR04) die Konten 1201–1289 bzw.
 * 1801–1889. Gespeichert wird der Abstand zur Bank (1 bis 89), nicht die Nummer: Ein Einzelunternehmen kann den
 * Kontenrahmen wechseln, und derselbe Abstand ergibt dann das passende Konto des anderen Rahmens, wie bei den
 * Verrechnungskonten der Zahlungsdienstleister. DATEV-Kontenrahmen SKR03/SKR04 2026 (Art. 11174/11175): Bank einschließlich
 * weiterer Bankkonten bis 1289 bzw. 1889, danach Finanzmittelanlagen (siehe auch external-settlements.ts, hgb.ts).
 */

/** Größter Abstand zur Bank: SKR03 1289, SKR04 1889 */
export const BANK_SACHKONTO_MAX = 89;

/** Sachkonto eines Bankkontos: ohne Abstand die Bank (1200/1800), sonst 1200+n bzw. 1800+n */
export function bankSachkonto(kontenrahmen: Kontenrahmen, index: number | null): string {
  const bank = ACCOUNTS[kontenrahmen].bank;
  if (index === null) return bank;
  if (!Number.isInteger(index) || index < 1 || index > BANK_SACHKONTO_MAX) throw new RangeError(`Sachkonto ${index} für ein Bankkonto gibt es nicht`);
  return String(Number(bank) + index);
}

/** Abstand eines Kontos zur Bank, wenn es ein Bank-Sachkonto ist (0 = die Bank selbst), sonst null */
export function bankSachkontoIndex(kontenrahmen: Kontenrahmen, account: string): number | null {
  if (!/^\d{4}$/.test(account)) return null;
  const index = Number(account) - Number(ACCOUNTS[kontenrahmen].bank);
  return index >= 0 && index <= BANK_SACHKONTO_MAX ? index : null;
}

/** Bank oder eines der weiteren Bank-Sachkonten */
export function istBankSachkonto(kontenrahmen: Kontenrahmen, account: string): boolean {
  return bankSachkontoIndex(kontenrahmen, account) !== null;
}

/** Alle Bank-Sachkonten eines Rahmens, die Bank zuerst */
export function bankSachkonten(kontenrahmen: Kontenrahmen): string[] {
  return [null, ...Array.from({ length: BANK_SACHKONTO_MAX }, (_, i) => i + 1)].map((i) => bankSachkonto(kontenrahmen, i));
}

/**
 * Das Geldkonto, auf das ein Konto aus „Bank“ bucht: das Verrechnungskonto eines Zahlungsdienstleisters (ledgerIndex),
 * sonst sein Bank-Sachkonto (bankLedgerIndex, ohne die Bank). Höchstens eins von beiden ist gesetzt (CHECK in der Datenbank).
 */
export function geldkonto(kontenrahmen: Kontenrahmen, konto: { ledgerIndex: number | null; bankLedgerIndex: number | null }): string {
  if (konto.ledgerIndex !== null) return paymentProviderAccount(kontenrahmen, konto.ledgerIndex);
  return bankSachkonto(kontenrahmen, konto.bankLedgerIndex);
}
