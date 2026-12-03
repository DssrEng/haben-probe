import { describe, expect, it } from "vitest";
import { aenderePosition, neuePosition, positionenFuerSpeichern, saetzeDerPositionen, wechsleBasis } from "./-beleg-positionen.ts";
import { basisWechseln, ohneSaetze, saetzeDerEntfernten } from "./-beleg-steuer-gehalten.ts";

/** Zwei Positionen zu 7 %, brutto eingegeben: 119,00 € und 107,00 € */
function zweiZuSieben() {
  const erste = aenderePosition({ ...neuePosition([], 700), category: "buero" }, { betrag: "119,00" }, "brutto");
  const zweite = aenderePosition(neuePosition([erste], 700), { betrag: "107,00" }, "brutto");
  return [erste, zweite];
}

describe("Festgehaltene Steuer beim Umschalten brutto ↔ netto (#1975)", () => {
  it("hält die Steuer des Satzes fest, wo das Umschalten sie um Cents änderte", () => {
    // brutto: 226,00 − 211,21 = 14,79 €; netto aus 211,21 € wären es 14,78 €
    const { positionen, halten } = basisWechseln(zweiZuSieben(), {}, "brutto", "netto");
    expect(positionen.map((p) => p.betrag)).toEqual(["111,21", "100,00"]);
    expect(halten).toEqual({ 700: "14,79" });
  });

  it("Review #2463: Entfernt, folgt die festgehaltene Steuer wieder den Beträgen", () => {
    const { positionen, halten } = basisWechseln(zweiZuSieben(), {}, "brutto", "netto");
    const bleiben = positionen.slice(1);
    // Festgehalten ergäbe das für 100,00 € netto 14,79 € Steuer
    expect(saetzeDerPositionen(bleiben, halten, "netto")?.[0]?.tax).toBe(1_479);
    expect(saetzeDerPositionen(bleiben, ohneSaetze(halten, [700]), "netto")).toEqual([{ taxRate: 700, net: 10_000, tax: 700, berechnet: 700 }]);
  });

  it("eine eingetippte Steuer laut Beleg bleibt beim Umschalten, Haben hält nichts zusätzlich fest", () => {
    expect(basisWechseln(zweiZuSieben(), { 700: "14,80" }, "brutto", "netto").halten).toEqual({});
  });

  it("Codex-Review: Eine leere Zeile entfernt gibt die festgehaltene Steuer ihres Satzes nicht frei", () => {
    const [erste] = zweiZuSieben();
    expect(saetzeDerEntfernten([neuePosition([erste!], 700)])).toEqual([]);
    expect(saetzeDerEntfernten([erste!])).toEqual([700]);
  });

  it("ohneSaetze lässt die anderen Sätze stehen", () => {
    expect(ohneSaetze({ 700: "1,00", 1900: "2,00" }, [700])).toEqual({ 1900: "2,00" });
  });
});

describe("Leere Zeile beim Umschalten (#1975)", () => {
  it("Review #2463: Eine leere neue Zeile bleibt beim Wechsel auf netto leer und wird nicht gespeichert", () => {
    const [erste] = zweiZuSieben();
    const positionen = [erste!, neuePosition([erste!], 1900)];
    const netto = wechsleBasis(positionen, "netto");
    expect(netto.map((p) => p.betrag)).toEqual(["111,21", ""]);
    expect(positionenFuerSpeichern(netto, "netto")).toHaveLength(1);
    // Eine eingetippte Null ist ein Betrag: Sie bleibt und zählt
    const null0 = wechsleBasis([erste!, aenderePosition(neuePosition([erste!], 1900), { betrag: "0" }, "brutto")], "netto");
    expect(null0.map((p) => p.betrag)).toEqual(["111,21", "0,00"]);
  });
});
