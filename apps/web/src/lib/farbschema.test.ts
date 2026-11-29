import { describe, expect, it } from "vitest";
import { farbschemaText, spaltenTaste, sprungInSpalten } from "./farbschema.ts";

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
