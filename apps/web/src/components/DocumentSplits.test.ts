import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { aufhebenHindernis, DocumentSplits, parseSplitRows, privatanteilZeilenFehler, splitRow, type SplitRowState } from "./DocumentSplits.tsx";
import { kategorieWahl, SplitZeile } from "./DocumentSplitsZeile.tsx";

describe("Aufteilung im Belegformular (#1975)", () => {
  it("eine Zeile aus Auslesung oder E-Rechnung behält beim Speichern ihre Beschreibung", () => {
    // Die Beschreibung steht nicht im Formular; ohne sie zu tragen, löschte das erste Speichern sie an jeder Position
    const zeilen = [splitRow("telefon", 1900, "33,60", "", "Internet"), splitRow("telefon", 1900, "8,53", "", "Telefon")];
    expect(parseSplitRows(zeilen)?.map((z) => z.description)).toEqual(["Internet", "Telefon"]);
  });

  it("eine neue Zeile hat keine Beschreibung", () => {
    expect(parseSplitRows([splitRow("buero", 700, "10,00")])?.map((z) => z.description)).toEqual([""]);
  });

  it("eine gespeicherte Entnahme behält beim Speichern ihre Steuer, solange Satz und Netto bleiben (#1975)", () => {
    // 25 % von 11,92 € brutto: 2,98 € Entnahme mit 0,48 € Steuer (Anteil an der Steuer). Nach Netto verteilt wären es
    // 1,90 € × 2,50 / 10,02 = 0,47 €; ohne die Steuer verschöbe das bloße Speichern die Vorsteuer um einen Cent
    const satz = [{ taxRate: 1900, tax: 190 }];
    const telefon = splitRow("telefon", 1900, "7,52", "", "Telefon", 142, 190);
    const entnahme = splitRow("privatentnahme", 1900, "2,50", "", "", 48, 190);
    expect(parseSplitRows([telefon, entnahme], satz)?.map((z) => z.tax)).toEqual([null, 48]);
    // Geändertes Netto oder anderer Satz: Haben verteilt die Steuer wieder nach Netto
    expect(parseSplitRows([telefon, { ...entnahme, net: "2,60" }], satz)?.[1]?.tax).toBeNull();
    expect(parseSplitRows([telefon, { ...entnahme, taxRate: 700 }], satz)?.[1]?.tax).toBeNull();
    expect(parseSplitRows([telefon, { ...entnahme, category: "telefon" }], satz)?.[1]?.tax).toBeNull();
  });

  it("dasselbe Netto in anderer Schreibweise behält die Steuer der Entnahme (#1975)", () => {
    const entnahme = splitRow("privatentnahme", 1900, "2,50", "", "", 48, 190);
    const satz = [{ taxRate: 1900, tax: 190 }];
    expect(parseSplitRows([splitRow("telefon", 1900, "7,52"), { ...entnahme, net: "2,5" }], satz)?.[1]?.tax).toBe(48);
    expect(parseSplitRows([splitRow("telefon", 1900, "7,52"), { ...entnahme, net: " 2,50 " }], satz)?.[1]?.tax).toBe(48);
  });

  it("die Steuer der Entnahme folgt einer korrigierten Steuer des Satzes (#1975)", () => {
    // Telefon 29,40 € + 5,59 €, 40 % privat: Entnahme 11,76 € mit 2,24 €. Wird die Steuer des Satzes auf 6,00 €
    // korrigiert, darf die Entnahme nicht bei 2,24 € bleiben; sonst landete der ganze Unterschied in der Vorsteuer
    const telefon = splitRow("telefon", 1900, "17,64", "", "", 335, 559);
    const entnahme = splitRow("privatentnahme", 1900, "11,76", "", "", 224, 559);
    expect(parseSplitRows([telefon, entnahme], [{ taxRate: 1900, tax: 600 }])?.[1]?.tax).toBeNull();
    // Ohne die Beträge des Belegs geht keine feste Steuer mit
    expect(parseSplitRows([telefon, entnahme])?.[1]?.tax).toBeNull();
  });
});

