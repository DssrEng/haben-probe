import { describe, expect, it } from "vitest";
import { centSpaltenOhneBigint } from "./pruefen.ts";

describe("Cent-Spalten als bigint", () => {
  it.each([
    ['integer("betrag").$type<Cents>()', "integer"],
    ['integer("betrag").notNull().default(0).$type<Cents>()', "integer"],
    ['smallint("betrag").$type<Cents>()', "smallint"],
    ['numeric("betrag").$type<Cents | null>()', "numeric"],
    ['integer("betrag").$type<Cents[]>()', "integer"],
  ])("meldet %s", (spalte, wurzel) => {
    expect(centSpaltenOhneBigint(`const t = pgTable("t", { betrag: ${spalte} });`)).toEqual([{ start: expect.any(Number), wurzel }]);
  });

  it.each([
    ['bigint("betrag", { mode: "number" }).$type<Cents>()', "bigint"],
    ['bigint("betrag", { mode: "number" }).notNull().default(0).$type<Cents>()', "bigint"],
    // Andere Einheiten und Spalten ohne Einheit prüft diese Regel nicht
    ['integer("menge").$type<Millis>()', "Millis"],
    ['integer("anzahl")', "ohne $type"],
  ])("lässt %s zu (%s)", (spalte) => {
    expect(centSpaltenOhneBigint(`const t = pgTable("t", { betrag: ${spalte} });`)).toEqual([]);
  });

  it("lässt ein jsonb mit Cent-Beträgen darin zu: Die Spalte ist JSON, nicht Cent", () => {
    const code = `const t = pgTable("t", { lines: jsonb("lines").$type<{ year: number; amount: Cents }[]>().notNull().default([]) });`;
    expect(centSpaltenOhneBigint(code)).toEqual([]);
  });
});
