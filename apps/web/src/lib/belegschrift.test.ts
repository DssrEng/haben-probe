import { existsSync, readFileSync } from "node:fs";
import { LETTERHEAD_FONTS, type LetterheadFont } from "@haben/core";
import { describe, expect, it } from "vitest";
import { BELEGSCHRIFT_DATEIEN, belegFamilie, istBelegschrift, schriftDesEintrags, schriftGruppen, teilmengeDatei } from "./belegschrift.ts";

const SCHRIFTEN = Object.keys(LETTERHEAD_FONTS) as LetterheadFont[];

describe("Auswahl der Belegschrift", () => {
  it("stellt „Wie im Layout“ allein oben, darunter jede Schrift genau einmal, ohne und mit Serifen", () => {
    const [layout, ohne, mit] = schriftGruppen(undefined);
    expect(layout).toEqual({ titel: "", optionen: [{ value: "layout", label: "Wie im Layout", beschreibung: "Jedes Layout bringt seine Schrift mit" }] });
    expect(ohne!.titel).toBe("Ohne Serifen");
    expect(mit!.optionen.map((o) => o.label)).toEqual(["IBM Plex Serif", "Literata", "Lora"]);
    expect([...ohne!.optionen, ...mit!.optionen].map((o) => o.value).sort()).toEqual([...SCHRIFTEN].sort());
  });

  it("nennt bei „Wie im Layout“ die Schrift des Layouts, wo eines feststeht", () => {
    expect(schriftGruppen("inter")[0]!.optionen).toEqual([{ value: "layout", label: "Wie im Layout (Inter)" }]);
  });

  it("zeigt jeden Eintrag in seiner Schrift, „Wie im Layout“ in der des Layouts oder in keiner", () => {
    expect(schriftDesEintrags("lora", "inter")).toBe("lora");
    expect(schriftDesEintrags("layout", "inter")).toBe("inter");
    expect(schriftDesEintrags("layout", undefined)).toBeUndefined();
    expect(schriftDesEintrags("comic-sans", undefined)).toBeUndefined();
  });

  it("lässt nur bekannte Werte als Schrift durch", () => {
    expect(istBelegschrift("layout")).toBe(true);
    expect(istBelegschrift("lora")).toBe(true);
    expect(istBelegschrift("comic-sans")).toBe(false);
  });

  it("fällt auf die passende Gattung zurück, solange die Datei lädt", () => {
    expect(belegFamilie("lora")).toBe('"Belegschrift I", serif');
    expect(belegFamilie("inter")).toBe('"Belegschrift F", sans-serif');
  });
});

describe("Schriftdateien der Belege im Browser", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

  it.each(SCHRIFTEN)("%s hat Normal und SemiBold, beide aus ihrer Teilmenge", (font) => {
    const { familie } = BELEGSCHRIFT_DATEIEN[font];
    for (const [gewicht, schnitt, quelle] of [
      ["400", "Regular", BELEGSCHRIFT_DATEIEN[font].normal],
      ["600", "SemiBold", BELEGSCHRIFT_DATEIEN[font].semibold],
    ] as const) {
      const regel = new RegExp(`@font-face \\{ font-family: "${familie}"; font-style: normal; font-weight: ${gewicht};[^}]*url\\("([^"]+)"\\)`).exec(css);
      expect(regel, `${font} ${gewicht}`).not.toBeNull();
      expect(regel![1]).toBe(`./fonts/beleg/${teilmengeDatei(font, schnitt)}.woff2`);
      expect(existsSync(new URL(regel![1]!, new URL("../styles.css", import.meta.url)))).toBe(true);
      // Die Teilmenge stammt aus einer Datei, die Typst auch einbettet
      expect(existsSync(new URL(`../../../../packages/dokumente/fonts/${quelle}.ttf`, import.meta.url))).toBe(true);
    }
  });

  it("nennt in Familie und Dateiname keinen reservierten Namen einer Schrift (SIL OFL, Lora und Source)", () => {
    for (const font of SCHRIFTEN) {
      for (const name of [BELEGSCHRIFT_DATEIEN[font].familie, teilmengeDatei(font, "Regular"), teilmengeDatei(font, "SemiBold")]) {
        expect(name).not.toMatch(/lora|source/i);
      }
    }
  });
});
