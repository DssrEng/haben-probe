import { describe, expect, it } from "vitest";
import { sheetInset, MIN_HEIGHT, verticalPlacement, horizontalShift } from "./popover-position.ts";

describe("verticalPlacement: nach unten oder oben aufklappen", () => {
  const free = { top: 64, bottom: 900 };

  it("klappt nach unten, solange der Inhalt dort Platz hat", () => {
    expect(verticalPlacement({ fieldTop: 100, fieldBottom: 140, free, content: 300, maxAllowed: 560 })).toEqual({ above: false, maxHeight: 560 });
  });

  it("klappt nach oben, wenn unten zu wenig und oben mehr Platz ist; die Höhe endet am Seitenkopf", () => {
    // unten: 900 - 840 - 4 = 56, oben: 800 - 64 - 4 = 732
    expect(verticalPlacement({ fieldTop: 800, fieldBottom: 840, free, content: 400, maxAllowed: 560 })).toEqual({ above: true, maxHeight: 560 });
    expect(verticalPlacement({ fieldTop: 400, fieldBottom: 440, free: { top: 64, bottom: 500 }, content: 400, maxAllowed: 560 })).toEqual({
      above: true,
      maxHeight: 332,
    });
  });

  it("bleibt unten, wenn oben nicht mehr Platz ist, und kürzt nicht unter die Mindesthöhe", () => {
    expect(verticalPlacement({ fieldTop: 120, fieldBottom: 160, free: { top: 64, bottom: 260 }, content: 400, maxAllowed: 560 })).toEqual({
      above: false,
      maxHeight: MIN_HEIGHT,
    });
  });
});

describe("horizontalShift: Ausweichen nach links", () => {
  it("steht links bündig am Feld, wenn die Liste rechts ins Fenster passt", () => {
    expect(horizontalShift({ fieldLeft: 100, fieldRight: 400, width: 300, viewport: 1280 })).toBe(0);
    expect(horizontalShift({ fieldLeft: 100, fieldRight: 400, width: 1172, viewport: 1280 })).toBe(0);
  });

  it("endet rechts bündig am Feld, wenn sie rechts nicht passt, und ragt so nach links", () => {
    // Feld 1000 bis 1160, Liste 360 breit: links bündig bis 1360, rechtsbündig ab 800
    expect(horizontalShift({ fieldLeft: 1000, fieldRight: 1160, width: 360, viewport: 1280 })).toBe(-200);
    // Ein Pixel zu breit für links bündig (Rand 8px)
    expect(horizontalShift({ fieldLeft: 900, fieldRight: 1272, width: 373, viewport: 1280 })).toBe(-1);
  });

  it("rückt an den linken Rand des Fensters, wenn sie auch rechtsbündig nicht passt", () => {
    expect(horizontalShift({ fieldLeft: 300, fieldRight: 500, width: 600, viewport: 640 })).toBe(-292);
  });

  it("rückt nie nach rechts, auch wenn das Feld schon am linken Rand steht", () => {
    expect(horizontalShift({ fieldLeft: 4, fieldRight: 200, width: 2000, viewport: 640 })).toBe(0);
  });
});

describe("sheetInset: das Blatt über der Bildschirmtastatur", () => {
  it("steht ohne Tastatur unten bündig", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 812, visibleTop: 0 })).toEqual({ bottom: 0, height: 812 });
  });

  it("endet über der Tastatur, die das Layout überdeckt", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 512, visibleTop: 0 })).toEqual({ bottom: 300, height: 512 });
  });

  it("rechnet den Versatz ein, wenn der Browser die Ansicht nach oben geschoben hat", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 512, visibleTop: 120 })).toEqual({ bottom: 180, height: 512 });
  });

  it("wird nie negativ und rundet auf ganze Pixel", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 812.4, visibleTop: 0.3 })).toEqual({ bottom: 0, height: 812 });
  });
});
