import { direktKategorienFuer } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { aufladungWahl, KategorieFelder, kategorieAngebot, type KategorieWahl } from "./KategorieFelder.tsx";

/** Kategorie und Steuersatz unter „Direkt buchen“. Alle Daten sind erfunden. */

const render = (kleinunternehmer: boolean, value: KategorieWahl) =>
  renderToStaticMarkup(
    createElement(() =>
      KategorieFelder({ options: { kategorien: direktKategorienFuer(), kleinunternehmer }, value, amount: 12_50, onChange: () => undefined }),
    ),
  );

describe("KategorieFelder", () => {
  it.each([false, true])("bietet die nicht steuerbare Einnahme ohne Steuersatz an (Kleinunternehmer: %s)", (kleinunternehmer) => {
    expect(kategorieAngebot({ kategorien: direktKategorienFuer(), kleinunternehmer }).map((e) => e.value)).toContain("nichtSteuerbar");
    const html = render(kleinunternehmer, { kategorie: "nichtSteuerbar", steuersatz: 0 });
    expect(html).toContain('value="Nicht steuerbare Einnahme (z. B. Schadenersatz)"');
    expect(html).not.toContain("Steuersatz");
    expect(html).toContain("Gutschrift ohne Leistungsaustausch");
  });
});

/*
 * Aufladung eines Guthabens (#1356): nur Ausgaben, immer ohne Steuersatz. Ein gelernter Vorschlag (#295) kann noch eine
 * Einnahme oder einen Satz mitbringen; Anzeige und Buchung lesen beide aufladungWahl.
 */
describe("aufladungWahl", () => {
  it("lässt eine Ausgabe stehen, mit 0 %", () => {
    expect(aufladungWahl({ kategorie: "kfzBetrieb", steuersatz: 0 })).toEqual({ kategorie: "kfzBetrieb", steuersatz: 0 });
  });

  it("macht aus einer Einnahme „Sonstiger Aufwand“", () => {
    expect(aufladungWahl({ kategorie: "erloese", steuersatz: 0 })).toEqual({ kategorie: "sonstiges", steuersatz: 0 });
  });

  it("setzt einen mitgebrachten Steuersatz auf 0", () => {
    expect(aufladungWahl({ kategorie: "erloese", steuersatz: 1900 })).toEqual({ kategorie: "sonstiges", steuersatz: 0 });
    expect(aufladungWahl({ kategorie: "kfzBetrieb", steuersatz: 1900 })).toEqual({ kategorie: "kfzBetrieb", steuersatz: 0 });
  });
});
