import { describe, expect, it } from "vitest";
import { privatSeite } from "./index.ts";

// Review #2183: DATEV SKR04 führt die Privatkonten Vollhafter/Einzelunternehmer von 2100 bis 2399, wie SKR03 1800 bis 1899:
// 2200 und 2230 Sonderausgaben, 2250 Zuwendungen, Spenden (ACCOUNTS.SKR04.spenden), 2280 außergewöhnliche Belastungen
// (legacy-kontoart.ts), 2300 Grundstücksaufwand, 2350 Grundstücksertrag. In SKR03 zählt die Feststellung ihre Gegenstücke
// 1820, 1830, 1840, 1850, 1860 und 1870 als Entnahme, in SKR04 muss sie es ebenso.
describe("GbR: Privatkonten in SKR04 jenseits von 2199", () => {
  it("zählt SKR04 2200 bis 2399 wie SKR03 1820 bis 1879 als Entnahme", () => {
    const skr03 = ["1820", "1830", "1840", "1850", "1860", "1870"].map((konto) => privatSeite("SKR03", konto));
    const skr04 = ["2200", "2230", "2250", "2280", "2300", "2350"].map((konto) => privatSeite("SKR04", konto));
    expect(skr03).toEqual(Array(6).fill("entnahme"));
    expect(skr04).toEqual(skr03);
  });

  it("bleibt bei Konten außerhalb der Privatkonten bei null", () => {
    expect(["2099", "2400", "2900"].map((konto) => privatSeite("SKR04", konto))).toEqual([null, null, null]);
  });
});
