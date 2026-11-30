import { describe, expect, it } from "vitest";
import { bestaetigungNachAenderung } from "./durchschnittssatz-bestaetigung.ts";

// Der Haken § 24 (#696) ist eine Spalte ohne Satz. Der Server hält ihn nur, solange er zum eigenen Satz passt
describe("Bestätigung § 24 nach einer Änderung am Beleg", () => {
  const datum = "2026-09-15";
  const bisher = { applies: true, rates: [1900, 780], datum, reverseCharge: null };
  it("bleibt, wenn der eigene Satz bleibt", () => {
    expect(bestaetigungNachAenderung(bisher, { applies: true, rates: [1900, 780], datum, reverseCharge: null })).toBe(true);
  });
  it("fällt weg, wenn sich der eigene Satz ändert und der Haken nur mitkommt: 7,8 % bestätigt, dann 20 %", () => {
    expect(bestaetigungNachAenderung(bisher, { applies: true, rates: [1900, 2000], datum, reverseCharge: null })).toBe(false);
  });
  it("gilt, wenn die Eingabe den Satz nennt, dem er gilt", () => {
    expect(bestaetigungNachAenderung(bisher, { applies: true, rates: [2000], datum, reverseCharge: null, fuerSatz: 2000 })).toBe(true);
    expect(bestaetigungNachAenderung(bisher, { applies: true, rates: [2000], datum, reverseCharge: null, fuerSatz: 780 })).toBe(false);
  });
  it("ein neu gesetzter Haken gilt, auch ohne Satz in der Eingabe", () => {
    expect(bestaetigungNachAenderung({ ...bisher, applies: false }, { applies: true, rates: [2000], datum, reverseCharge: null })).toBe(true);
  });
  it("ohne eigenen Satz gibt es keinen Haken", () => {
    expect(bestaetigungNachAenderung(bisher, { applies: true, rates: [1900, 700], datum, reverseCharge: null })).toBe(false);
  });
  it("ein anderes Datum, das den eigenen Satz ändert, nimmt den Haken: 16 % in 2026 bestätigt, dann im 2. Halbjahr 2020", () => {
    expect(bestaetigungNachAenderung({ ...bisher, rates: [1600] }, { applies: true, rates: [1600, 780], datum: "2020-11-10", reverseCharge: null })).toBe(
      false,
    );
  });
});
