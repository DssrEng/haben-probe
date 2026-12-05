import { describe, expect, it } from "vitest";
import { directPosting } from "./direktbuchung.ts";
import { euerAusZeilen } from "./journal-euer.ts";
import { ACCOUNTS } from "./kontenplan.ts";

describe("Kundenüberzahlung (#2333)", () => {
  it.each([
    ["SKR03", "1700"],
    ["SKR04", "3500"],
  ] as const)("%s: Eingang und Rückzahlung laufen über dasselbe Verbindlichkeitskonto", (kontenrahmen, verbindlichkeiten) => {
    const bank = ACCOUNTS[kontenrahmen].bank;

    expect(directPosting("kundenueberzahlung", 2_000, kontenrahmen, "einzelunternehmen")).toEqual([
      { account: bank, debit: 2_000, credit: 0, taxCode: null },
      { account: verbindlichkeiten, debit: 0, credit: 2_000, taxCode: null },
    ]);
    expect(directPosting("kundenueberzahlung", -2_000, kontenrahmen, "einzelunternehmen")).toEqual([
      { account: bank, debit: 0, credit: 2_000, taxCode: null },
      { account: verbindlichkeiten, debit: 2_000, credit: 0, taxCode: null },
    ]);
  });

  it.each(["SKR03", "SKR04"] as const)("%s: weder Eingang noch Rückzahlung verändern die EÜR", (kontenrahmen) => {
    for (const amount of [2_000, -2_000]) {
      expect(euerAusZeilen(kontenrahmen, directPosting("kundenueberzahlung", amount, kontenrahmen, "einzelunternehmen"))).toEqual({
        zeilen: {},
        bewirtungNichtAbziehbar: 0,
        gewerbesteuerNichtAbziehbar: 0,
      });
    }
  });
});
