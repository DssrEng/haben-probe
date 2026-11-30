import { describe, expect, it } from "vitest";
import { verweisIssues } from "./beleg-positionen.ts";
import {
  allocateSplitTax,
  documentSplitPosting,
  privatanteilAbspalten,
  splitIssues,
  type AbspaltbarePosition,
  type DocumentSplitLine,
} from "./document-split.ts";
import { privatanteileAbspalten, privatanteileDerZeilen } from "./privatanteile.ts";
import { istPrivatentnahme, PRIVATENTNAHME, type ExpenseCategory } from "./posting.ts";
import { computeEuer } from "./euer.ts";
import { totalsFromTaxes } from "./invoice.ts";
import { documentPosting, paidTaxShares } from "./posting.ts";

/*
 * Aufteilung eines Eingangsbelegs (#271). Beispiel aus dem Issue, je 19 %: 100 € Handelsware, 50 € Software, 20 €
 * Bürobedarf ergeben 170 € netto, 32,30 € Vorsteuer und 202,30 € Zahlbetrag.
 */

const issueAmounts = [{ taxRate: 1900, net: 17_000, tax: 3_230 }];

/** Die Privatentnahme steht noch nicht in EXPENSE_CATEGORIES (kommt mit der Buchung, #1975) und ist deshalb keine ExpenseCategory */
const entnahmeKategorie = PRIVATENTNAHME as ExpenseCategory;
const istPrivat = (line: DocumentSplitLine) => istPrivatentnahme(line.category);
const issueLines: DocumentSplitLine[] = [
  { category: "wareneinkauf", taxRate: 1900, net: 10_000 },
  { category: "software", taxRate: 1900, net: 5_000 },
  { category: "buero", taxRate: 1900, net: 2_000 },
];
const issueTotals = totalsFromTaxes([{ rate: 1900, base: 17_000, tax: 3_230 }]);

const KONTEN = {
  SKR03: { ware: "3200", software: "4964", buero: "4930", vorsteuer19: "1576", vorsteuer7: "1571", verbindlichkeiten: "1600", privat: "1890", kasse: "1000" },
  SKR04: { ware: "5200", software: "6837", buero: "6815", vorsteuer19: "1406", vorsteuer7: "1401", verbindlichkeiten: "3300", privat: "2180", kasse: "1600" },
} as const;

const sumOf = (values: number[]) => values.reduce((s, v) => s + v, 0);

