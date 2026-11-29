import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImBlatt, OptionsBlatt } from "./OptionsBlatt.tsx";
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
});

describe("Optionsliste im Blatt am Handy", () => {
  const gruppen: OptionsGruppe[] = [
    {
      key: "g",
      eintraege: [
        { key: "a", label: "Regulär", gewaehlt: true },
        { key: "b", label: "EU" },
      ],
    },
  ];

  it("misst im Blatt keine Lage am Feld und nimmt mit `steuerung` selbst den Fokus", () => {
    const html = renderToStaticMarkup(
      createElement(
        ImBlatt.Provider,
        { value: true },
        createElement(Optionsliste, {
          id: "l",
          label: "Umsatzsteuer Einträge",
          gruppen,
          aktiv: 1,
          onWaehle: () => {},
          steuerung: { ref: null, onKeyDown: () => {} },
        }),
      ),
    );
    expect(html).toContain('class="combobox-popup im-blatt"');
    expect(html).toContain('<div id="l" role="listbox" aria-label="Umsatzsteuer Einträge" tabindex="0" aria-activedescendant="l-1">');
  });

  it("bleibt ohne `steuerung` eine Liste ohne eigenen Fokus, wie am Desktop", () => {
    const html = render(gruppen);
    expect(html).toContain('<div id="l" role="listbox" aria-label="Umsatzsteuer Einträge">');
    expect(html).not.toContain("im-blatt");
  });

  it("nennt das Blatt nach seinem Titel, dem Feldnamen, mit Griff und Kopf vor der Liste", () => {
    const ref = { current: null };
    const html = renderToStaticMarkup(
      createElement(
        OptionsBlatt,
        {
          id: "b",
          titel: "Kunde",
          mitSuche: true,
          kopf: createElement("input", { "aria-label": "Kunde suchen" }),
          startFokus: ref,
          zurueck: ref,
          onSchliessen: () => {},
        },
        createElement(Optionsliste, { id: "l", label: "Treffer", gruppen, aktiv: -1, onWaehle: () => {} }),
      ),
    );
    const titel = /<h2 id="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`<dialog id="b" class="optionsblatt mit-suche" aria-labelledby="${titel}">`);
    expect(html).toMatch(
      /<div class="optionsblatt-kopf"><div class="sheet-grip" aria-hidden="true"[^>]*><\/div><h2 [^>]*>Kunde<\/h2><input aria-label="Kunde suchen"\/><\/div><div class="combobox-popup im-blatt"/,
    );
  });
});

describe("OptionsBlatt mit eigenem Inhalt", () => {
  it("trägt eigenen Inhalt und eine Fußzeile, etwa „Fertig“ für eine Wahl, die offen bleibt", () => {
    const ref = { current: null };
    const html = renderToStaticMarkup(
      createElement(
        OptionsBlatt,
        {
          id: "b",
          titel: "Darstellung",
          startFokus: ref,
          zurueck: ref,
          onSchliessen: () => {},
          fuss: createElement("button", { type: "button", className: "btn" }, "Fertig"),
        },
        createElement("div", { className: "optionsblatt-inhalt" }, "Modus und Farbe"),
      ),
    );
    expect(html).toContain(
      '<div class="optionsblatt-inhalt">Modus und Farbe</div><div class="optionsblatt-fuss"><button type="button" class="btn">Fertig</button></div></dialog>',
    );
  });
});

describe("OptionsBlatt: Ton und Schließen", () => {
  const ref = { current: null };

  it("übernimmt per Klasse den Ton der Navigation; ohne `fuss` steht „Schließen“ für Screenreader am Ende", () => {
    const html = renderToStaticMarkup(
      createElement(OptionsBlatt, { id: "b", titel: "Darstellung", className: "nav-ton", startFokus: ref, zurueck: ref, onSchliessen: () => {} }),
    );
    expect(html).toContain('<dialog id="b" class="optionsblatt nav-ton"');
    expect(html).toMatch(/<button type="button" class="btn optionsblatt-schliessen">Schließen<\/button><\/dialog>$/);
  });

  it("braucht mit „Fertig“ in `fuss` keinen versteckten Knopf „Schließen“", () => {
    const fertig = createElement("button", { type: "button", className: "btn" }, "Fertig");
    const html = renderToStaticMarkup(
      createElement(OptionsBlatt, { id: "b", titel: "Darstellung", fuss: fertig, startFokus: ref, zurueck: ref, onSchliessen: () => {} }),
    );
    expect(html).not.toContain("optionsblatt-schliessen");
  });
});
