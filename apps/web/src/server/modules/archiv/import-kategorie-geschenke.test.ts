import { describe, expect, it } from "vitest";
import type { AccountableVoucher } from "@haben/import";
import type { LegacyCategoryRow } from "../../db/schema.ts";
import { categoryFor } from "./accountable-mapping.ts";
import { categoryFor as lexofficeKategorie } from "./legacy-kategorie.ts";

const voucher = (account: string, text: string): AccountableVoucher => ({ account, text, category: null }) as unknown as AccountableVoucher;

describe("Kategorie aus dem Stapel von Accountable: Geschenke (#2474, Accountable exportiert nur SKR03)", () => {
  it("Konto 4635 sind nicht abziehbare Geschenke", () => {
    expect(categoryFor(voucher("4635", "Präsentkorb"))).toBe("geschenkeNichtAbziehbar");
  });

  it.each([
    ["Geschenke über 50 €", "geschenkeNichtAbziehbar"],
    ["Geschenke nicht abzugsfähig", "geschenkeNichtAbziehbar"],
    ["Geschenke an Kunden", "geschenke"],
  ])("unbekanntes Konto, Text „%s“: %s", (text, kategorie) => {
    expect(categoryFor(voucher("9999", text))).toBe(kategorie);
  });
});

describe("Kategorie aus den Kategorien von Lexoffice: Geschenke (#2474)", () => {
  it.each([
    ["Geschenke über 50 €", "geschenkeNichtAbziehbar"],
    ["Geschenke nicht abzugsfähig", "geschenkeNichtAbziehbar"],
    ["Geschenke an Geschäftspartner", "geschenke"],
  ])("„%s“: %s", (name, kategorie) => {
    expect(lexofficeKategorie([{ name } as unknown as LegacyCategoryRow])).toBe(kategorie);
  });
});
