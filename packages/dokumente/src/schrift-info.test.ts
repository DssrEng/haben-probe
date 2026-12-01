import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SchriftFehler, schriftInfo } from "./schrift-info.ts";
import { TESTSCHRIFT_FAMILIE, testschrift } from "./testschrift.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

const font = (file: string) => new Uint8Array(readFileSync(join(PACKAGE_DIR, "fonts", file)));

describe("schriftInfo", () => {
  it("liest Familie und Schnitt aus der Tabelle name", () => {
    expect(schriftInfo(font("Inter-SemiBoldItalic.ttf"))).toMatchObject({ family: "Inter", style: "SemiBold Italic" });
    expect(schriftInfo(testschrift({ schnitt: "Italic" }))).toEqual({ family: TESTSCHRIFT_FAMILIE, style: "Italic", embeddingRestricted: false });
  });

  it("meldet ein Einbettungsverbot nur bei fsType 2", () => {
    expect(schriftInfo(testschrift({ fsType: 0x0002 })).embeddingRestricted).toBe(true);
    // Bit 9 (nur Bitmaps) neben dem Verbot ändert nichts daran
    expect(schriftInfo(testschrift({ fsType: 0x0202 })).embeddingRestricted).toBe(true);
    for (const erlaubt of [0x0000, 0x0004, 0x0008]) expect(schriftInfo(testschrift({ fsType: erlaubt })).embeddingRestricted).toBe(false);
  });

  it("lehnt WOFF, Sammlungen und andere Dateien mit Begründung ab", () => {
    const mit = (magic: string) => new Uint8Array([...new TextEncoder().encode(magic), ...new Uint8Array(40)]);
    expect(() => schriftInfo(mit("wOF2"))).toThrow(/WOFF/);
    expect(() => schriftInfo(mit("ttcf"))).toThrow(/Schriftsammlungen/);
    expect(() => schriftInfo(mit("%PDF"))).toThrow(SchriftFehler);
    expect(() => schriftInfo(new Uint8Array(3))).toThrow(SchriftFehler);
  });

  it("lehnt eine Schrift ohne Tabelle name ab, auch wenn das Verzeichnis über das Ende zeigt", () => {
    const kaputt = testschrift().slice(0, 400);
    expect(() => schriftInfo(kaputt)).toThrow(/name/);
  });
});
