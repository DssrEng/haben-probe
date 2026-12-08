import { describe, expect, it } from "vitest";
import { steuerSatzHinweise, steuerWeichtVomSatzAb } from "./steuer-satz.ts";

/*
 * Prüfung der Steuer je Satzzeile (#2790, Beispiel A aus #2485, Beträge erfunden): 51,39 € netto zu 19 % mit 9,76 €
 * Steuer und eine Gutschrift von 240,00 €, die der Beleg ohne Umsatzsteuer ausweist.
 */

/** Fall 1: die Gutschrift steht als eigene Zeile mit 0 % da — so ist es richtig */
const fall1 = [
  { taxRate: 1900 as const, net: 5_139, tax: 976 },
  { taxRate: 0 as const, net: -24_000, tax: 0 },
];

/** Fall 2: die Gutschrift wurde dem Satz der Hauptleistung zugeschlagen, die Steuer laut Rechnung liegt vor */
const fall2 = [{ taxRate: 1900 as const, net: -18_861, tax: 976 }];

/** Fall 3: wie Fall 2, aber die Steuer aus dem Netto gerechnet */
const fall3 = [{ taxRate: 1900 as const, net: -18_861, tax: -3_584 }];

describe("Steuer je Satzzeile gegen Netto × Satz (#2790)", () => {
  it("Fall 1 bleibt still: 19 % mit 9,76 € Steuer und 0 % mit −240,00 € passen", () => {
    expect(steuerWeichtVomSatzAb(fall1)).toEqual([]);
    expect(steuerSatzHinweise(fall1)).toEqual([]);
  });

  it("Fall 2 meldet den Satz: 9,76 € statt 35,84 € auf −188,61 €", () => {
    const [abweichung] = steuerWeichtVomSatzAb(fall2);
    expect(abweichung).toMatchObject({ taxRate: 1900, net: -18_861, tax: 976, erwartet: -3_584 });
    const [hinweis] = steuerSatzHinweise(fall2);
    // Der Hinweis nennt den Satz und die beiden Beträge, dazu den Verdacht statt nur die Zahlen
    expect(hinweis).toContain("19 %");
    expect(hinweis).toContain("9,76");
    expect(hinweis).toContain("35,84");
    expect(hinweis).toContain("ohne Umsatzsteuer");
    expect(hinweis).toContain("0 %");
  });

  it("Fall 3 bleibt in der Zeile still: Netto × 19 % ergibt genau −35,84 € (der Rest zum Gesamt meldet ihn)", () => {
    expect(steuerWeichtVomSatzAb(fall3)).toEqual([]);
  });

  it("greift auch, wenn der Satz geraten wurde: 19 % Steuer auf einer 7-%-Zeile", () => {
    const [hinweis] = steuerSatzHinweise([{ taxRate: 700, net: 10_000, tax: 1_900 }]);
    expect(hinweis).toContain("7 %");
    expect(hinweis).toContain("19,00");
    expect(hinweis).toContain("7,00");
  });

  it("eine Abweichung innerhalb der Rundung je Zeile bleibt still", () => {
    // 100,00 € zu 19 % sind 19,00 €; ein Cent daneben ist Rundung
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_901 }])).toEqual([]);
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_899 }])).toEqual([]);
    // 0,03 € zu 19 % runden auf 0,01 €; gedruckt steht oft 0,00 €
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 3, tax: 0 }])).toEqual([]);
  });

  it("zwei Cent Abweichung melden, einer nicht", () => {
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_902 }])).toHaveLength(1);
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_898 }])).toHaveLength(1);
  });

  it("eine Zeile mit Minus im Netto und Plus in der Steuer meldet", () => {
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: -18_861, tax: 976 }])).toHaveLength(1);
  });

  it("eine 0-%-Zeile ohne Steuer passt, mit Steuer meldet sie erst ab zwei Cent", () => {
    expect(steuerWeichtVomSatzAb([{ taxRate: 0, net: -24_000, tax: 0 }])).toEqual([]);
    expect(steuerWeichtVomSatzAb([{ taxRate: 0, net: -24_000, tax: 1 }])).toEqual([]);
    expect(steuerWeichtVomSatzAb([{ taxRate: 0, net: -24_000, tax: 2 }])).toHaveLength(1);
  });

  it("jede abweichende Zeile bekommt ihren eigenen Hinweis", () => {
    expect(
      steuerSatzHinweise([
        { taxRate: 1900, net: 5_139, tax: 976 },
        { taxRate: 700, net: 10_000, tax: 1_900 },
      ]),
    ).toHaveLength(1);
  });
});
