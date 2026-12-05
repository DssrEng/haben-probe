import { isPrivateAccount } from "./manual.ts";
import type { Cents } from "./money.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";

/** Verteilung in ganzen Cent. Gleiche Reste werden nach der Reihenfolge der Beteiligtennummer verteilt. */
export function gewinnanteile(gewinn: Cents, gewichte: readonly number[]): Cents[] {
  const nenner = gewichte.reduce((sum, gewicht) => sum + BigInt(gewicht), 0n);
  if (nenner <= 0n) throw new Error("Der Verteilungsschlüssel braucht ein Gesamtgewicht größer null.");
  const betrag = BigInt(Math.abs(gewinn));
  const anteile = gewichte.map((gewicht) => {
    const zaehler = betrag * BigInt(gewicht);
    return { cent: zaehler / nenner, rest: zaehler % nenner };
  });
  const uebrig = Number(betrag - anteile.reduce((sum, anteil) => sum + anteil.cent, 0n));
  // sort ist stabil: Bei gleichem Rest entscheidet die kleinere Beteiligtennummer.
  const nachRest = [...anteile].sort((a, b) => (a.rest > b.rest ? -1 : a.rest < b.rest ? 1 : 0));
  for (const anteil of nachRest.slice(0, uebrig)) anteil.cent += 1n;
  return anteile.map(({ cent }) => Number(gewinn < 0 ? -cent : cent));
}

/**
 * Seite eines Kontos in Einlagen und Entnahmen der Feststellung (#639): jedes Privatkonto des Kontenrahmens (isPrivateAccount,
 * SKR03 1800–1899, SKR04 2100–2199), nicht nur die Sammelkonten. Einlagen ab dem Konto „Privateinlagen“ (SKR03 1890,
 * SKR04 2180), alles davor ist Entnahme, etwa Privatsteuern auf 1810 bzw. 2150. Kein Privatkonto: null.
 */
export function privatSeite(kontenrahmen: Kontenrahmen, account: string): "einlage" | "entnahme" | null {
  if (!isPrivateAccount(kontenrahmen, account)) return null;
  return Number(account) >= Number(ACCOUNTS[kontenrahmen].privateinlagen) ? "einlage" : "entnahme";
}
