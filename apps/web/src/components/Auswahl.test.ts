import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Auswahl } from "./Auswahl.tsx";
import { Combobox } from "./Combobox.tsx";
import { FeldSymbol } from "./Optionsliste.tsx";

const stift = createElement(FeldSymbol, { key: "stift", label: "Kontakt bearbeiten", icon: "settings", onClick: () => {} });
const link = createElement(FeldSymbol, { key: "link", label: "Kontakt öffnen", icon: "external", onClick: () => {} });

function auswahl(symbole?: ReturnType<typeof createElement>[]) {
  return renderToStaticMarkup(
    createElement(Auswahl, {
      id: "ust",
      value: "b",
      optionen: [
        { value: "a", label: "Erster" },
        { value: "b", label: "Zweiter" },
      ],
      onChange: () => {},
      ...(symbole ? { symbole } : {}),
    }),
  );
}

function combobox(symbole?: ReturnType<typeof createElement>[]) {
  return renderToStaticMarkup(
    createElement(Combobox<string>, {
      value: "Nordwerk",
      onInput: () => {},
      search: () => ({ hits: [], total: 0 }),
      describe: (item: string) => ({ key: item, label: item }),
      onPick: () => {},
      ...(symbole ? { symbole } : {}),
    }),
  );
}

describe("Auswahl", () => {
  it("ist ein Knopf nach dem Muster Select-Only Combobox und zeigt den gewählten Eintrag", () => {
    const html = auswahl();
    expect(html).toMatch(/<button type="button" id="ust" role="combobox" aria-haspopup="listbox" aria-expanded="false"[^>]*class="auswahl-knopf"/);
    expect(html).toContain('<span class="auswahl-wert">Zweiter</span>');
  });
});

describe("Endbereich im Feld", () => {
  it("reserviert in Auswahl und Combobox rechts Platz je Symbol und stellt die Symbole vor den Pfeil", () => {
    for (const html of [auswahl([stift, link]), combobox([stift, link])]) {
      expect(html).toMatch(/^<div class="(auswahl|combobox)" style="--feld-symbole:2;">/);
      expect(html).toContain('<div class="feld-ende"><button type="button" class="feld-symbol" aria-label="Kontakt bearbeiten" title="Kontakt bearbeiten">');
      expect(html.match(/class="feld-symbol"/g)).toHaveLength(2);
    }
  });

  it("lässt ohne Symbole nur den Platz für den Pfeil", () => {
    for (const html of [auswahl(), combobox(), auswahl([])]) {
      expect(html).not.toContain("--feld-symbole");
      expect(html).not.toContain("feld-ende");
    }
  });
});