describe("allocateSplitTax", () => {
  it("verteilt die Vorsteuer des Satzes anteilig nach Netto (Beispiel aus #271)", () => {
    expect(allocateSplitTax(issueLines, issueAmounts).map((l) => l.tax)).toEqual([1_900, 950, 380]);
  });

  it("Rundungsrest an die betragsmäßig größte Zeile; die Summe ist die Steuer laut Beleg", () => {
    // 3 × 33,33 € zu 19 %: Beleg 99,99 € netto, 19,00 € Vorsteuer (auf die Summe gerechnet), je Zeile 6,33 €
    const lines: DocumentSplitLine[] = [
      { category: "software", taxRate: 1900, net: 3_333 },
      { category: "buero", taxRate: 1900, net: 3_333 },
      { category: "software", taxRate: 1900, net: 3_333 },
    ];
    const allocated = allocateSplitTax(lines, [{ taxRate: 1900, net: 9_999, tax: 1_900 }]);
    expect(allocated.map((l) => l.tax)).toEqual([634, 633, 633]);
    expect(sumOf(allocated.map((l) => l.tax))).toBe(1_900);
  });

  it("die Vorsteuer laut Rechnung bleibt maßgeblich, auch wenn sie vom gerechneten Betrag abweicht", () => {
    const allocated = allocateSplitTax(issueLines, [{ taxRate: 1900, net: 17_000, tax: 3_231 }]);
    expect(allocated.map((l) => l.tax)).toEqual([1_901, 950, 380]);
  });

  it("je Steuersatz getrennt; 0 % bleibt ohne Steuer", () => {
    const allocated = allocateSplitTax(
      [
        { category: "literatur", taxRate: 700, net: 3_000 },
        { category: "buero", taxRate: 1900, net: 2_000 },
        { category: "porto", taxRate: 0, net: 85 },
        { category: "literatur", taxRate: 700, net: 1_000 },
      ],
      [
        { taxRate: 1900, net: 2_000, tax: 380 },
        { taxRate: 700, net: 4_000, tax: 280 },
        { taxRate: 0, net: 85, tax: 0 },
      ],
    );
    expect(allocated.map((l) => l.tax)).toEqual([210, 380, 0, 70]);
  });

  it("ohne Entnahme bleibt die Verteilung wie bisher: kaufmännisch gerundet, Rest auf die größte Zeile (#1976)", () => {
    // Beispiel des Maintainers: 0,40 / 29,98 / 0,15 / 41,94 € netto zu 19 %, Steuer 13,77 €. Bisher 0,08 / 5,70 /
    // 0,03 / 7,96 €; Abrunden nach größtem Bruchteil ergäbe 0,07 / 5,70 / 0,03 / 7,97 €.
    const lines: DocumentSplitLine[] = [
      { category: "wareneinkauf", taxRate: 1900, net: 40 },
      { category: "software", taxRate: 1900, net: 2_998 },
      { category: "buero", taxRate: 1900, net: 15 },
      { category: "sonstiges", taxRate: 1900, net: 4_194 },
    ];
    const allocated = allocateSplitTax(lines, [{ taxRate: 1900, net: 7_247, tax: 1_377 }]);
    expect(allocated.map((l) => l.tax)).toEqual([8, 570, 3, 796]);
    expect(sumOf(allocated.map((l) => l.tax))).toBe(1_377);
  });

  it("Gutschrift: negative Zeilen bekommen negative Steuer, exakt gespiegelt", () => {
    const negated = issueLines.map((l) => ({ ...l, net: -l.net }));
    expect(allocateSplitTax(negated, [{ taxRate: 1900, net: -17_000, tax: -3_230 }]).map((l) => l.tax)).toEqual([-1_900, -950, -380]);
  });

  it("teilt die Steuer je Satz zuerst zwischen Betrieb und Entnahme (#1976)", () => {
    // Fünf Zeilen zu je 3 ct netto bei 19 %, Steuer des Belegs 3 ct: Vorher trug die erste Zeile den Rundungsrest,
    // betrieblich waren es dann 4 ct (Entnahme vorn) oder 2 ct (hinten) — der abziehbare Teil hing an der Reihenfolge.
    const betrieb: DocumentSplitLine[] = Array.from({ length: 4 }, () => ({ category: "wareneinkauf", taxRate: 1900, net: 3 }));
    const entnahme: DocumentSplitLine = { category: entnahmeKategorie, taxRate: 1900, net: 3 };
    const amounts = [{ taxRate: 1900, net: 15, tax: 3 }];
    for (const lines of [
      [entnahme, ...betrieb],
      [...betrieb, entnahme],
    ]) {
      const allocated = allocateSplitTax(lines, amounts);
      expect(sumOf(allocated.filter((line) => istPrivat(line)).map((line) => line.tax))).toBe(1);
      expect(sumOf(allocated.filter((line) => !istPrivat(line)).map((line) => line.tax))).toBe(2);
      expect(sumOf(allocated.map((line) => line.tax))).toBe(3);
    }
  });

  it("Gutschrift: die Entnahme bekommt ihren negativen Anteil, der Betrieb bleibt negativ (#1976)", () => {
    const betrieb: DocumentSplitLine[] = Array.from({ length: 4 }, () => ({ category: "wareneinkauf", taxRate: 1900, net: -3 }));
    const entnahme: DocumentSplitLine = { category: entnahmeKategorie, taxRate: 1900, net: -3 };
    const allocated = allocateSplitTax([entnahme, ...betrieb], [{ taxRate: 1900, net: -15, tax: -3 }]);
    expect(allocated.filter((line) => istPrivat(line)).map((line) => line.tax)).toEqual([-1]);
    expect(sumOf(allocated.filter((line) => !istPrivat(line)).map((line) => line.tax))).toBe(-2);
    expect(sumOf(allocated.map((line) => line.tax))).toBe(-3);
  });
});