describe("Entfernen in der Aufteilung (#2199)", () => {
  const html = (zeilen: number) =>
    renderToStaticMarkup(
      createElement(DocumentSplits, {
        rows: Array.from({ length: zeilen }, () => splitRow("buero", 1900, "10,00")),
        amounts: [{ taxRate: 1900, net: 1000 * zeilen, tax: 190 * zeilen }],
        categories: [{ value: "buero", label: "Bürobedarf" }],
        disabled: false,
        onChange: () => undefined,
        onDissolve: () => undefined,
      }),
    );
  const knoepfe = (markup: string) => markup.match(/aria-label="Zeile \d+ der Aufteilung entfernen"/g) ?? [];

  it("fehlt an den zwei Zeilen, die eine Aufteilung braucht, statt gesperrt dazustehen", () => {
    expect(knoepfe(html(2))).toEqual([]);
  });

  it("steht ab der dritten Zeile an jeder Zeile", () => {
    expect(knoepfe(html(3))).toHaveLength(3);
    expect(html(3)).not.toMatch(/<button[^>]*disabled[^>]*Aufteilung entfernen/);
  });
});

describe("+ Zeile bei der Höchstzahl (#2233)", () => {
  const html = (zeilen: number) =>
    renderToStaticMarkup(
      createElement(DocumentSplits, {
        rows: Array.from({ length: zeilen }, () => splitRow("buero", 1900, "1,00")),
        amounts: [{ taxRate: 1900, net: 100 * zeilen, tax: 19 * zeilen }],
        categories: [{ value: "buero", label: "Bürobedarf" }],
        disabled: false,
        onChange: () => undefined,
        onDissolve: () => undefined,
      }),
    );

  it("bei 50 Zeilen fehlt der Knopf, an seiner Stelle steht die Grenze", () => {
    expect(html(50)).not.toContain(">+ Zeile</button>");
    expect(html(50)).toContain(">Höchstens 50 Zeilen.</p>");
  });

  it("darunter steht der Knopf, ohne den Satz", () => {
    expect(html(49)).toContain(">+ Zeile</button>");
    expect(html(49)).not.toContain("Höchstens 50 Zeilen.");
  });
});

describe("Vorschau der Aufteilung mit gespeicherter Entnahme (#1975)", () => {
  it("zeigt die Steuer, die beim Speichern mitgeht, nicht die nach Netto", () => {
    // 25 % von 11,92 €: Entnahme 2,50 € mit 0,48 €; nach Netto verteilt wären es 0,47 €
    const html = renderToStaticMarkup(
      createElement(DocumentSplits, {
        rows: [splitRow("telefon", 1900, "7,52", "", "", 142, 190), splitRow("privatentnahme", 1900, "2,50", "", "", 48, 190)],
        amounts: [{ taxRate: 1900, net: 1_002, tax: 190 }],
        categories: [
          { value: "telefon", label: "Telefon" },
          { value: "privatentnahme", label: "Privatentnahme" },
        ],
        disabled: false,
        onChange: () => undefined,
        onDissolve: () => undefined,
      }),
    );
    expect(html).toContain("0,48");
    expect(html).not.toContain("0,47");
  });
});

