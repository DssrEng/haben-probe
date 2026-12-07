import { ACCOUNTS, EXPENSE_CATEGORIES, type Kontenrahmen } from "./kontenplan.ts";
import { STEUER_KONTEN } from "./steuerzahlung.ts";

/*
 * Umbuchung der Steuersalden im Abschluss (#2647): Eine Kanzlei bucht zum Jahresende die Salden von Umsatzsteuer, Vorsteuer
 * und Vorauszahlungen auf „Umsatzsteuer laufendes Jahr“. Die Buchung meldet keinen Umsatz und keine Vorsteuer, und Geld
 * fließt nicht: Sie verrechnet nur, was im Jahr schon gemeldet und gezahlt ist. Voranmeldung, Erklärung und Übersicht nach
 * Zahlung lassen sie deshalb weg.
 *
 * Konten aus dem DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175).
 */

/** „Umsatzsteuer laufendes Jahr“: SKR03 1789, SKR04 3840. Haben bebucht es nicht, eine Kanzlei im Abschluss schon. */
const UST_LAUFENDES_JAHR: Record<Kontenrahmen, string> = { SKR03: "1789", SKR04: "3840" };

/**
 * Konten, über die die Umsatzsteuer mit dem Finanzamt verrechnet wird: Vorauszahlungen, Sondervorauszahlung (1/11),
 * laufendes Jahr, Vorjahr und frühere Jahre. SKR03 1780, 1781, 1789, 1790, 1791; SKR04 3820, 3830, 3840, 3841, 3845.
 */
export function ustVerrechnungskonten(kontenrahmen: Kontenrahmen): readonly string[] {
  const a = ACCOUNTS[kontenrahmen];
  const steuer = STEUER_KONTEN[kontenrahmen];
  return [a.ustVorauszahlung, a.sondervorauszahlung, UST_LAUFENDES_JAHR[kontenrahmen], steuer.ustVorjahr, steuer.ustFruehereJahre];
}

/** Konten, auf denen Haben Umsatz- oder Vorsteuer bucht, auch noch nicht fällig oder abziehbar, § 13b, Erwerb und Einfuhr */
function ustSteuerkonten(kontenrahmen: Kontenrahmen): readonly string[] {
  const a = ACCOUNTS[kontenrahmen];
  return [
    ...Object.values(a.ust),
    ...Object.values(a.ustNichtFaellig),
    ...Object.values(a.vorsteuer),
    a.vorsteuerNochNichtAbziehbar,
    a.ustRc,
    a.ustRcNochNichtEntstanden,
    a.vorsteuerRc,
    ...Object.values(a.ustIge),
    ...Object.values(a.vorsteuerIge),
    EXPENSE_CATEGORIES.einfuhrumsatzsteuer[kontenrahmen],
  ];
}

/**
 * Ob eine Buchung nur Steuersalden verrechnet: Alle Zeilen stehen auf Steuer- oder Verrechnungskonten, mindestens eine auf
 * einem Verrechnungskonto. Nicht dazu gehören die Umbuchungen, die Haben selbst zwischen Steuerkonten bucht (§ 13b
 * entstanden, Vorsteuer abziehbar, Umsatzsteuer bei Ist fällig), und Zahlungen an das Finanzamt, die eine Zeile auf der Bank
 * haben.
 */
export function istUstVerrechnung(kontenrahmen: Kontenrahmen, zeilen: readonly { account: string }[]): boolean {
  const verrechnung = new Set(ustVerrechnungskonten(kontenrahmen));
  const steuer = new Set(ustSteuerkonten(kontenrahmen));
  return zeilen.some((z) => verrechnung.has(z.account)) && zeilen.every((z) => verrechnung.has(z.account) || steuer.has(z.account));
}
