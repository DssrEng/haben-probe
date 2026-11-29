import { describe, expect, it } from "vitest";
import { blattRand, MIN_HOEHE, senkrecht, waagerecht } from "./optionsliste-lage.ts";

describe("senkrecht: nach unten oder oben aufklappen", () => {
  const frei = { oben: 64, unten: 900 };

  it("klappt nach unten, solange der Inhalt dort Platz hat", () => {
    expect(senkrecht({ feldOben: 100, feldUnten: 140, frei, inhalt: 300, hoechstens: 560 })).toEqual({ oben: false, maxHeight: 560 });
  });

  it("klappt nach oben, wenn unten zu wenig und oben mehr Platz ist; die Höhe endet am Seitenkopf", () => {
    // unten: 900 - 840 - 4 = 56, oben: 800 - 64 - 4 = 732
    expect(senkrecht({ feldOben: 800, feldUnten: 840, frei, inhalt: 400, hoechstens: 560 })).toEqual({ oben: true, maxHeight: 560 });
    expect(senkrecht({ feldOben: 400, feldUnten: 440, frei: { oben: 64, unten: 500 }, inhalt: 400, hoechstens: 560 })).toEqual({
      oben: true,
      maxHeight: 332,
    });
  });

  it("bleibt unten, wenn oben nicht mehr Platz ist, und kürzt nicht unter die Mindesthöhe", () => {
    expect(senkrecht({ feldOben: 120, feldUnten: 160, frei: { oben: 64, unten: 260 }, inhalt: 400, hoechstens: 560 })).toEqual({
      oben: false,
      maxHeight: MIN_HOEHE,
    });
  });
});

describe("waagerecht: Ausweichen nach links", () => {
  it("steht links bündig am Feld, wenn die Liste rechts ins Fenster passt", () => {
    expect(waagerecht({ feldLinks: 100, feldRechts: 400, breite: 300, fenster: 1280 })).toBe(0);
    expect(waagerecht({ feldLinks: 100, feldRechts: 400, breite: 1172, fenster: 1280 })).toBe(0);
  });

  it("endet rechts bündig am Feld, wenn sie rechts nicht passt, und ragt so nach links", () => {
    // Feld 1000 bis 1160, Liste 360 breit: links bündig bis 1360, rechtsbündig ab 800
    expect(waagerecht({ feldLinks: 1000, feldRechts: 1160, breite: 360, fenster: 1280 })).toBe(-200);
    // Ein Pixel zu breit für links bündig (Rand 8px)
    expect(waagerecht({ feldLinks: 900, feldRechts: 1272, breite: 373, fenster: 1280 })).toBe(-1);
  });

  it("rückt an den linken Rand des Fensters, wenn sie auch rechtsbündig nicht passt", () => {
    expect(waagerecht({ feldLinks: 300, feldRechts: 500, breite: 600, fenster: 640 })).toBe(-292);
  });

  it("rückt nie nach rechts, auch wenn das Feld schon am linken Rand steht", () => {
    expect(waagerecht({ feldLinks: 4, feldRechts: 200, breite: 2000, fenster: 640 })).toBe(0);
  });
});

describe("blattRand: das Blatt über der Bildschirmtastatur", () => {
  it("steht ohne Tastatur unten bündig", () => {
    expect(blattRand({ fensterHoehe: 812, sichtHoehe: 812, sichtOben: 0 })).toEqual({ unten: 0, hoehe: 812 });
  });

  it("endet über der Tastatur, die das Layout überdeckt", () => {
    expect(blattRand({ fensterHoehe: 812, sichtHoehe: 512, sichtOben: 0 })).toEqual({ unten: 300, hoehe: 512 });
  });

  it("rechnet den Versatz ein, wenn der Browser die Ansicht nach oben geschoben hat", () => {
    expect(blattRand({ fensterHoehe: 812, sichtHoehe: 512, sichtOben: 120 })).toEqual({ unten: 180, hoehe: 512 });
  });

  it("wird nie negativ und rundet auf ganze Pixel", () => {
    expect(blattRand({ fensterHoehe: 812, sichtHoehe: 812.4, sichtOben: 0.3 })).toEqual({ unten: 0, hoehe: 812 });
  });
});
