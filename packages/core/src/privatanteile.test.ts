import { describe, expect, it } from "vitest";
import { PRIVATENTNAHME, type ExpenseCategory } from "./posting.ts";
import { privatanteileDerZeilen, privatanteilInProzent } from "./privatanteile.ts";

// Rückrechnung des Privatanteils (#2274, aus #2275); die Regel des Abspaltens steht in bruttoAnteile (#2303)

const entnahmeKategorie = PRIVATENTNAHME as ExpenseCategory;

describe("privatanteilInProzent (#2274)", () => {
  it("Telefon 34,99 € zu 40 %: 14,00 € Entnahme mit 2,24 € Steuer ergeben 40 (B2, #2303)", () => {
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 224 })).toBe(40);
  });

  it("gibt null, wenn die Beträge nicht aus einem ganzen Prozentsatz kommen", () => {
    // 13,99 € (11,76 € + 2,23 €) ist die alte Netto-Rundung, nicht B2
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 223 })).toBeNull();
    // 0,5 % ist kein ganzer Prozentsatz
    expect(privatanteilInProzent({ net: 3_378, tax: 642 }, { net: 17, tax: 3 })).toBeNull();
  });

  it("keine Entnahme ist 0, eine ganz private Position und 0 brutto haben keinen Wert", () => {
    expect(privatanteilInProzent({ net: 1_000, tax: 190 }, { net: 0, tax: 0 })).toBe(0);
    expect(privatanteilInProzent({ net: 1_000, tax: 190 }, { net: 1_000, tax: 190 })).toBeNull();
    expect(privatanteilInProzent({ net: 0, tax: 0 }, { net: 100, tax: 19 })).toBeNull();
  });

  it("findet den Prozentsatz auch, wenn der Quotient am Brutto daneben liegt (58 + 11 Cent zu 40 %)", () => {
    // 40 % nach B2: 0,28 € privat, davon 0,04 € Steuer; 0,28 / 0,69 sind gerundet 41 %
    expect(privatanteilInProzent({ net: 58, tax: 11 }, { net: 24, tax: 4 })).toBe(40);
  });

  it("nurNetto: In Fremdwährung zählt das Netto, die Steuer verteilt Haben erst mit dem Kurs", () => {
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 223 })).toBeNull();
    expect(privatanteilInProzent({ net: 2_940, tax: 559 }, { net: 1_176, tax: 223 }, true)).toBe(40);
  });

  it("rechnet eine Gutschrift gespiegelt zurück", () => {
    expect(privatanteilInProzent({ net: -2_940, tax: -559 }, { net: -1_176, tax: -224 })).toBe(40);
  });
});

