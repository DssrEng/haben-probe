import type { FintsTestbankKonto, FintsTestbankUmsatz } from "./testbank.ts";

/** Umsätze der nachgebauten FinTS-Bank (testbank.ts) als MT940 (SWIFT, mit den Feldern der DK für :86:) */

function betragMt940(cents: number): string {
  const abs = Math.abs(cents);
  return `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

const yymmdd = (tag: string) => tag.slice(2).replace(/-/g, "");

/** Cent aus "1.234,56" oder "-49,99", ohne Gleitkomma */
function cents(betrag: string): number {
  const negativ = betrag.trim().startsWith("-");
  const [ganz = "0", rest = ""] = betrag.replace(/[-.\s]/g, "").split(",");
  const wert = Number(ganz) * 100 + Number(rest.padEnd(2, "0").slice(0, 2));
  return negativ ? -wert : wert;
}

export function mt940(blz: string, konto: FintsTestbankKonto, umsaetze: FintsTestbankUmsatz[], von: string, bis: string, unlesbar: boolean): string {
  const vorher = umsaetze.filter((u) => u.tag < von).reduce((s, u) => s + cents(u.betrag), 0);
  const imZeitraum = umsaetze.filter((u) => u.tag >= von && u.tag <= bis).sort((a, b) => a.tag.localeCompare(b.tag));
  const nachher = vorher + imZeitraum.reduce((s, u) => s + cents(u.betrag), 0);
  const cd = (c: number) => (c < 0 ? "D" : "C");
  const zeilen = [":20:STARTUMSE", `:25:${blz}/${konto.nummer}`, ":28C:00000/001", `:60F:${cd(vorher)}${yymmdd(von)}EUR${betragMt940(vorher)}`];
  for (const u of imZeitraum) {
    const c = cents(u.betrag);
    const zweck = `SVWZ+${u.zweck}`;
    const teile = zweck.match(/.{1,27}/g) ?? [];
    const felder = teile.map((t, i) => `?${20 + i}${t}`).join("");
    zeilen.push(`:61:${yymmdd(u.tag)}${u.tag.slice(5).replace("-", "")}${cd(c)}R${betragMt940(c)}NTRF${unlesbar ? "" : "NONREF"}//${u.ref}`);
    zeilen.push(`:86:166?00${c < 0 ? "SEPA-UEBERWEISUNG" : "SEPA-GUTSCHRIFT"}${felder}${u.iban ? `?31${u.iban}` : ""}?32${u.name.slice(0, 27)}`);
  }
  zeilen.push(`:62F:${cd(nachher)}${yymmdd(bis)}EUR${betragMt940(nachher)}`, "-");
  return zeilen.join("\r\n");
}