describe("splitIssues", () => {
  it("nichts zu melden, wenn Netto und Vorsteuer je Satz stimmen", () => {
    expect(splitIssues(allocateSplitTax(issueLines, issueAmounts), issueAmounts)).toEqual([]);
  });

  it("meldet abweichendes Netto je Satz mit beiden Beträgen", () => {
    const lines = allocateSplitTax(issueLines.slice(0, 2), issueAmounts);
    expect(splitIssues(lines, issueAmounts)).toEqual(["Aufteilung 19 %: Zeilen zusammen 150,00\u00a0€ netto, Beleg 170,00\u00a0€"]);
  });

  it("meldet einen Satz, den der Beleg nicht hat, und einen Satz ohne Zeilen", () => {
    const lines = allocateSplitTax(
      [
        { category: "software", taxRate: 1900, net: 17_000 },
        { category: "literatur", taxRate: 700, net: 1_000 },
      ],
      [...issueAmounts, { taxRate: 0, net: 500, tax: 0 }],
    );
    expect(splitIssues(lines, [...issueAmounts, { taxRate: 0, net: 500, tax: 0 }])).toEqual([
      "Aufteilung 7 %: Zeilen zusammen 10,00\u00a0€ netto, Beleg 0,00\u00a0€",
      "Aufteilung 0 %: Zeilen zusammen 0,00\u00a0€ netto, Beleg 5,00\u00a0€",
    ]);
  });

  it("meldet eine verteilte Vorsteuer, die nicht zum Beleg passt (gespeichert vor einer Änderung)", () => {
    const stale = allocateSplitTax(issueLines, issueAmounts);
    expect(splitIssues(stale, [{ taxRate: 1900, net: 17_000, tax: 3_200 }])).toEqual([
      "Aufteilung 19 %: Vorsteuer der Zeilen 32,30\u00a0€, Beleg 32,00\u00a0€",
    ]);
  });

  it("verlangt zwei Zeilen, Netto in jeder Zeile, kein Anlagegut und keine gemischten Vorzeichen", () => {
    const amounts = [{ taxRate: 1900, net: 10_000, tax: 1_900 }];
    expect(splitIssues(allocateSplitTax([{ category: "software", taxRate: 1900, net: 10_000 }], amounts), amounts)).toEqual([
      "Eine Aufteilung braucht mindestens zwei Zeilen; für eine Kategorie wähle sie direkt",
    ]);
    const withAsset: DocumentSplitLine[] = [
      { category: "anlage", taxRate: 1900, net: 9_000 },
      { category: "software", taxRate: 1900, net: 1_000 },
      { category: "buero", taxRate: 1900, net: 0 },
    ];
    expect(splitIssues(allocateSplitTax(withAsset, amounts), amounts)).toEqual([
      "Anlagegüter lassen sich nicht aufteilen; erfasse sie als eigenen Beleg",
      "Jede Zeile der Aufteilung braucht einen Nettobetrag",
    ]);
    const mixed: DocumentSplitLine[] = [
      { category: "software", taxRate: 1900, net: 12_000 },
      { category: "buero", taxRate: 1900, net: -2_000 },
    ];
    expect(splitIssues(allocateSplitTax(mixed, amounts), amounts)).toEqual([
      "Aufteilung 19 %: Zeilen mit Plus und Minus gemischt; eine Gutschrift hat nur negative Zeilen",
    ]);
  });

  it("Plus und Minus auch in einem Satz, den der Beleg nicht hat (Zeilen heben sich auf)", () => {
    // +50 € und −50 € zu 7 % ergeben das Netto 0 des fehlenden Satzes; sonst wanderte Aufwand ohne Beleg zwischen Kategorien
    const lines = allocateSplitTax(
      [
        { category: "software", taxRate: 1900, net: 17_000 },
        { category: "literatur", taxRate: 700, net: 5_000 },
        { category: "buero", taxRate: 700, net: -5_000 },
      ],
      issueAmounts,
    );
    expect(splitIssues(lines, issueAmounts)).toEqual(["Aufteilung 7 %: Zeilen mit Plus und Minus gemischt; eine Gutschrift hat nur negative Zeilen"]);
  });
});

describe("documentSplitPosting", () => {
  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    const k = KONTEN[kontenrahmen];

    it(`${kontenrahmen}: eine Buchung mit einer Aufwandszeile je Kategorie, Vorsteuer laut Beleg, Verbindlichkeit über alles`, () => {
      const lines = documentSplitPosting(issueTotals, allocateSplitTax(issueLines, issueAmounts), kontenrahmen, "einzelunternehmen", "bank");
      expect(lines).toEqual([
        { account: k.ware, debit: 10_000, credit: 0, taxCode: "VSt19" },
        { account: k.software, debit: 5_000, credit: 0, taxCode: "VSt19" },
        { account: k.buero, debit: 2_000, credit: 0, taxCode: "VSt19" },
        { account: k.vorsteuer19, debit: 3_230, credit: 0, taxCode: "VSt19" },
        { account: k.verbindlichkeiten, debit: 0, credit: 20_230, taxCode: null },
      ]);
      expect(sumOf(lines.map((l) => l.debit))).toBe(sumOf(lines.map((l) => l.credit)));
    });

    it(`${kontenrahmen}: gleiche Kategorie und gleicher Satz werden zusammengefasst, verschiedene Sätze nicht`, () => {
      const split: DocumentSplitLine[] = [
        { category: "software", taxRate: 1900, net: 3_000 },
        { category: "buero", taxRate: 1900, net: 1_000 },
        { category: "software", taxRate: 1900, net: 2_000 },
        { category: "software", taxRate: 700, net: 1_000 },
      ];
      const amounts = [
        { taxRate: 1900, net: 6_000, tax: 1_140 },
        { taxRate: 700, net: 1_000, tax: 70 },
      ];
      const totals = totalsFromTaxes(amounts.map((a) => ({ rate: a.taxRate, base: a.net, tax: a.tax })));
      expect(documentSplitPosting(totals, allocateSplitTax(split, amounts), kontenrahmen, "einzelunternehmen", "privat")).toEqual([
        { account: k.software, debit: 5_000, credit: 0, taxCode: "VSt19" },
        { account: k.buero, debit: 1_000, credit: 0, taxCode: "VSt19" },
        { account: k.software, debit: 1_000, credit: 0, taxCode: "VSt7" },
        { account: k.vorsteuer19, debit: 1_140, credit: 0, taxCode: "VSt19" },
        { account: k.vorsteuer7, debit: 70, credit: 0, taxCode: "VSt7" },
        { account: k.privat, debit: 0, credit: 8_210, taxCode: null },
      ]);
    });

    it(`${kontenrahmen}: Kleinunternehmer: der Steueranteil jeder Zeile gehört zu ihrem Aufwand`, () => {
      const lines = documentSplitPosting(issueTotals, allocateSplitTax(issueLines, issueAmounts), kontenrahmen, "einzelunternehmen", "kasse", false);
      expect(lines).toEqual([
        { account: k.ware, debit: 11_900, credit: 0, taxCode: "keineVSt" },
        { account: k.software, debit: 5_950, credit: 0, taxCode: "keineVSt" },
        { account: k.buero, debit: 2_380, credit: 0, taxCode: "keineVSt" },
        { account: k.kasse, debit: 0, credit: 20_230, taxCode: null },
      ]);
    });

    it(`${kontenrahmen}: Gutschrift dreht die Seiten`, () => {
      const negated = issueLines.map((l) => ({ ...l, net: -l.net }));
      const amounts = [{ taxRate: 1900, net: -17_000, tax: -3_230 }];
      const totals = totalsFromTaxes([{ rate: 1900, base: -17_000, tax: -3_230 }]);
      const lines = documentSplitPosting(totals, allocateSplitTax(negated, amounts), kontenrahmen, "einzelunternehmen", "bank");
      expect(lines.at(-1)).toEqual({ account: k.verbindlichkeiten, debit: 20_230, credit: 0, taxCode: null });
      expect(lines[0]).toEqual({ account: k.ware, debit: 0, credit: 10_000, taxCode: "VSt19" });
    });

    it(`${kontenrahmen}: GmbH, vom Gesellschafter ausgelegt: Gegenkonto Gesellschafter wie ohne Aufteilung`, () => {
      const split = documentSplitPosting(issueTotals, allocateSplitTax(issueLines, issueAmounts), kontenrahmen, "gmbh", "privat");
      const single = documentPosting(issueTotals, "software", kontenrahmen, "gmbh", "privat");
      expect(split.at(-1)).toEqual(single.at(-1));
    });
  }

  it("dieselbe Vorsteuer und Gegenbuchung wie ohne Aufteilung; nur das Aufwandskonto unterscheidet sich", () => {
    const split = documentSplitPosting(issueTotals, allocateSplitTax(issueLines, issueAmounts), "SKR03", "einzelunternehmen", "bank");
    const single = documentPosting(issueTotals, "software", "SKR03", "einzelunternehmen", "bank");
    expect(split.slice(-2)).toEqual(single.slice(-2));
    expect(sumOf(split.slice(0, 3).map((l) => l.debit))).toBe(single[0]!.debit);
  });
});