describe("privatanteileDerZeilen (#2274)", () => {
  const zeile = (category: string, net: number, tax: number, parentId: number | null = null, taxRate = 1900) => ({
    category: category as ExpenseCategory,
    taxRate,
    net,
    tax,
    parentId,
  });

  it("führt Netto und Steuer auf Ausgangsposition plus Entnahme zurück und behält Konto und Beschreibung (R1)", () => {
    const { zeilen, anteile } = privatanteileDerZeilen([
      { category: "internet", taxRate: 1900, net: 2_521, tax: 479, parentId: null, ownAccountId: "konto-1", description: "Anschluss" },
      zeile(entnahmeKategorie, 840, 160, 1),
      zeile("telefon", 511, 97),
      zeile(entnahmeKategorie, 341, 65, 3),
    ]);
    expect(zeilen.map((z) => [z.category, z.net, z.tax])).toEqual([
      ["internet", 3_361, 639],
      ["telefon", 852, 162],
    ]);
    expect(zeilen[0]).toMatchObject({ ownAccountId: "konto-1", description: "Anschluss" });
    expect(anteile).toEqual([25, 40]);
  });

  it("gibt nur einen Prozentwert, der Netto und Steuer nach B2 exakt reproduziert (R2)", () => {
    // glatt: 7,50 € betrieblich und 2,50 € Entnahme sind 25 %, Steuer 1,50 € und 0,50 € ebenso
    expect(privatanteileDerZeilen([zeile("software", 750, 150), zeile(entnahmeKategorie, 250, 50, 1)]).anteile).toEqual([25]);
    // 10,00 € betrieblich und 5,00 € Entnahme wären 33 %; das ergäbe 4,95 € netto und 0,94 € Steuer
    expect(privatanteileDerZeilen([zeile("software", 1_000, 190), zeile(entnahmeKategorie, 500, 95, 1)]).anteile).toEqual([null]);
    // 33,61 € betrieblich und 0,17 € Entnahme sind 0,5 %
    expect(privatanteileDerZeilen([zeile("software", 3_361, 639), zeile(entnahmeKategorie, 17, 3, 1)]).anteile).toEqual([null]);
    // Die Beträge bleiben trotzdem die der Ausgangspositionen, nur der Prozentwert fehlt
    expect(privatanteileDerZeilen([zeile("software", 3_361, 639), zeile(entnahmeKategorie, 17, 3, 1)]).zeilen.map((z) => [z.net, z.tax])).toEqual([
      [3_378, 642],
    ]);
  });

  it("gibt für B2-Belege den Prozentsatz, wo die alte Netto-Rundung keinen Wert hatte (#2303)", () => {
    // 1,53 € brutto zu 7 % (1,43 € + 0,10 €) zu 25 %: B2 rechnet 0,38 € (0,35 € + 0,03 €), die alte Netto-Rundung 0,39 €
    // (0,36 € + 0,03 €) und damit keinen ganzen Prozentsatz
    expect(privatanteileDerZeilen([zeile("software", 108, 7, null, 700), zeile(entnahmeKategorie, 35, 3, 1, 700)]).anteile).toEqual([25]);
  });

  it("verteilt eine Entnahme ohne Verweis nach Netto auf die Zeilen ihres Satzes (R3)", () => {
    const { zeilen, anteile } = privatanteileDerZeilen([
      zeile("software", 1_000, 0, null, 0),
      zeile("buero", 3_000, 0, null, 0),
      zeile(entnahmeKategorie, 1_000, 0, null, 0),
    ]);
    expect(zeilen.map((z) => [z.category, z.net])).toEqual([
      ["software", 1_250],
      ["buero", 3_750],
    ]);
    // Nach Netto verteilt trägt jede Zeile denselben Prozentsatz
    expect(anteile).toEqual([20, 20]);
  });

  it("bietet keinen Prozentwert, wenn die verweislose Entnahme nicht glatt aufgeht (R3)", () => {
    const { anteile } = privatanteileDerZeilen([
      zeile("software", 1_000, 0, null, 0),
      zeile("buero", 1_000, 0, null, 0),
      zeile(entnahmeKategorie, 333, 0, null, 0),
    ]);
    expect(anteile).toEqual([null, null]);
  });

  it("0 und 0 ergeben keinen Anteil, eine Zeile mit 0 Cent bleibt eine Zeile (R4)", () => {
    expect(privatanteileDerZeilen([zeile("software", 0, 0)])).toEqual({ zeilen: [zeile("software", 0, 0)], privat: [{ net: 0, tax: 0 }], anteile: [0] });
    // 0 betrieblich und ein Anteil darüber wären 100 %
    expect(privatanteileDerZeilen([zeile("software", 0, 0), zeile(entnahmeKategorie, 100, 19, 1)]).anteile).toEqual([null]);
  });

  it("lässt eine Zeile mit 0 Cent nicht in die Verteilung der verweislosen Entnahme einfließen (R4)", () => {
    // 0,00 € und 10,00 € betrieblich, 2,50 € Entnahme: nur die 10,00 € tragen den Anteil, die Nullzeile bekommt keinen
    const { zeilen, anteile } = privatanteileDerZeilen([
      zeile("software", 0, 0, null, 0),
      zeile("buero", 1_000, 0, null, 0),
      zeile(entnahmeKategorie, 250, 0, null, 0),
    ]);
    expect(zeilen.map((z) => [z.category, z.net])).toEqual([
      ["software", 0],
      ["buero", 1_250],
    ]);
    expect(anteile).toEqual([0, 20]);
  });
});
