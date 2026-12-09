import { formatEuro, taxOf, type BasisPoints, type Cents } from "./money.ts";
import { formatTaxRate } from "./tax-rate.ts";

/*
 * Prüfung der Steuer je Satzzeile (#2790, Rest aus #2485): Die ausgewiesene Steuer muss zu Netto × Satz passen.
 *
 * Steht auf einer Rechnung eine Gutschrift oder eine Leistung ohne Umsatzsteuer, wird sie leicht dem Satz der
 * Hauptleistung zugeschlagen. Die Summe stimmt dann (Fall 2 aus #2485: netto −188,61 € zu 19 % mit 9,76 € Steuer), aber
 * die Steuer passt nicht mehr zum Netto: 9,76 € statt 35,84 €. Ohne diese Prüfung fällt das an keiner Stelle auf, und der
 * Betrag liegt auf einem Aufwandskonto, auf das er nicht gehört (die EÜR verschiebt sich).
 *
 * Nur ein Hinweis, keine Sperre: Manche Belege weisen die Steuer je Satz gerundet aus, und ein Beleg, der sie wirklich
 * falsch ausweist, bleibt trotzdem die Grundlage der Buchung. Die Toleranz ist deshalb ein Cent je Zeile.
 */

/** Toleranz je Zeile: die Rundung auf den Cent, mehr nicht */
export const STEUER_TOLERANZ: Cents = 1;

/** Eine Betragszeile des Belegs, wie sie die Prüfung liest */
export interface SatzsteuerZeile {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
}

/** Eine Zeile, deren ausgewiesene Steuer nicht zu Netto × Satz passt */
export interface SteuerAbweichung extends SatzsteuerZeile {
  /** Die Steuer, die Netto × Satz ergibt (kaufmännisch auf den Cent gerundet) */
  erwartet: Cents;
}

/**
 * Die Zeilen, deren ausgewiesene Steuer um mehr als die Rundung von Netto × Satz abweicht. Das Vorzeichen zählt mit: Eine
 * Gutschrift im Satz der Hauptleistung hat ein negatives Netto, ihre Steuer wäre also ebenfalls negativ.
 */
export function steuerWeichtVomSatzAb(zeilen: readonly SatzsteuerZeile[]): SteuerAbweichung[] {
  return zeilen.flatMap((zeile) => {
    const erwartet = taxOf(zeile.net, zeile.taxRate);
    return Math.abs(zeile.tax - erwartet) > STEUER_TOLERANZ ? [{ ...zeile, erwartet }] : [];
  });
}

/**
 * Der Hinweis am Beleg je abweichender Zeile: Er stellt den Verdacht voran und nennt die Beträge als Vergleich, damit die
 * gerechnete Zahl nicht als Sollbetrag des Belegs gelesen wird. `steuer` und `erwartet` stehen als Betrag mit Vorzeichen,
 * damit die Richtung sichtbar bleibt. Auf einer 0-%-Zeile entfällt der Rat, sie als solche zu erfassen; dort steht, was
 * sonst zu prüfen ist.
 */
export function steuerSatzHinweise(zeilen: readonly SatzsteuerZeile[]): string[] {
  return steuerWeichtVomSatzAb(zeilen).map((zeile) => {
    const rat =
      zeile.taxRate === 0
        ? "Prüfe, ob diese Zeile den richtigen Steuersatz hat, oder ob die Steuer zu einer anderen Zeile gehört."
        : "Steckt ein Betrag mit einem anderen Satz darin, etwa eine Position ohne Umsatzsteuer, erfasse sie als eigene Zeile zu 0 %.";
    return `Steuersatz ${formatTaxRate(zeile.taxRate)}: Prüfe den Steuersatz dieser Zeile. ${rat} Zum Vergleich: ausgewiesen sind ${formatEuro(zeile.tax)} Steuer, aus Netto ${formatEuro(zeile.net)} wären es ${formatEuro(zeile.erwartet)}; der zweite Wert ist gerechnet, nicht vom Beleg.`;
  });
}
