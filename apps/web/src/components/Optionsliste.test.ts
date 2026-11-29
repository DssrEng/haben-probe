import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type OptionsGruppe, Optionsliste } from "./Optionsliste.tsx";

function render(gruppen: OptionsGruppe[], extra: Partial<Parameters<typeof Optionsliste>[0]> = {}) {
  return renderToStaticMarkup(createElement(Optionsliste, { id: "l", label: "Umsatzsteuer Einträge", gruppen, aktiv: 1, onWaehle: () => {}, ...extra }));
}

describe("Optionsliste", () => {
  it("zeichnet Einträge ohne Beschreibung wie bisher in der Combobox: die Zeile ist die Option, ihr Text der Name; aria-selected trägt der aktive Eintrag (APG), der gewählte die Klasse gewaehlt", () => {
    const html = render([
      {
        key: "g",
        eintraege: [
          { key: "a", label: "Nordwerk", meta: "Hamburg", gewaehlt: true },
          { key: "b", label: "Rheinpixel" },
        ],
      },
    ]);
    expect(html).toContain(
      '<div id="l-0" role="option" tabindex="-1" aria-selected="false" class="combobox-option gewaehlt"><span>Nordwerk</span><span class="combobox-meta">Hamburg</span></div>',
    );
    expect(html).toContain('<div id="l-1" role="option" tabindex="-1" aria-selected="true" class="combobox-option active"><span>Rheinpixel</span></div>');
    expect(html).not.toContain('role="group"');
  });

  it("nennt Gruppen mit ihrer Überschrift und zählt die Zeilen über die Gruppen hinweg", () => {
    const html = render([
      { key: "inland", titel: "Inland", eintraege: [{ key: "a", label: "Regulär" }] },
      { key: "eu", titel: "EU", eintraege: [{ key: "b", label: "Reverse Charge" }] },
    ]);
    expect(html).toContain(
      '<div role="group" aria-labelledby="l-inland" class="optionsliste-gruppe"><div id="l-inland" role="presentation" class="optionsliste-titel">Inland</div>',
    );
    expect(html).toContain('id="l-1" role="option"');
    expect(html).toMatch(/aria-labelledby="l-eu"[^>]*>.*Reverse Charge/);
  });

  it("hält Beschreibung und Grund aus dem Namen und verbindet sie per aria-describedby", () => {
    const html = render([
      { key: "g", eintraege: [{ key: "ku", label: "Kleinunternehmer", beschreibung: "Ohne Umsatzsteuer.", gesperrt: "Nur mit der Regelung." }] },
    ]);
    expect(html).toContain(
      '<div role="none" class="combobox-option gesperrt"><div id="l-0" role="option" tabindex="-1" aria-selected="false" aria-disabled="true" aria-describedby="l-0-beschreibung l-0-grund" class="optionsliste-name"><span>Kleinunternehmer</span></div>',
    );
    expect(html).toContain('<span id="l-0-beschreibung" class="optionsliste-beschreibung">Ohne Umsatzsteuer.</span>');
    expect(html).toContain('<span id="l-0-grund" class="optionsliste-grund"><span class="optionsliste-grund-symbol"><svg data-icon="info"');
    expect(html).toContain('<span><span class="visually-hidden">Hinweis: </span>Nur mit der Regelung.</span></span>');
  });

  it("setzt den Haken nur am gewählten Eintrag und nur, wenn die Liste ihn will", () => {
    const gruppen = [
      {
        key: "g",
        eintraege: [
          { key: "a", label: "A", gewaehlt: true },
          { key: "b", label: "B" },
        ],
      },
    ];
    expect(render(gruppen).match(/optionsliste-haken/g)).toBeNull();
    expect(render(gruppen, { haken: true }).match(/optionsliste-haken"/g)).toHaveLength(1);
  });

  it("zeichnet einen Eintrag selbst, wenn die Render-Funktion etwas liefert, sonst die Vorgabe", () => {
    const html = render(
      [
        {
          key: "g",
          eintraege: [
            { key: "a", label: "A" },
            { key: "b", label: "B" },
          ],
        },
      ],
      {
        inhalt: (eintrag, { aktiv }) => (eintrag.key === "b" ? createElement("strong", null, `${eintrag.label}${aktiv ? " aktiv" : ""}`) : undefined),
      },
    );
    expect(html).toContain("<span>A</span>");
    expect(html).toContain("<strong>B aktiv</strong>");
  });

  it("stellt die Aktionen als Gruppe „Aktionen“ neben die Liste, nicht als Option, und zählt ihre Zeilen nach den Optionen", () => {
    const html = render([{ key: "g", eintraege: [{ key: "a", label: "A" }] }], {
      aktionen: [{ key: "neu", label: "Neuen Kunden anlegen", icon: "plus", run: () => {} }],
    });
    expect(html).toMatch(
      /<\/div><\/div><div id="l-aktionen" role="group" aria-label="Aktionen" class="optionsliste-fuss"><button id="l-1" type="button" tabindex="-1" class="combobox-option optionsliste-aktion active"><svg data-icon="plus"/,
    );
    expect(html).toContain("<span>Neuen Kunden anlegen</span></button></div>");
    expect(html.match(/role="option"/g)).toHaveLength(1);
  });

  it("zeigt den Fokusring am aktiven Eintrag nur, wenn die Tastatur ihn angesteuert hat", () => {
    const gruppen = [{ key: "g", eintraege: [{ key: "a", label: "A" }] }];
    expect(render(gruppen)).not.toContain("optionsliste-tastatur");
    expect(render(gruppen, { tastatur: true })).toMatch(/class="combobox-popup[^"]*\boptionsliste-tastatur\b/);
  });

  it("zeigt statt einer leeren Liste den Hinweis", () => {
    const html = render([{ key: "g", eintraege: [] }], { leer: createElement("p", null, "Keine Treffer") });
    expect(html).not.toContain('role="listbox"');
    expect(html).toContain("<p>Keine Treffer</p>");
  });

  it("zeichnet mit stueck nur das erste Stück und nennt die Stelle jeder Option in ihrer Gruppe", () => {
    const eintraege = (n: number, praefix: string) => Array.from({ length: n }, (_, i) => ({ key: `${praefix}${i}`, label: `${praefix} ${i}` }));
    const gruppen = [
      { key: "zuletzt", titel: "Zuletzt verwendet", eintraege: eintraege(2, "z") },
      { key: "alle", titel: "Alle Kunden, A bis Z", eintraege: eintraege(10, "a") },
      { key: "rest", titel: "Weitere", eintraege: eintraege(3, "r") },
    ];
    const html = render(gruppen, { stueck: 4, aktiv: 0 });
    expect(html.match(/role="option"/g)).toHaveLength(4);
    expect(html).toContain('id="l-0" role="option" tabindex="-1" aria-selected="false" aria-posinset="1" aria-setsize="2"');
    expect(html).toContain('id="l-3" role="option" tabindex="-1" aria-selected="false" aria-posinset="2" aria-setsize="10"');
    expect(html).not.toContain("Weitere");
  });

  it("zeichnet mit stueck bis zur aktiven Option, auch weit unten; die Aktionen behalten ihre Zeile nach allen Optionen", () => {
    const eintraege = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: `Kunde ${i}` }));
    const html = render([{ key: "g", eintraege }], {
      stueck: 5,
      aktiv: 17,
      aktionen: [{ key: "neu", label: "Neuen Kunden anlegen", icon: "plus", run: () => {} }],
    });
    expect(html.match(/role="option"/g)).toHaveLength(18);
    expect(html).toContain('id="l-17" role="option"');
    expect(html).toContain('id="l-30" type="button"');
  });

  it("zeichnet ohne stueck alles und ohne Stellenangabe", () => {
    const eintraege = Array.from({ length: 60 }, (_, i) => ({ key: `k${i}`, label: `Kunde ${i}` }));
    const html = render([{ key: "g", eintraege }]);
    expect(html.match(/role="option"/g)).toHaveLength(60);
    expect(html).not.toContain("aria-setsize");
  });
});