describe("EÜR mit aufgeteiltem Beleg", () => {
  const splits = allocateSplitTax(issueLines, issueAmounts);
  const amount = (euer: ReturnType<typeof computeEuer>, key: string) => euer.ausgaben.find((l) => l.key === key)?.amount ?? 0;

  it("vollständige Zahlung: jede Kategorie mit ihrem Netto, Vorsteuer laut Beleg", () => {
    const euer = computeEuer(2026, [{ kind: "document", date: "2026-03-10", paid: 20_230, totals: issueTotals, category: "sonstiges", splits }]);
    expect(amount(euer, "ausgabe:wareneinkauf")).toBe(10_000);
    expect(amount(euer, "ausgabe:software")).toBe(5_000);
    expect(amount(euer, "ausgabe:buero")).toBe(2_000);
    expect(amount(euer, "ausgabe:sonstiges")).toBe(0);
    expect(amount(euer, "vorsteuer")).toBe(3_230);
    expect(euer.totalAusgaben).toBe(20_230);
  });

  it("Teilzahlungen: zusammen genau der Beleg, die Vorsteuer je Zahlung wie ohne Aufteilung (keine doppelte Steuer)", () => {
    const first = computeEuer(2026, [{ kind: "document", date: "2026-03-10", paid: 10_000, totals: issueTotals, category: "sonstiges", splits }]);
    const unsplit = computeEuer(2026, [{ kind: "document", date: "2026-03-10", paid: 10_000, totals: issueTotals, category: "sonstiges" }]);
    expect(amount(first, "vorsteuer")).toBe(amount(unsplit, "vorsteuer"));
    expect(amount(first, "vorsteuer")).toBe(paidTaxShares(issueTotals, 10_000)[0]!.tax);
    expect(first.totalAusgaben).toBe(10_000);

    const both = computeEuer(2026, [
      { kind: "document", date: "2026-03-10", paid: 10_000, totals: issueTotals, category: "sonstiges", splits },
      { kind: "document", date: "2026-04-10", paid: 10_230, totals: issueTotals, category: "sonstiges", splits },
    ]);
    expect(both.totalAusgaben).toBe(20_230);
    const categories = amount(both, "ausgabe:wareneinkauf") + amount(both, "ausgabe:software") + amount(both, "ausgabe:buero");
    expect(categories + amount(both, "vorsteuer")).toBe(20_230);
  });

  it("Bewirtung in einer Zeile: nur diese Zeile zu 70 % abziehbar", () => {
    const lines = allocateSplitTax(
      [
        { category: "bewirtung", taxRate: 1900, net: 10_000 },
        { category: "buero", taxRate: 1900, net: 2_000 },
      ],
      [{ taxRate: 1900, net: 12_000, tax: 2_280 }],
    );
    const totals = totalsFromTaxes([{ rate: 1900, base: 12_000, tax: 2_280 }]);
    const euer = computeEuer(2026, [{ kind: "document", date: "2026-05-02", paid: 14_280, totals, category: "sonstiges", splits: lines }]);
    expect(amount(euer, "ausgabe:bewirtung")).toBe(7_000);
    expect(amount(euer, "ausgabe:buero")).toBe(2_000);
    expect(euer.bewirtungNichtAbziehbar).toBe(3_000);
  });

  it("Kleinunternehmer: Steueranteil der Zeile ist Teil ihrer Ausgabe", () => {
    const euer = computeEuer(2026, [
      { kind: "document", date: "2026-03-10", paid: 20_230, totals: issueTotals, category: "sonstiges", vorsteuerAbzug: false, splits },
    ]);
    expect(amount(euer, "ausgabe:wareneinkauf")).toBe(11_900);
    expect(amount(euer, "ausgabe:software")).toBe(5_950);
    expect(amount(euer, "ausgabe:buero")).toBe(2_380);
    expect(amount(euer, "vorsteuer")).toBe(0);
  });

  it("ohne Aufteilung unverändert über die Kategorie", () => {
    const euer = computeEuer(2026, [{ kind: "document", date: "2026-03-10", paid: 20_230, totals: issueTotals, category: "software" }]);
    expect(amount(euer, "ausgabe:software")).toBe(17_000);
    expect(amount(euer, "vorsteuer")).toBe(3_230);
  });
});

