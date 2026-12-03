import { describe, expect, it } from "vitest";
import { aenderePositionen, neuePosition, neuePositionenWieVorige, positionenFuerSpeichern, saetzeDerPositionen } from "./-beleg-positionen.ts";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { anteilFehler, entnahme, entnahmenJeSatz, neuerAnteil, prozentWert } from "./-beleg-privatanteil.ts";

// Privatanteil als Unterzeile „davon privat“ (#1975, #2274), Rundung nach B2 (docs/adr/privatanteil-rundung.md)

const telefon = { category: "telefon", ownAccountId: null, description: "Tarif Business M", taxRate: 1900, net: 2_940, tax: 559, originalNet: null };
const internet = { category: "internet", ownAccountId: null, description: "Datenoption 10 GB", taxRate: 1900, net: 832, tax: 158, originalNet: null };
// So speichert Haben Telefon 34,99 € mit 40 % privat: 17,64 € + 3,35 € betrieblich, 11,76 € + 2,24 € Entnahme
const telefonBetrieblich = { ...telefon, net: 1_764, tax: 335 };
const telefonEntnahme = {
  category: "privatentnahme",
  ownAccountId: null,
  description: "",
  taxRate: 1900,
  net: 1_176,
  tax: 224,
  originalNet: null,
  parentId: 1,
};

