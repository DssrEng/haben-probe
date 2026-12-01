import { describe, expect, it } from "vitest";
import { belegQuelle, formatSaetze, naechster, rechnungQuelle } from "./dokument-vorschau.ts";

describe("Vorschau in Beleg- und Rechnungsliste (#2253)", () => {
  it("zeigt bei PDF und Bildern die erste Seite, sonst das Symbol", () => {
    expect(belegQuelle("a", "application/pdf").bild).toBe("/api/vorschaubild/beleg/a");
    expect(belegQuelle("a", "image/jpeg").bild).toBe("/api/beleg/a");
    expect(belegQuelle("a", "image/heic").bild).toBeNull();
    expect(belegQuelle("a", "application/xml")).toEqual({ art: "sonst", bild: null, datei: "/api/beleg/a" });
  });

  it("hat beim Entwurf einer Rechnung weder Bild noch Datei", () => {
    expect(rechnungQuelle("r", null)).toEqual({ art: "sonst", bild: null, datei: null });
    expect(rechnungQuelle("r", "2026-1").bild).toBe("/api/vorschaubild/rechnung/r");
  });

  it("folgt der Reihenfolge der Liste und endet beim letzten Eintrag", () => {
    expect(naechster(["a", "b"], "a")).toBe("b");
    expect(naechster(["a", "b"], "b")).toBeNull();
    expect(naechster(["a", "b"], "fehlt")).toBeNull();
  });

  it("nennt jeden Steuersatz einmal", () => {
    expect(formatSaetze([700, 1900, 700])).toBe("19 % · 7 %");
    expect(formatSaetze([0])).toBe("0 %");
    expect(formatSaetze([])).toBe("–");
  });
});
