import { describe, expect, it } from "vitest";
import { betragszeileAusVorlage } from "./betragszeile.ts";
import { vorlagenBetraege } from "./dauerbeleg.ts";

/* Beträge einer Dauerbeleg-Vorlage beim Speichern (#1975): Was das Formular schickt, entscheidet, welche Positionen der
 * nächste Beleg bucht. Telefon 30,00 € + 5,70 € und eine Privatentnahme 10,00 € + 1,90 € je Monat. */

const zeilen = [
  { taxRate: 1900 as const, net: 3_000, tax: 570 },
  { taxRate: 1900 as const, net: 1_000, tax: 190 },
];

describe("Beträge einer Dauerbeleg-Vorlage beim Speichern (#1975)", () => {
  it("beim Anlegen bekommt jede Zeile die gewählte Kategorie", () => {
    const gespeichert = vorlagenBetraege(zeilen, [{}, {}], { gewaehlt: "telefon", geladen: "sonstiges" });
    expect(gespeichert.map((a) => a.category)).toEqual(["telefon", "telefon"]);
  });

  it("Kategorie gewechselt: Zeilen mit der geladenen Kategorie ziehen mit, die Entnahme bleibt", () => {
    const gespeichert = vorlagenBetraege(
      zeilen,
      [
        { category: "telefon", description: "Telefon betrieblich" },
        { category: "privatentnahme", description: "25 % privat" },
      ],
      { gewaehlt: "internet", geladen: "telefon" },
    );
    expect(gespeichert.map((a) => a.category)).toEqual(["internet", "privatentnahme"]);
    expect(gespeichert.map((a) => a.description)).toEqual(["Telefon betrieblich", "25 % privat"]);
  });

  it("ohne Wechsel bleibt die Zeilenkategorie, wie sie geladen wurde", () => {
    const gespeichert = vorlagenBetraege(zeilen, [{ category: "telefon" }, { category: "privatentnahme" }], {
      gewaehlt: "telefon",
      geladen: "telefon",
    });
    expect(gespeichert.map((a) => a.category)).toEqual(["telefon", "privatentnahme"]);
  });

  it("eine Zeile ohne eigene Kategorie bekommt die gewählte Kategorie; Netto, Steuer und Satz gehen unverändert durch", () => {
    const gespeichert = vorlagenBetraege(zeilen, [{}, {}], { gewaehlt: "internet", geladen: "telefon" });
    expect(gespeichert.map((a) => a.category)).toEqual(["internet", "internet"]);
    expect(gespeichert.map((a) => [a.taxRate, a.net, a.tax])).toEqual([
      [1900, 3_000, 570],
      [1900, 1_000, 190],
    ]);
  });
});

describe("Neue Zeile in einer Vorlage mit Positionen (#1975)", () => {
  it("bekommt die Kategorie der Vorlage", () => {
    // Bestehende Vorlage mit Positionen, im Formular kommt eine Satzzeile dazu („+ Steuersatz“): Sie hat noch keine
    // eigene Kategorie
    const betraege = [
      { taxRate: 1900 as const, net: 1_000, tax: 190 },
      { taxRate: 700 as const, net: 500, tax: 35 },
    ];
    const zeilenEingabe = [{ category: "telefon" as const, description: "" }, { description: "" }];
    const gespeichert = vorlagenBetraege(betraege, zeilenEingabe, { gewaehlt: "telefon", geladen: "telefon" });
    expect(gespeichert.map((z) => z.category)).toEqual(["telefon", "telefon"]);
  });
});

describe("Vorlage mit Positionen laden und unverändert speichern (#1975)", () => {
  it("behält Kategorie und Beschreibung jeder Zeile, auch die der Entnahme", () => {
    // So lädt das Formular eine gespeicherte Vorlage (betragszeileAusVorlage) und schickt sie ohne Änderung zurück.
    // Fiele die Kategorie beim Laden weg, bekäme die Entnahme die Kategorie der Vorlage und würde betrieblich gebucht.
    const gespeichert = [
      { taxRate: 1900 as const, net: 3_000, tax: 570, category: "telefon", description: "Telefon betrieblich" },
      { taxRate: 1900 as const, net: 1_000, tax: 190, category: "privatentnahme", description: "25 % privat" },
    ];
    const formular = gespeichert.map((a, i) => betragszeileAusVorlage(i, a, true));
    const wieder = vorlagenBetraege(gespeichert, formular, { gewaehlt: "telefon", geladen: "telefon" });
    expect(wieder.map((a) => [a.category, a.description])).toEqual([
      ["telefon", "Telefon betrieblich"],
      ["privatentnahme", "25 % privat"],
    ]);
  });
});

describe("Schlüssel und Verweis der Entnahme beim Speichern (#1975)", () => {
  const a = "0b7c6a43-4a43-4f0e-9a26-3a3c1f5b2a01";
  const b = "0b7c6a43-4a43-4f0e-9a26-3a3c1f5b2a02";

  it("gehen unverändert mit, auch wenn die Zeilen anders stehen", () => {
    const gespeichert = vorlagenBetraege(
      [zeilen[1]!, zeilen[0]!],
      [
        { category: "privatentnahme", zeilenKey: b, parentKey: a },
        { category: "telefon", zeilenKey: a },
      ],
      { gewaehlt: "telefon", geladen: "telefon" },
    );
    expect(gespeichert.map((z) => [z.key, z.parentKey])).toEqual([
      [b, a],
      [a, undefined],
    ]);
  });

  it("ein Verweis, der nicht mehr passt, fällt weg: Zeile entfernt, anderer Satz", () => {
    const ohneZeile = vorlagenBetraege([zeilen[1]!], [{ category: "privatentnahme", zeilenKey: b, parentKey: a }], { gewaehlt: "telefon", geladen: "telefon" });
    expect(ohneZeile[0]).not.toHaveProperty("parentKey");
    const andererSatz = vorlagenBetraege(
      [zeilen[0]!, { ...zeilen[1]!, taxRate: 700 as const }],
      [
        { category: "telefon", zeilenKey: a },
        { category: "privatentnahme", zeilenKey: b, parentKey: a },
      ],
      { gewaehlt: "telefon", geladen: "telefon" },
    );
    expect(andererSatz[1]).not.toHaveProperty("parentKey");
  });

  it("überstehen Laden und unverändertes Speichern im Formular", () => {
    const geladen = [
      { taxRate: 1900 as const, net: 3_000, tax: 570, category: "telefon", key: a },
      { taxRate: 1900 as const, net: 1_000, tax: 190, category: "privatentnahme", key: b, parentKey: a },
    ];
    const formular = geladen.map((z, i) => betragszeileAusVorlage(i + 1, z, true));
    const wieder = vorlagenBetraege(geladen, formular, { gewaehlt: "telefon", geladen: "telefon" });
    expect(wieder.map((z) => [z.key, z.parentKey])).toEqual([
      [a, undefined],
      [b, a],
    ]);
  });
});
