import { describe, expect, it } from "vitest";
import { emptyRow, mitVorschlag, sevdeskEroeffnungZeilen } from "./-buchungs-zeile.tsx";

describe("sevdeskEroeffnungZeilen", () => {
  it("stellt Guthaben ins Soll, ein Minus ins Haben und den Saldo gegen 9000, Schlüssel ab dem ersten freien", () => {
    const zeilen = sevdeskEroeffnungZeilen(
      [
        { konto: "1200", betrag: 123456 },
        { konto: "1801", betrag: -5790 },
      ],
      7,
    );
    expect(zeilen.map((z) => [z.key, z.account, z.debit, z.credit])).toEqual([
      [7, "1200", "1.234,56", ""],
      [8, "1801", "", "57,90"],
      [9, "9000", "", "1.176,66"],
    ]);
  });

  it("bucht bei einem Minus in Summe 9000 im Soll", () => {
    const zeilen = sevdeskEroeffnungZeilen([{ konto: "1800", betrag: -2500 }], 3);
    expect(zeilen.map((z) => [z.account, z.debit, z.credit])).toEqual([
      ["1800", "", "25,00"],
      ["9000", "25,00", ""],
    ]);
  });
});

describe("mitVorschlag", () => {
  const vorschlag = [{ konto: "1200", betrag: 123456 }];
  const getippt = { ...emptyRow(1), account: "0200", accountText: "0200", debit: "500,00" };

  it("behält getippte Zeilen, lässt leere dem Vorschlag weichen", () => {
    const zeilen = mitVorschlag([getippt, emptyRow(2)], sevdeskEroeffnungZeilen(vorschlag, 3));
    expect(zeilen.map((z) => [z.key, z.account, z.debit, z.credit])).toEqual([
      [1, "0200", "500,00", ""],
      [3, "1200", "1.234,56", ""],
      [4, "9000", "", "1.234,56"],
    ]);
  });

  it("ersetzt beim zweiten Übernehmen den ersten Vorschlag, statt die Bankbestände doppelt einzutragen", () => {
    const einmal = mitVorschlag([getippt, emptyRow(2)], sevdeskEroeffnungZeilen(vorschlag, 3));
    const zweimal = mitVorschlag(einmal, sevdeskEroeffnungZeilen(vorschlag, 5));
    expect(zweimal.map((z) => [z.key, z.account, z.debit, z.credit])).toEqual([
      [1, "0200", "500,00", ""],
      [5, "1200", "1.234,56", ""],
      [6, "9000", "", "1.234,56"],
    ]);
  });
});