describe("Privatanteil je Aufteilungszeile (#2274)", () => {
  const markup = (zeilen: SplitRowState[], privateShares: Partial<Record<string, number>> = {}) =>
    renderToStaticMarkup(
      createElement(DocumentSplits, {
        rows: zeilen,
        amounts: [{ taxRate: 1900, net: 4_213, tax: 801 }],
        categories: [
          { value: "telefon", label: "Telefon" },
          { value: "internet", label: "Internet" },
        ],
        privateShares,
        disabled: false,
        onChange: () => undefined,
        onDissolve: () => undefined,
      }),
    );

  it("zeigt die Vorgabe der Firmendaten vor und rechnet sie an der Zeile vor", () => {
    const html = markup([splitRow("telefon", 1900, "8,52"), splitRow("internet", 1900, "33,61")], { telefon: 40, internet: 25 });
    expect(html).toContain("Privatanteil Zeile 1");
    expect(html).toContain("Privatanteil Zeile 2");
    expect(html).toContain('placeholder="40 %"');
    expect(html).toContain('placeholder="25 %"');
    // Telefon: 40 % von 8,52 € sind 3,41 € privat und 5,11 € betrieblich
    expect(html).toContain("40 % = 3,41");
    expect(html).toContain("5,11");
    // Die Vorschau verteilt die Steuer über die abgespaltene Liste: 0,97 € und 4,79 € betrieblich statt 1,62 € und 6,39 €
    expect(html).toContain("0,97");
    expect(html).toContain("4,79");
  });

  it("rechnet einen geänderten Wert in der Vorschau mit", () => {
    const html = markup([splitRow("telefon", 1900, "8,52", "", "", null, null, "10"), splitRow("internet", 1900, "33,61", "", "", null, null, "25")]);
    expect(html).toContain("10 % = 0,85");
    expect(html).toContain("7,67");
    expect(html).toContain("1,46");
  });

  it("trägt den Privatanteil beim Speichern mit und weist 100 % am Feld ab", () => {
    expect(parseSplitRows([splitRow("telefon", 1900, "8,52", "", "", null, null, "40")])).toEqual([
      { category: "telefon", taxRate: 1900, net: 852, ownAccountId: null, description: "", tax: null, privateShare: 40 },
    ]);
    expect(parseSplitRows([splitRow("telefon", 1900, "8,52", "", "", null, null, "100")])).toBeNull();
    expect(privatanteilZeilenFehler("100")).toMatch(/0 bis 99/);
    expect(privatanteilZeilenFehler("40")).toBeNull();
  });

  it("weist das Aufheben ab, solange eine Zeile einen Anteil trägt", () => {
    expect(
      aufhebenHindernis([splitRow("telefon", 1900, "8,52", "", "", null, null, "40"), splitRow("internet", 1900, "33,61", "", "", null, null, "25")]),
    ).toBe(
      "Aufheben geht erst, wenn der Privatanteil weg ist: die Zeilen 1 (40 %) und 2 (25 %) tragen eine Entnahme. Setz ihn dort auf 0 %, sonst ginge sie verloren.",
    );
    expect(aufhebenHindernis([splitRow("telefon", 1900, "8,52", "", "", null, null, "40"), splitRow("internet", 1900, "33,61")])).toMatch(
      /^Aufheben geht erst.*Zeile 1 \(40 %\) trägt/,
    );
    expect(aufhebenHindernis([splitRow("telefon", 1900, "8,52", "", "", null, null, "0"), splitRow("internet", 1900, "33,61")])).toBeNull();
  });
});

describe("Vorschau je für sich gerundeter Belege in der Zeile (#1975, #2345)", () => {
  const markup = (jeFuerSich: boolean) =>
    renderToStaticMarkup(
      createElement(DocumentSplits, {
        rows: [splitRow("telefon", 1900, "10,02", "", "", null, null, "25")],
        amounts: [{ taxRate: 1900, net: 1_002, tax: 190 }],
        categories: [{ value: "telefon", label: "Telefon" }],
        jeFuerSich,
        disabled: true,
        onChange: () => undefined,
        onDissolve: () => undefined,
      }),
    );

  it("zeigt am festgeschriebenen Beleg aus Migration 0352 den gebuchten Betrag: 2,51 € privat, 7,51 € betrieblich", () => {
    // 25 % von 10,02 € netto und 1,90 € Steuer, je für sich gerundet: 2,51 € + 0,48 € = 2,99 € Entnahme. Vom Brutto wären
    // es 2,50 € netto + 0,48 € = 2,98 €; die Zeile zeigt das Netto des privaten Teils
    const html = markup(true);
    expect(html).toContain("25 % = 2,51");
    expect(html).toContain("7,51");
  });

  it("rechnet ohne den Zustand vom Brutto, wie beim Speichern (#2303)", () => {
    const html = markup(false);
    expect(html).toContain("25 % = 2,50");
    expect(html).toContain("7,52");
  });
});

