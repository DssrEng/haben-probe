import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AmountRow } from "./-beleg-betraege.tsx";
import type { AmountState } from "./-beleg-zeile.ts";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Beträge im Positionsbeleg (#2274, W2): Im vierten Zustand speichert das Formular die Positionen, Netto und Brutto der
 * Betragszeilen kommen von dort. Eine Eingabe in den beiden Feldern verschwände beim Speichern ohne Meldung, also sind sie
 * gesperrt und sagen, woher ihr Wert kommt. Die Steuer bleibt bedienbar: Sie ist die Korrektur des Satzes nach § 14 Abs. 4
 * Nr. 8 UStG und wird beim Speichern übernommen.
 */

describe("Netto im Positionsbeleg (#2274, W2)", () => {
  const row: AmountState = {
    key: 1,
    taxRate: 1900,
    net: "33,78",
    tax: "6,42",
    gross: "40,20",
    taxTouched: false,
    basis: "net",
    vorsteuerAnteil: "",
  };

  const markup = (ausPositionen: boolean) =>
    renderToStaticMarkup(
      createElement(AmountRow, {
        f: {
          fieldsDisabled: false,
          reverseCharge: null,
          rows: [row],
          setRows: () => undefined,
          setDirty: () => undefined,
          vorsteuerBeleg: { value: "", company: { kleinunternehmer: false, ohneVorsteuerabzug: false }, booked: false, storedDeduction: false },
          currencyCode: "EUR",
          foreign: false,
          error: () => null,
          updateRow: () => undefined,
        } as unknown as DocumentFormState,
        row,
        index: 0,
        ausPositionen,
      }),
    );

  it("sperrt Netto und Brutto und sagt, dass sie aus den Positionen folgen", () => {
    const html = markup(true);
    // Drei Betragsfelder: Netto, Steuer, Brutto. Gesperrt sind zwei davon, die Steuer bleibt bedienbar
    expect(html.match(/class="amount"/g) ?? []).toHaveLength(3);
    expect(html.match(/readonly/g) ?? []).toHaveLength(2);
    expect(html.match(/Folgt aus den Positionen\./g) ?? []).toHaveLength(2);
  });

  it("lässt die Felder im bisherigen Formular bedienbar", () => {
    const html = markup(false);
    expect(html.match(/class="amount"/g) ?? []).toHaveLength(3);
    expect(html).not.toMatch(/readonly/);
    expect(html).not.toContain("Folgt aus den Positionen.");
  });
});