describe("documentSplitPosting mit eigenem Konto (#270)", () => {
  const eigenesKonto = { SKR03: "4999", SKR04: "6999" } as const;

  describe.each(["SKR03", "SKR04"] as const)("%s", (kontenrahmen) => {
    const k = KONTEN[kontenrahmen];
    const mitKonto: DocumentSplitLine[] = [
      { category: "wareneinkauf", taxRate: 1900, net: 10_000 },
      { category: "software", taxRate: 1900, net: 5_000, account: eigenesKonto[kontenrahmen] },
      { category: "buero", taxRate: 1900, net: 2_000 },
    ];

    it("bucht die Zeile mit eigenem Konto auf dessen Nummer, die übrigen wie bisher; Beträge und Vorsteuer bleiben", () => {
      const eigen = documentSplitPosting(issueTotals, allocateSplitTax(mitKonto, issueAmounts), kontenrahmen, "einzelunternehmen", "bank");
      const ohne = documentSplitPosting(issueTotals, allocateSplitTax(issueLines, issueAmounts), kontenrahmen, "einzelunternehmen", "bank");
      const betrag = (lines: typeof eigen, account: string) => lines.filter((l) => l.account === account).reduce((s, l) => s + l.debit, 0);
      expect(betrag(eigen, eigenesKonto[kontenrahmen])).toBe(5_000);
      expect(betrag(eigen, k.software)).toBe(0);
      expect(betrag(eigen, k.ware)).toBe(betrag(ohne, k.ware));
      expect(betrag(eigen, k.buero)).toBe(betrag(ohne, k.buero));
      expect(betrag(eigen, k.vorsteuer19)).toBe(betrag(ohne, k.vorsteuer19));
      // dieselbe Summe Soll und Haben wie ohne eigenes Konto
      expect(sumOf(eigen.map((l) => l.debit))).toBe(sumOf(ohne.map((l) => l.debit)));
      expect(sumOf(eigen.map((l) => l.credit))).toBe(sumOf(ohne.map((l) => l.credit)));
    });

    it("zwei Zeilen derselben Kategorie, eine mit und eine ohne eigenes Konto, bleiben getrennte Aufwandszeilen", () => {
      const lines: DocumentSplitLine[] = [
        { category: "software", taxRate: 1900, net: 5_000, account: eigenesKonto[kontenrahmen] },
        { category: "software", taxRate: 1900, net: 3_000 },
      ];
      const amounts = [{ taxRate: 1900, net: 8_000, tax: 1_520 }];
      const result = documentSplitPosting(
        totalsFromTaxes([{ rate: 1900, base: 8_000, tax: 1_520 }]),
        allocateSplitTax(lines, amounts),
        kontenrahmen,
        "einzelunternehmen",
        "bank",
      );
      const gesucht: string[] = [eigenesKonto[kontenrahmen], k.software];
      expect(result.filter((l) => l.debit > 0 && gesucht.includes(l.account)).map((l) => [l.account, l.debit])).toEqual(
        expect.arrayContaining([
          [eigenesKonto[kontenrahmen], 5_000],
          [k.software, 3_000],
        ]),
      );
    });
  });
});

