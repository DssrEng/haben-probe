import { describe, expect, it } from "vitest";
import { toFields, type Extraction } from "./extraction-schema.ts";

/*
 * #2485: Vorzeichen je Betragszeile.
 *
 * Eine Rechnung kann Positionen mit 19 % und daneben eine Gutschrift ohne Umsatzsteuer führen. Die Auslesung hat bisher
 * allen Beträgen dasselbe Vorzeichen gegeben, gesteuert von `istGutschrift` für den ganzen Beleg. Bei so einem Beleg
 * wurde die Gutschrift zum negativen 19-%-Betrag, und die Vorsteuer war falsch. Seit dieser Fassung trägt jede
 * Betragszeile ihr eigenes Vorzeichen; `istGutschrift` gilt weiter für den Belegkopf.
 */

/** Beleg aus dem Issue, Beispiel A: Leistungen zu 19 %, daneben eine Gutschrift ohne Umsatzsteuer. */
const beispielA: Extraction = {
  lieferant: "Anbieter GmbH",
  lieferantUstId: "DE123456789",
  lieferantIban: null,
  lieferantIbanFundstelle: null,
  empfaenger: null,
  empfaengerUstId: null,
  rechnungsnummer: "A-1",
  belegdatum: "2026-11-21",
  leistungVon: null,
  leistungBis: null,
  faelligAm: null,
  waehrung: "EUR",
  istGutschrift: true,
  betraege: [
    { steuersatz: "19", netto: "51.39", steuer: "9.76", vorzeichen: "plus" },
    { steuersatz: "0", netto: "240.00", steuer: "0.00", vorzeichen: "minus" },
  ],
  brutto: "-178.85",
  positionen: [
    { beschreibung: "Grundpreise", steuersatz: "19", netto: "50.38" },
    { beschreibung: "Verbindungspreise", steuersatz: "19", netto: "1.01" },
    { beschreibung: "Gutschriften", steuersatz: "0", netto: "240.00" },
  ],
  kategorie: "telefon",
  reverseCharge: null,
  hinweis: null,
  keinBeleg: false,
};

/** Beleg aus dem Issue, Beispiel B: eine positive Position ohne Umsatzsteuer neben 19 %. */
const beispielB: Extraction = {
  ...beispielA,
  istGutschrift: false,
  betraege: [
    { steuersatz: "19", netto: "33.57", steuer: "6.38", vorzeichen: "plus" },
    { steuersatz: "0", netto: "20.00", steuer: "0.00", vorzeichen: "plus" },
  ],
  brutto: "59.95",
  positionen: [
    { beschreibung: "Grundpreis", steuersatz: "19", netto: "33.57" },
    { beschreibung: "Leistungen Dritter", steuersatz: "0", netto: "20.00" },
  ],
};

describe("Vorzeichen je Betragszeile (#2485)", () => {
  it("bucht die Gutschrift ohne Steuer negativ, lässt die Vorsteuer aber positiv", () => {
    const fields = toFields(beispielA);
    const neunzehn = fields.amounts.find((a) => a.taxRate === 1900);
    const nullProzent = fields.amounts.find((a) => a.taxRate === 0);
    expect(neunzehn).toEqual({ taxRate: 1900, net: 5139, tax: 976 });
    expect(nullProzent).toEqual({ taxRate: 0, net: -24000, tax: 0 });
    // Vorsteuer bleibt positiv: 9,76 €, nicht −9,76 €.
    const vorsteuer = fields.amounts.reduce((summe, a) => summe + a.tax, 0);
    expect(vorsteuer).toBe(976);
    // Netto mindert der Aufwand: 51,39 € − 240,00 €.
    expect(fields.amounts.reduce((summe, a) => summe + a.net, 0)).toBe(-18861);
    expect(fields.statedGross).toBe(-17885);
  });

  it("nimmt beide Zeilen positiv, wenn der Beleg keine Gutschrift ist", () => {
    const fields = toFields(beispielB);
    expect(fields.amounts.reduce((summe, a) => summe + a.net, 0)).toBe(5357);
    expect(fields.amounts.reduce((summe, a) => summe + a.tax, 0)).toBe(638);
    expect(fields.statedGross).toBe(5995);
    expect(fields.warnings).not.toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });

  it("gibt Belegzeilen das Vorzeichen ihrer Betragszeile", () => {
    const fields = toFields(beispielA);
    const gutschrift = fields.positionen?.find((z) => z.description === "Gutschriften");
    expect(gutschrift?.net).toBe(-24000);
    // Die 19-%-Zeilen bleiben positiv, sonst passten sie nicht zur positiven Betragszeile.
    const grundpreise = fields.positionen?.find((z) => z.description === "Grundpreise");
    expect(grundpreise?.net).toBe(5038);
    expect(fields.warnings.filter((w) => w.startsWith("Belegzeilen passen nicht"))).toEqual([]);
  });

  it("liest alte Antworten ohne Vorzeichen weiter als positive Beträge", () => {
    const ohneVorzeichen = {
      ...beispielB,
      betraege: [
        { steuersatz: "19" as const, netto: "33.57", steuer: "6.38" },
        { steuersatz: "0" as const, netto: "20.00", steuer: "0.00" },
      ],
    } as Extraction;
    const fields = toFields(ohneVorzeichen);
    expect(fields.amounts.every((a) => a.net > 0 && a.tax >= 0)).toBe(true);
    expect(fields.statedGross).toBe(5995);
  });

  it("warnt nicht, wenn eine reine Gutschrift positiv gedruckt ist und keine Zeile ein eigenes Vorzeichen trägt", () => {
    // Das Repo behandelt diesen Fall als richtig: istGutschrift dreht die Beträge, der gedruckte Gesamtbetrag
    // steht trotzdem mit Plus da. Die Prüfung darf nur greifen, wenn eine Zeile selbst ein Vorzeichen mitbringt.
    const reineGutschrift: Extraction = {
      ...beispielB,
      istGutschrift: true,
      brutto: "59.95",
      betraege: [
        { steuersatz: "19", netto: "33.57", steuer: "6.38" },
        { steuersatz: "0", netto: "20.00", steuer: "0.00" },
      ],
      positionen: null,
    };
    const fields = toFields(reineGutschrift);
    expect(fields.warnings).not.toContain("Vorzeichen der Beträge passt nicht zum Gesamtbetrag");
    expect(fields.statedGross).toBe(-5995);
  });

  it("warnt, wenn die Beträge ein anderes Vorzeichen ergeben als der Gesamtbetrag", () => {
    const verdreht: Extraction = {
      ...beispielA,
      // Beträge ergeben −178,85 €, der gedruckte Gesamtbetrag steht aber mit Plus da.
      brutto: "178.85",
    };
    const fields = toFields(verdreht);
    expect(fields.warnings).toContain("Vorzeichen der Beträge passt nicht zum Gesamtbetrag");
  });
});