describe("Vorgabe als Platzhalter, nicht als Wert (#2274)", () => {
  const markup = (zeilen: SplitRowState[], privateShares: Partial<Record<string, number>> = {}) =>
    renderToStaticMarkup(
      createElement(DocumentSplits, {
        rows: zeilen,
        amounts: [{ taxRate: 1900, net: 4_213, tax: 801 }],
        categories: [
          { value: "telefon", label: "Telefon" },
          { value: "internet", label: "Internet" },
          { value: "buero", label: "Bürobedarf" },
        ],
        privateShares,
        disabled: false,
        onChange: () => undefined,
        onDissolve: () => undefined,
      }),
    );
  /** Das eine Eingabefeld, dessen grauer Platzhalter diese Vorgabe zeigt */
  const feld = (html: string, vorgabe: string) => {
    const treffer = [...html.matchAll(/<input[^>]*>/g)].map((treffer) => treffer[0]).filter((tag) => tag.includes(`placeholder="${vorgabe} %"`));
    expect(treffer).toHaveLength(1);
    return treffer[0]!;
  };

  it("schreibt beim Wählen der Kategorie keinen Privatanteil ins Feld", () => {
    // Der Vorschlag der Firmendaten steht als Platzhalter am Feld; als Wert eingetragen überschriebe er eine eingetragene 0
    expect(kategorieWahl("telefon", splitRow("", 1900, "8,52"), [])).not.toHaveProperty("privateShare");
    // Ohne Vorgabe darf die Wahl keine 0 eintragen: 0 heißt „voll betrieblich“ und ist eine Aussage des Nutzers
    expect(kategorieWahl("buero", splitRow("", 1900, "8,52"), [])).not.toHaveProperty("privateShare");
    // Und eine eingetragene 0 bleibt beim Wechsel der Kategorie stehen
    expect(kategorieWahl("internet", splitRow("telefon", 1900, "8,52", "", "", null, null, "0"), [])).not.toHaveProperty("privateShare");
  });

  it("zeigt die Vorgabe grau am leeren Feld, darunter die Vorschau", () => {
    const html = markup([splitRow("telefon", 1900, "8,52"), splitRow("internet", 1900, "33,61")], { telefon: 40, internet: 25 });
    expect(feld(html, "40")).toContain('value=""');
    expect(feld(html, "25")).toContain('value=""');
    expect(html).toContain("40 % = 3,41");
    expect(feld(html, "40")).toContain("aria-describedby");
  });

  it("ohne Vorgabe steht keine 0 als Platzhalter am Feld", () => {
    const html = markup([splitRow("buero", 1900, "10,00")], { telefon: 40 });
    expect(html).not.toContain('placeholder="0 %"');
    expect(html).toContain("voll betrieblich");
  });

  it("lässt eine eingetragene 0 als Wert stehen", () => {
    const html = markup([splitRow("telefon", 1900, "8,52", "", "", null, null, "0")], { telefon: 40 });
    expect(feld(html, "40")).toContain('value="0"');
    expect(html).toContain("voll betrieblich");
  });

  it("setzt den Privatanteil in eine eigene Neben-Zeile unter die Zeile", () => {
    const html = markup([splitRow("telefon", 1900, "8,52", "", "", null, null, "10")], { telefon: 40 });
    const neben = html.indexOf('class="document-split-nebenzeile"');
    // Nach Kategorie, Satz und Netto der Hauptzeile, und sie trägt den Privatanteil mit seiner Vorschau
    expect(neben).toBeGreaterThan(html.indexOf("Netto"));
    expect(html.slice(neben)).toContain("Privatanteil Zeile 1");
    expect(html.slice(neben)).toContain("10 % = ");
    // Die Hauptzeile trägt das Feld nicht mehr zwischen Netto und dem Entfernen
    expect(html.indexOf("Privatanteil Zeile 1")).toBeGreaterThan(html.indexOf("Netto"));
  });

  it("meldet einen ungültigen Privatanteil in der Neben-Zeile", () => {
    const html = renderToStaticMarkup(
      createElement(SplitZeile, {
        row: splitRow("telefon", 1900, "8,52", "", "", null, null, "100"),
        index: 0,
        categories: [{ value: "telefon", label: "Telefon" }],
        ownAccounts: [],
        tax: 162,
        vorschau: { vorgabe: 40, anteil: null, privat: 0, betrieblich: null, steuer: null },
        taxLabel: "Vorsteuer",
        error: () => "Trag eine ganze Zahl von 0 bis 99 ein.",
        update: () => undefined,
        remove: null,
      }),
    );
    expect(html).toContain("Trag eine ganze Zahl von 0 bis 99 ein.");
    expect(html).toContain('value="100"');
  });
});