describe("Gemischte Vorzeichen (#1976)", () => {
  it("ohne Entnahme wie bisher: Gewicht ist das vorzeichenbehaftete Netto", () => {
    // +100,00 € und −50,00 € zu 19 % mit 9,50 € Steuer: 19,00 € und −9,50 €, nicht 6,33 € und 3,17 € wie mit Σ|Netto|
    const lines: DocumentSplitLine[] = [
      { category: "buero", taxRate: 1900, net: 10_000 },
      { category: "software", taxRate: 1900, net: -5_000 },
    ];
    expect(allocateSplitTax(lines, [{ taxRate: 1900, net: 5_000, tax: 950 }]).map((line) => line.tax)).toEqual([1_900, -950]);
  });

  it("weist einen Satz mit Entnahme und gemischten Vorzeichen ab, statt ihn zu verteilen", () => {
    // −200,00 € betrieblich und +300,00 € Entnahme zu 19 %, Steuer 19,00 €: der Nenner der Entnahme verrechnet die
    // Vorzeichen und ergäbe −38,00 € / +57,00 €. Ohne Zuteilung bleibt es bei 0 und splitIssues meldet den Satz.
    const amounts = [{ taxRate: 1900, net: 10_000, tax: 1_900 }];
    const lines: DocumentSplitLine[] = [
      { category: "buero", taxRate: 1900, net: -20_000 },
      { category: entnahmeKategorie, taxRate: 1900, net: 30_000 },
    ];
    const allocated = allocateSplitTax(lines, amounts);
    expect(allocated.map((line) => line.tax)).toEqual([0, 0]);
    expect(splitIssues(allocated, amounts)).toEqual([
      "Aufteilung 19 %: Vorsteuer der Zeilen 0,00\u00a0€, Beleg 19,00\u00a0€",
      "Aufteilung 19 %: Zeilen mit Plus und Minus gemischt; eine Gutschrift hat nur negative Zeilen",
    ]);
  });

  it("hebt sich das Netto des Satzes auf, bleibt es nicht still bei 0", () => {
    const amounts = [{ taxRate: 1900, net: 0, tax: 0 }];
    const lines: DocumentSplitLine[] = [
      { category: "buero", taxRate: 1900, net: -20_000 },
      { category: entnahmeKategorie, taxRate: 1900, net: 20_000 },
    ];
    const allocated = allocateSplitTax(lines, amounts);
    expect(allocated.map((line) => line.tax)).toEqual([0, 0]);
    expect(splitIssues(allocated, amounts)).toEqual(["Aufteilung 19 %: Zeilen mit Plus und Minus gemischt; eine Gutschrift hat nur negative Zeilen"]);
  });
});

