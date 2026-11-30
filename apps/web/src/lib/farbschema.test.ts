import { afterEach, describe, expect, it, vi } from "vitest";
import { farbschemaText, MAUS_VERWEILEN_MS, type Probe, probeSteuerung, spaltenTaste, sprungInSpalten } from "./farbschema.ts";

const OHNE = { alt: false, ctrl: false, meta: false };
const FARBEN = ["Wald", "Ozean", "Pflaume", "Graphit"];
const MODI = ["System", "Hell", "Dunkel"];

describe("farbschemaText", () => {
  it("nennt Farbe und Modus im Knopf", () => {
    expect(farbschemaText("wald", "system")).toBe("Wald · System");
    expect(farbschemaText("pflaume", "dunkel")).toBe("Pflaume · Dunkel");
  });
});

describe("spaltenTaste", () => {
  it("wechselt offen mit Pfeil links und rechts die Spalte und bleibt am Rand stehen", () => {
    expect(spaltenTaste("ArrowRight", OHNE, true)).toBe(1);
    expect(spaltenTaste("ArrowLeft", OHNE, true)).toBe(0);
  });

  it("lässt die Tasten bei geschlossener Liste, mit Umschalttasten und für hoch und runter durch", () => {
    expect(spaltenTaste("ArrowRight", OHNE, false)).toBeNull();
    expect(spaltenTaste("ArrowLeft", { ...OHNE, alt: true }, true)).toBeNull();
    expect(spaltenTaste("ArrowDown", OHNE, true)).toBeNull();
    expect(spaltenTaste("Enter", OHNE, true)).toBeNull();
  });
});

describe("sprungInSpalten", () => {
  it("springt per Buchstabe in die Spalte, in der der Eintrag steht", () => {
    expect(sprungInSpalten([FARBEN, MODI], { spalte: 0, zeile: 0 }, "o")).toEqual({ spalte: 0, zeile: 1 });
    expect(sprungInSpalten([FARBEN, MODI], { spalte: 0, zeile: 0 }, "d")).toEqual({ spalte: 1, zeile: 2 });
    expect(sprungInSpalten([FARBEN, MODI], { spalte: 1, zeile: 2 }, "w")).toEqual({ spalte: 0, zeile: 0 });
  });

  it("sucht ab der aktiven Zeile weiter und beginnt ohne aktive oben", () => {
    expect(sprungInSpalten([FARBEN, MODI], null, "g")).toEqual({ spalte: 0, zeile: 3 });
    expect(sprungInSpalten([["Hamburg", "Hell"], ["Halle"]], { spalte: 0, zeile: 1 }, "h")).toEqual({ spalte: 1, zeile: 0 });
  });

  it("meldet null, wenn kein Eintrag passt", () => {
    expect(sprungInSpalten([FARBEN, MODI], { spalte: 0, zeile: 0 }, "x")).toBeNull();
  });
});

describe("probeSteuerung", () => {
  function aufbau() {
    vi.useFakeTimers();
    const gezeigt: (Probe | null)[] = [];
    const steuerung = probeSteuerung((probe) => gezeigt.push(probe), globalThis);
    return { gezeigt, steuerung };
  }
  afterEach(() => vi.useRealTimers());

  it("zeigt die Maus erst nach dem Verweilen, Pfeiltasten und das Ende sofort", () => {
    const { gezeigt, steuerung } = aufbau();
    steuerung.proben({ theme: "ozean" }, true);
    expect(gezeigt).toEqual([]);
    vi.advanceTimersByTime(MAUS_VERWEILEN_MS);
    expect(gezeigt).toEqual([{ theme: "ozean", mode: null }]);
    steuerung.proben({ mode: "dunkel" }, false);
    steuerung.proben({ theme: null, mode: null }, true);
    expect(gezeigt.slice(1)).toEqual([{ theme: "ozean", mode: "dunkel" }, null]);
  });

  // Befund Codex: Ein Gerätewechsel zeigte eine noch wartende Probe vor der Zeit
  it("zeigt nach einem Geräte- oder Tabwechsel nur die sichtbare Probe, eine wartende erst nach ihrer Zeit", () => {
    const { gezeigt, steuerung } = aufbau();
    steuerung.proben({ theme: "ozean" }, true);
    steuerung.erneut();
    expect(gezeigt).toEqual([]);
    vi.advanceTimersByTime(MAUS_VERWEILEN_MS);
    steuerung.erneut();
    expect(gezeigt).toEqual([
      { theme: "ozean", mode: null },
      { theme: "ozean", mode: null },
    ]);
  });

  it("beendet beim Abbau eine sichtbare Probe und verwirft eine wartende", () => {
    const { gezeigt, steuerung } = aufbau();
    steuerung.proben({ mode: "hell" }, false);
    steuerung.proben({ theme: "graphit" }, true);
    steuerung.beenden();
    vi.advanceTimersByTime(MAUS_VERWEILEN_MS);
    expect(gezeigt).toEqual([{ theme: null, mode: "hell" }, null]);
  });
});