describe("Privatanteil als Unterzeile (#1975)", () => {
  it("34,99 € zu 40 %: 14,00 € privat, die Summen bleiben die des Belegs", () => {
    const [position] = positionenAusDetail([telefon], [], false, "brutto");
    const anteil = neuerAnteil(position!.key, 99, "40");
    expect(entnahme(position!, anteil, "brutto")).toEqual({ net: 1_176, tax: 224 });
    // Die Position trägt ihr ganzes Brutto; die Unterzeile zählt in den Summen nicht ein zweites Mal
    expect(saetzeDerPositionen([position!, anteil], {}, "brutto")).toEqual([{ taxRate: 1900, net: 2_940, tax: 559, berechnet: 559 }]);
    expect(entnahmenJeSatz([position!, anteil], "brutto", () => true)).toEqual(new Map([[1900, { net: 1_176, tax: 224 }]]));
  });

  it("lädt eine gespeicherte Entnahme als Unterzeile mit Prozentsatz, die Position mit ihrem ganzen Brutto", () => {
    const p = positionenAusDetail([telefonBetrieblich, telefonEntnahme, internet], [], false, "brutto");
    expect(p.map((x) => [x.category, x.betrag, x.net, x.prozent, x.parentKey === p[0]!.key])).toEqual([
      ["telefon", "34,99", 2_940, "", false],
      ["privatentnahme", "", 0, "40", true],
      ["internet", "9,90", 832, "", false],
    ]);
    // Unverändert gespeichert geht genau das wieder hin
    expect(positionenFuerSpeichern(p, "brutto").map((x) => [x.category, x.net, x.tax, x.parentId])).toEqual([
      ["telefon", 1_764, null, null],
      ["privatentnahme", 1_176, 224, 1],
      ["internet", 832, null, null],
    ]);
  });

  it("eine Entnahme, die kein ganzer Prozentsatz ist, behält ihren Betrag bei leerem Feld", () => {
    // 13,99 € (alte Netto-Rundung) ergibt nach B2 keinen ganzen Prozentsatz
    const p = positionenAusDetail(
      [
        { ...telefon, net: 1_764, tax: 336 },
        { ...telefonEntnahme, tax: 223 },
      ],
      [],
      false,
      "brutto",
    );
    expect(p[1]).toMatchObject({ prozent: "", fest: { net: 1_176, tax: 223 } });
    expect(anteilFehler(p[0], p[1]!, "brutto")).toBeNull();
    expect(positionenFuerSpeichern(p, "brutto").map((x) => [x.net, x.tax])).toEqual([
      [1_764, null],
      [1_176, 223],
    ]);
  });

  it("lässt eine Entnahme ohne Verweis als eigene Position stehen, auch wenn sich ein Prozentsatz ergäbe (Review #2467)", () => {
    // Eine bewusst ganz private Position und eine Entnahme aus der Auslesung vor dem Verweis sehen gleich aus; verteilt
    // Haben sie, wird aus Bürobedarf 50 € und Privatentnahme 50 € „Bürobedarf, davon privat 50 %“
    const p = positionenAusDetail(
      [
        { category: "software", ownAccountId: null, description: "A", taxRate: 0, net: 1_000, tax: 0, originalNet: null },
        { category: "buero", ownAccountId: null, description: "B", taxRate: 0, net: 3_000, tax: 0, originalNet: null },
        { category: "privatentnahme", ownAccountId: null, description: "", taxRate: 0, net: 1_000, tax: 0, originalNet: null },
      ],
      [],
      false,
      "netto",
    );
    expect(p.map((x) => [x.category, x.net, x.parentKey])).toEqual([
      ["software", 1_000, null],
      ["buero", 3_000, null],
      ["privatentnahme", 1_000, null],
    ]);
    // Neben einer Position mit „davon privat“ ebenso: Die eigene Entnahme geht nicht in deren Anteil auf (Codex #2467)
    const daneben = positionenAusDetail(
      [telefonBetrieblich, telefonEntnahme, { ...telefonEntnahme, net: 2_000, tax: 380, parentId: null }],
      [],
      false,
      "brutto",
    );
    expect(daneben.map((x) => [x.category, x.net, x.parentKey === null])).toEqual([
      ["telefon", 2_940, true],
      ["privatentnahme", 0, false],
      ["privatentnahme", 2_000, true],
    ]);
  });

  it("rechnet neu, sobald sich Prozentsatz, Betrag oder Satz ändern", () => {
    const p = positionenAusDetail([telefonBetrieblich, telefonEntnahme], [], false, "brutto");
    const anteilKey = p[1]!.key;
    const prozent = aenderePositionen(p, anteilKey, { prozent: "50" }, "brutto");
    expect(prozent[1]!.fest).toBeNull();
    expect(entnahme(prozent[0]!, prozent[1]!, "brutto")).toEqual({ net: 1_470, tax: 280 });
    const betrag = aenderePositionen(p, p[0]!.key, { betrag: "45,90" }, "brutto");
    expect(betrag[1]!.fest).toBeNull();
    expect(entnahme(betrag[0]!, betrag[1]!, "brutto")).toEqual({ net: 1_543, tax: 293 });
    // Die Beschreibung ändert nichts am Betrag: die gespeicherte Entnahme bleibt
    expect(aenderePositionen(p, p[0]!.key, { description: "Tarif" }, "brutto")[1]!.fest).toEqual({ net: 1_176, tax: 224 });
  });

  it("„Position hinzufügen“ übernimmt Kategorie und Privatanteil der vorigen Position, nicht deren Entnahme (#2275)", () => {
    const [position] = positionenAusDetail([telefon], [], false, "brutto");
    const liste = [position!, neuerAnteil(position!.key, 99, "40")];
    const [neu, anteil] = neuePositionenWieVorige(liste, 1900);
    expect(neu).toMatchObject({ category: "telefon", betrag: "", parentKey: null });
    expect(anteil).toMatchObject({ category: "privatentnahme", parentKey: neu!.key, prozent: "40" });
    // Ohne Privatanteil der vorigen nur die Position
    expect(neuePositionenWieVorige([position!], 1900)).toHaveLength(1);
    expect(neuePositionenWieVorige([], 1900)).toEqual([expect.objectContaining({ category: "" })]);
  });

  it("meldet einen ungültigen Prozentsatz, gerundete 0 Cent und einen Privatanteil an einer Anlage", () => {
    const [position] = positionenAusDetail([telefon], [], false, "brutto");
    expect(prozentWert("40")).toBe(40);
    expect(prozentWert("40 %")).toBe(40);
    for (const falsch of ["", "0", "100", "150", "12,5", "-5", "x"]) expect(prozentWert(falsch)).toBeNull();
    expect(anteilFehler(position, neuerAnteil(position!.key, 1, "150"), "brutto")).toMatch(/ganzen Prozentsatz von 1 bis 99/);
    // 100 % ist keine Unterzeile, sondern eine Privatentnahme als Position
    expect(anteilFehler(position, neuerAnteil(position!.key, 1, "100"), "brutto")).toMatch(/Kategorie Privatentnahme/);
    expect(anteilFehler(position, neuerAnteil(position!.key, 1, "100 %"), "brutto")).toMatch(/Kategorie Privatentnahme/);
    const cent = { ...neuePosition([], 1900), category: "telefon" as const, betrag: "0,01", net: 1 };
    expect(anteilFehler(cent, neuerAnteil(cent.key, 2, "40"), "brutto")).toMatch(/0 Cent/);
    expect(anteilFehler({ ...position!, category: "anlage" }, neuerAnteil(position!.key, 3, "40"), "brutto")).toMatch(/Anlage/);
    // Ein ungültiger Anteil lässt keine Vorschau der Vorsteuer zu (#1221)
    expect(entnahmenJeSatz([position!, neuerAnteil(position!.key, 4, "150")], "brutto", () => true)).toBeNull();
  });
});

