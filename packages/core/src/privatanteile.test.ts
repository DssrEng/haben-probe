import { describe, expect, it } from "vitest";
import { bruttoAnteile } from "./beleg-anteile.ts";
import { anteilRoh, privatSatz, privatanteilInProzent } from "./privatanteile.ts";

// Rückrechnung des Privatanteils (#2274, aus #2275, #2623); die Regel des Abspaltens steht in bruttoAnteile (#2303)

describe("privatanteilInProzent (#2274)", () => {
  it("Telefon 34,99 € zu 40 %: 14,00 € Entnahme mit 2,24 € Steuer ergeben 40 (B2, #2303)", () => {
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 224 })).toBe(40);
  });

  it("findet den Satz auf Hundertstel, wenn die Entnahme kein ganzer Prozentsatz ist (#2623)", () => {
    // 13,99 € (11,76 € + 2,23 €) ist die alte Netto-Rundung, nicht B2: 39,98 % ergeben genau diese Beträge
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 223 })).toBe(39.98);
    // 0,5 % von 40,20 € sind 0,20 € privat: 0,17 € Netto und 0,03 € Steuer
    expect(privatanteilInProzent({ net: 3_378, tax: 642 }, { net: 17, tax: 3 })).toBe(0.5);
  });

  it("bei betragsgleichen Sätzen gewinnt die einfachere Stufe: 82 % vor 81,63 % (#2623)", () => {
    // 1,00 € netto zu 0 % mit 0,82 € privat: Beide Sätze ergeben dieselben Beträge, die ganze Stufe läuft zuerst
    const gesamt = { net: 100, tax: 0 };
    expect(bruttoAnteile(gesamt, 82).private).toEqual({ net: 82, tax: 0 });
    expect(bruttoAnteile(gesamt, 81.63).private).toEqual({ net: 82, tax: 0 });
    // Also nennt die Rückrechnung 82, den Satz der einfacheren Stufe — so steht es im ADR (Zeile 19)
    expect(privatanteilInProzent(gesamt, { net: 82, tax: 0 })).toBe(82);
  });

  it("keine Entnahme ist 0, eine ganz private Position und 0 brutto haben keinen Wert", () => {
    expect(privatanteilInProzent({ net: 1_000, tax: 190 }, { net: 0, tax: 0 })).toBe(0);
    expect(privatanteilInProzent({ net: 1_000, tax: 190 }, { net: 1_000, tax: 190 })).toBeNull();
    expect(privatanteilInProzent({ net: 0, tax: 0 }, { net: 100, tax: 19 })).toBeNull();
  });

  it("sperrt die ganz private Position auch, wenn nur das Netto zählt (#2623)", () => {
    // In Fremdwährung zählt nur das Netto: Steht es schon ganz bei der Entnahme, gibt es keinen Satz
    expect(privatanteilInProzent({ net: 1_000, tax: 190 }, { net: 1_000, tax: 100 }, true)).toBeNull();
  });

  it("findet den Prozentsatz auch, wenn der Quotient am Brutto daneben liegt (58 + 11 Cent zu 40 %)", () => {
    // 40 % nach B2: 0,28 € privat, davon 0,04 € Steuer; 0,28 / 0,69 sind gerundet 41 %
    expect(privatanteilInProzent({ net: 58, tax: 11 }, { net: 24, tax: 4 })).toBe(40);
  });

  it("nurNetto: In Fremdwährung zählt das Netto, die Steuer verteilt Haben erst mit dem Kurs", () => {
    // Ohne nurNetto passt die Steuer nicht, mit nurNetto schon der ganze Satz
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 223 })).toBe(39.98);
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 223 }, true)).toBe(40);
  });

  it("nimmt in Fremdwährung das Netto als Quotient der Hundertstelstufe (#2623)", () => {
    // 12,60 € von 29,40 € netto sind 42,86 %; nach dem Brutto wären es 42,87 %
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_260, tax: 240 }, true)).toBe(42.86);
  });

  it("rechnet eine Gutschrift gespiegelt zurück", () => {
    expect(privatanteilInProzent({ net: -2_940, tax: -559 }, { net: -1_176, tax: -224 })).toBe(40);
  });
});

describe("Anteil aus dem Feld lesen (#2623)", () => {
  it("nimmt ein und zwei Nachkommastellen, Komma wie Punkt, mit „%“", () => {
    expect(privatSatz("81,63")).toBe(81.63);
    expect(privatSatz("81.63")).toBe(81.63);
    expect(privatSatz("81,6")).toBe(81.6);
    expect(privatSatz("12,5")).toBe(12.5);
    expect(privatSatz("0,5")).toBe(0.5);
    expect(privatSatz("20 %")).toBe(20);
    expect(privatSatz(" 40 ")).toBe(40);
  });

  it("weist mehr als zwei Nachkommastellen, 0, 100 und Unlesbares ab", () => {
    for (const text of ["81,6339", "81.6339", "99,9999", "1.000", "100", "0", "-5", "abc", ""]) expect(privatSatz(text), text).toBeNull();
  });

  it("nimmt das Prozentzeichen nur am Ende und macht aus „−“ ein „-“", () => {
    expect(anteilRoh(" 81,63 % ")).toBe("81,63");
    expect(anteilRoh("−5")).toBe("-5");
    expect(anteilRoh("81 % 50")).toBe("81 % 50");
  });
});