describe("privatanteilAbspalten (#1975)", () => {
  // 33,60 € netto mit 6,38 € Steuer, 39,98 € brutto
  const internet: AbspaltbarePosition = { category: "internet", taxRate: 1900, net: 3_360, tax: 638, account: "4926" };
  const abspalten = (line: AbspaltbarePosition, prozent: number) => {
    const [betrieblich, privat] = privatanteilAbspalten([line], 1, prozent);
    return { betrieblich: betrieblich!, privat: privat! };
  };

  it("teilt 39,98 € brutto zu 25 % in 10,00 € Privatentnahme (8,40 € netto, 1,60 € Steuer) mit Verweis und den Rest; das eigene Konto bleibt betrieblich", () => {
    expect(privatanteilAbspalten([internet], 1, 25)).toEqual([
      { category: "internet", taxRate: 1900, net: 2_520, tax: 478, account: "4926" },
      { category: entnahmeKategorie, taxRate: 1900, net: 840, tax: 160, parentId: 1 },
    ]);
  });

  it("setzt den Anteil hinter seine Position und rückt spätere Verweise mit", () => {
    const telefon: AbspaltbarePosition = { category: "telefon", taxRate: 1900, net: 1_000, tax: 190 };
    const vorher = privatanteilAbspalten([internet, telefon], 2, 40);
    expect(vorher.map((p) => [p.category, p.net, p.tax, p.parentId ?? null])).toEqual([
      ["internet", 3_360, 638, null],
      ["telefon", 600, 114, null],
      [entnahmeKategorie, 400, 76, 2],
    ]);
    const nachher = privatanteilAbspalten(vorher, 1, 25);
    expect(nachher.map((p) => [p.category, p.net, p.parentId ?? null])).toEqual([
      ["internet", 2_520, null],
      [entnahmeKategorie, 840, 1],
      ["telefon", 600, null],
      [entnahmeKategorie, 400, 3],
    ]);
    expect(verweisIssues(nachher)).toEqual([]);
  });

  it("weist eine Position ab, die es nicht gibt oder die schon einen Anteil hat", () => {
    const geteilt = privatanteilAbspalten([internet], 1, 25);
    expect(() => privatanteilAbspalten(geteilt, 1, 10)).toThrow(/schon einen Privatanteil/);
    expect(() => privatanteilAbspalten(geteilt, 2, 10)).toThrow(/Privatentnahme/);
    expect(() => privatanteilAbspalten([internet], 2, 25)).toThrow(/gibt es auf diesem Beleg nicht/);
    expect(() => privatanteilAbspalten([internet], 0, 25)).toThrow(/gibt es auf diesem Beleg nicht/);
  });

  it("rundet den privaten Teil vom Brutto und seine Steuer von der Steuer kaufmännisch, der betriebliche ist der Rest (Vorgabe der Steuerberatung)", () => {
    // 3,97 € brutto zu 25 % = 0,9925 € → privat 0,99 €; 0,63 € Steuer zu 25 % = 0,1575 € → 0,16 €, netto 0,83 €;
    // betrieblich 2,51 € netto. Netto und Steuer je für sich gerundet wären 0,84 € + 0,16 € = 1,00 €
    const { betrieblich, privat } = abspalten({ category: "telefon", taxRate: 1900, net: 334, tax: 63 }, 25);
    expect([betrieblich.net, privat.net, privat.tax]).toEqual([251, 83, 16]);
  });

  it("behält bei einer Gutschrift das Vorzeichen, gespiegelt", () => {
    const { betrieblich, privat } = abspalten({ category: "telefon", taxRate: 1900, net: -334, tax: -63 }, 25);
    expect([betrieblich.net, privat.net, privat.tax]).toEqual([-251, -83, -16]);
  });

  it("weist 0 und 100 Prozent, Bruchteile und das Abspalten von einer Privatentnahme ab", () => {
    expect(() => abspalten(internet, 0)).toThrow(RangeError);
    expect(() => abspalten(internet, 100)).toThrow(RangeError);
    expect(() => abspalten(internet, 2.5)).toThrow(RangeError);
    expect(() => abspalten({ category: entnahmeKategorie, taxRate: 1900, net: 840, tax: 160 }, 25)).toThrow(/Privatentnahme/);
  });

  it("weist ab, wenn gerundet eine Zeile mit 0 Cent entstünde", () => {
    // 1 ct zu 25 % ist privat 0; 1 ct zu 99 % ist privat 1 ct, betrieblich 0
    expect(() => abspalten({ category: "telefon", taxRate: 1900, net: 1, tax: 0 }, 25)).toThrow(/0 Cent/);
    expect(() => abspalten({ category: "telefon", taxRate: 1900, net: 1, tax: 0 }, 99)).toThrow(/0 Cent/);
  });

  it("Telefonrechnung: abgespalten und verteilt ergibt 5,76 € Vorsteuer und 2,25 € Steuer der Entnahme", () => {
    // 42,13 € netto, 8,01 € Steuer; Internet 33,60 € netto (39,99 € brutto) zu 25 %, Telefon 8,53 € (10,15 € brutto) zu 40 % privat
    const betraege = [{ taxRate: 1900, net: 4_213, tax: 801 }];
    const verteilt = allocateSplitTax(
      [
        { category: "internet", taxRate: 1900, net: 3_360 },
        { category: "telefon", taxRate: 1900, net: 853 },
      ],
      betraege,
    );
    const zeilen = privatanteilAbspalten(privatanteilAbspalten(verteilt, 2, 40), 1, 25);
    const allocated = allocateSplitTax(zeilen, betraege);
    expect(allocated.map((line) => [line.net, line.tax])).toEqual([
      [2_520, 479],
      [840, 160],
      [512, 97],
      [341, 65],
    ]);
    expect(sumOf(allocated.filter((line) => !istPrivat(line)).map((line) => line.tax))).toBe(576);
    expect(sumOf(allocated.filter((line) => istPrivat(line)).map((line) => line.tax))).toBe(225);
    expect(splitIssues(allocated, betraege)).toEqual([]);
  });
});