describe("100 % privat ist eine Privatentnahme (#1975)", () => {
  it("ein offener Beleg mit 0,00 € betrieblich und 100 % darunter lädt als eine Position Privatentnahme", () => {
    // So legten Auslesung und frühere Form 100 % an: die Position mit 0, damit die Kategorie bleibt, darunter alles privat
    const gespeichert = [
      { ...telefon, kost1Id: "k1", net: 0, tax: 0 },
      { ...telefonEntnahme, net: 2_940, tax: 559 },
    ];
    const positionen = positionenAusDetail(gespeichert, [], false, "brutto");
    expect(positionen).toHaveLength(1);
    expect(positionen[0]).toMatchObject({
      category: "privatentnahme",
      ownAccountId: "",
      kost1Id: "",
      parentKey: null,
      description: "Tarif Business M",
      net: 2_940,
      betrag: "34,99",
    });
    expect(saetzeDerPositionen(positionen, {}, "brutto")).toEqual([{ taxRate: 1900, net: 2_940, tax: 559, berechnet: 559 }]);
  });

  it("eine Position mit 0,00 € ohne Anteil bleibt, wie sie ist", () => {
    const positionen = positionenAusDetail([{ ...telefon, net: 0, tax: 0 }], [], false, "brutto");
    expect(positionen).toEqual([expect.objectContaining({ category: "telefon", net: 0 })]);
  });
});

// TDD-Review #2467, Delta 5400007ed..84b800251
describe("Review #2467: 100 % privat aus dem Altbestand", () => {
  it("Entnahme ohne Verweis (0352, vor parent_id, Auslesung mit mehreren Zeilen je Satz): keine Position zu 0,00 € bleibt", () => {
    // So stehen offene Belege mit 100 % aus der Migration 0352 und der Auslesung von v0.17.0 (mehrere Zeilen im Satz) in der
    // Datenbank: die betriebliche Zeile mit 0, damit die Kategorie bleibt, die Entnahme ohne Verweis
    const gespeichert = [
      { ...telefon, net: 0, tax: 0 },
      { ...telefonEntnahme, net: 2_940, tax: 559, parentId: null },
    ];
    const positionen = positionenAusDetail(gespeichert, [], false, "brutto");
    expect(positionen.map((p) => [p.category, p.betrag])).toEqual([["privatentnahme", "34,99"]]);
  });
});

describe("Ganz privat bei eingetragener Steuer laut Beleg (Codex #2467)", () => {
  it("behält das Netto der Position, die Belegsumme ändert sich um keinen Cent", () => {
    // 100,00 € netto, laut Beleg 18,99 € Steuer: Die Position zeigt 118,99 €, davon 40 % privat
    const [position] = positionenAusDetail(
      [{ ...telefon, net: 10_000, tax: 1_899 }],
      [{ taxRate: 1900, net: 10_000, tax: 1_899, originalNet: null, originalTax: null }],
      false,
      "brutto",
    );
    const p = [position!, neuerAnteil(position!.key, 50, "40", 1900)];
    const steuer = { 1900: "18,99" };
    const vorher = saetzeDerPositionen(p, steuer, "brutto");
    const ganz = aenderePositionen(p, position!.key, { category: "privatentnahme" }, "brutto", steuer);
    expect(ganz).toHaveLength(1);
    expect(ganz[0]).toMatchObject({ category: "privatentnahme", net: 10_000 });
    expect(saetzeDerPositionen(ganz, steuer, "brutto")).toEqual(vorher);
  });
});
