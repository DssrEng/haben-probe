import { describe, expect, it } from "vitest";
import { gewinnanteile, isKapitalgesellschaft, privatZulaessig, steuerartenFor } from "./index.ts";

// Die Reihenfolge entspricht der stabilen Beteiligtennummer.
describe("GbR", () => {
  it("ermittelt den Gewinn per EÜR und führt keine persönlichen Steuern der Beteiligten", () => {
    expect(isKapitalgesellschaft("gbr")).toBe(false);
    expect(privatZulaessig("gbr")).toBe(true);
    expect(steuerartenFor("gbr")).toEqual(["ust", "gewst"]);
  });

  it("verteilt Gewinn und Verlust in ganzen Cent nach den größten Resten", () => {
    expect(gewinnanteile(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(gewinnanteile(-101, [1, 1, 1])).toEqual([-34, -34, -33]);
    expect(gewinnanteile(3, [1, 2, 2, 0])).toEqual([1, 1, 1, 0]);
  });

  it("verteilt auch große Centbeträge ohne Rundungsverlust", () => {
    const gewinn = Number.MAX_SAFE_INTEGER;
    expect(gewinnanteile(gewinn, [1_000_000, 1_000_000]).reduce((sum, anteil) => sum + anteil, 0)).toBe(gewinn);
  });
});