describe("privatanteileAbspalten (#2274)", () => {
  it("spaltet je Zeile vom Brutto ab, lässt 0 und null in Ruhe und führt die Verweise mit (#2303)", () => {
    // Die Steuer der Zeile kommt von allocateSplitTax; die Entnahme bringt ihren gerundeten Anteil daran mit
    const geteilt = privatanteileAbspalten(
      [
        { category: "telefon", taxRate: 1900, net: 852, tax: 162 },
        { category: "internet", taxRate: 1900, net: 3_361, tax: 639 },
        { category: "buero", taxRate: 700, net: 1_000, tax: 70 },
        { category: "literatur", taxRate: 700, net: 500, tax: 35 },
      ],
      [40, 25, 0, null],
    );
    expect(geteilt.map((p) => [p.category, p.taxRate, p.net, p.tax, p.parentId ?? null])).toEqual([
      ["telefon", 1900, 511, 97, null],
      [entnahmeKategorie, 1900, 341, 65, 1],
      ["internet", 1900, 2_521, 479, null],
      [entnahmeKategorie, 1900, 840, 160, 3],
      ["buero", 700, 1_000, 70, null],
      ["literatur", 700, 500, 35, null],
    ]);
    expect(verweisIssues(geteilt)).toEqual([]);
  });

  it("behält Konto und Beschreibung an der Zeile und lässt beides an der Entnahme weg", () => {
    const [zeile, entnahme] = privatanteileAbspalten(
      [{ category: "internet", taxRate: 1900, net: 3_360, tax: 638, ownAccountId: "konto-1", description: "Anschluss" }],
      [25],
    );
    expect(zeile).toMatchObject({ category: "internet", net: 2_520, tax: 478, ownAccountId: "konto-1", description: "Anschluss" });
    expect(entnahme).toMatchObject({ category: entnahmeKategorie, net: 840, tax: 160, parentId: 1, ownAccountId: null, description: "" });
  });

  it("weist 100 %, eine Zeile mit 0 Cent und eine ungleiche Liste mit Klartext ab", () => {
    expect(() => privatanteileAbspalten([{ category: "telefon", taxRate: 1900, net: 852, tax: 162 }], [100])).toThrow(/ganzer Prozentsatz/);
    expect(() => privatanteileAbspalten([{ category: "telefon", taxRate: 1900, net: 1, tax: 0 }], [40])).toThrow(/0 Cent/);
    expect(() => privatanteileAbspalten([{ category: "telefon", taxRate: 1900, net: 852, tax: 162 }], [40, 0])).toThrow(/Zu jeder der 1 Zeilen/);
  });

  it("erst Steuer verteilen, dann mit Steuer abspalten: 5,76 € betriebliche Vorsteuer, 2,25 € Steuer der Entnahme", () => {
    // 42,13 € netto, 8,01 € Steuer; Internet 33,61 € zu 25 %, Telefon 8,52 € zu 40 % privat
    const betraege = [{ taxRate: 1900, net: 4_213, tax: 801 }];
    const geteilt = privatanteileAbspalten(
      allocateSplitTax(
        [
          { category: "internet", taxRate: 1900, net: 3_361 },
          { category: "telefon", taxRate: 1900, net: 852 },
        ],
        betraege,
      ),
      [25, 40],
    );
    expect(geteilt.map((line) => [line.category, line.net, line.tax])).toEqual([
      ["internet", 2_521, 479],
      [entnahmeKategorie, 840, 160],
      ["telefon", 511, 97],
      [entnahmeKategorie, 341, 65],
    ]);
    expect(sumOf(geteilt.filter((line) => !istPrivat(line)).map((line) => line.tax))).toBe(576);
    expect(sumOf(geteilt.filter((line) => istPrivat(line)).map((line) => line.tax))).toBe(225);
    expect(splitIssues(geteilt, betraege)).toEqual([]);
  });

  it("Gegenprobe Vodafone: beide Regeln ergeben dasselbe — 10,00 € von 40,00 €, 4,06 € von 10,14 €", () => {
    // Internet 40,00 € + 7,60 € zu 25 %, Telefon 8,52 € + 1,62 € zu 40 %; die alte Netto-Rundung liefert hier dieselben
    // Zeilen, deshalb müssen die Zahlen aus #2274 unverändert bleiben
    const betraege = [{ taxRate: 1900, net: 4_852, tax: 922 }];
    const geteilt = privatanteileAbspalten(
      allocateSplitTax(
        [
          { category: "internet", taxRate: 1900, net: 4_000 },
          { category: "telefon", taxRate: 1900, net: 852 },
        ],
        betraege,
      ),
      [25, 40],
    );
    expect(geteilt.map((line) => [line.category, line.net, line.tax])).toEqual([
      ["internet", 3_000, 570],
      [entnahmeKategorie, 1_000, 190],
      ["telefon", 511, 97],
      [entnahmeKategorie, 341, 65],
    ]);
    // Brutto der Entnahmen: 1.000 € + 1,90 € und 3,41 € + 0,65 € = 4,06 €, betrieblich bleiben 6,08 €
    expect(geteilt[1]!.net + geteilt[1]!.tax).toBe(1_190);
    expect(geteilt[3]!.net + geteilt[3]!.tax).toBe(406);
    expect(geteilt[2]!.net + geteilt[2]!.tax).toBe(608);
  });

  it("Telefon 34,99 € zu 40 %: 14,00 € Entnahme mit 2,24 € Steuer, betrieblich 20,99 € (B2, #2303)", () => {
    // Der Beleg aus dem Anlass: 38,57 € netto, 7,33 € Steuer bei 19 %; Telefon 29,40 € + 5,59 €, Internet 8,32 €,
    // Telefon 0,85 €. Die alte Netto-Rundung ergab 13,99 € (11,76 € + 2,23 €), B2 nimmt die Steuer der Position.
    const betraege = [{ taxRate: 1900, net: 3_857, tax: 733 }];
    const geteilt = privatanteileAbspalten(
      allocateSplitTax(
        [
          { category: "telefon", taxRate: 1900, net: 2_940 },
          { category: "internet", taxRate: 1900, net: 832 },
          { category: "telefon", taxRate: 1900, net: 85 },
        ],
        betraege,
      ),
      [40, 0, 0],
    );
    const [telefon, entnahme] = [geteilt[0]!, geteilt[1]!];
    expect([telefon.net, telefon.tax]).toEqual([1_764, 335]);
    expect([entnahme.net, entnahme.tax]).toEqual([1_176, 224]);
    expect(entnahme.net + entnahme.tax).toBe(1_400);
    // Abziehbar bleiben die Steuer des Belegs minus die der Entnahme (Kz 66): 5,09 € statt 5,10 €
    expect(sumOf(geteilt.filter((line) => !istPrivat(line)).map((line) => line.tax))).toBe(509);
    expect(splitIssues(geteilt, betraege)).toEqual([]);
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
    expect(privatanteileDerZeilen([zeile("software", 0, 0)])).toEqual({ zeilen: [zeile("software", 0, 0)], anteile: [0] });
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
