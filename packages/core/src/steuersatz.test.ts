import { describe, expect, it } from "vitest";
import { documentPosting } from "./document-posting.ts";
import { documentSplitPosting } from "./document-split.ts";
import { documentWriteOffPosting } from "./document-write-off.ts";
import { euerZuordnung } from "./journal-euer.ts";
import { kennzahlenAusJournal } from "./journal-kennzahlen.ts";
import { ACCOUNTS, inputTaxCode, vorsteuerKonto, type Kontenrahmen, type Versteuerung } from "./posting.ts";
import {
  durchschnittssatzLabel,
  eigenerSatzProblem,
  EIGENER_SATZ_LABEL,
  formatSteuersatz,
  istEigenerSatz,
  parseSteuersatz,
  istTabellensatz,
  steuersatzVorgaben,
} from "./steuersatz.ts";

/*
 * Eigener Steuersatz am Eingangsbeleg (#696), etwa der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG,
 * https://www.gesetze-im-internet.de/ustg_1980/__24.html): Lesen in Basispunkten ohne Gleitkommazahl, Grenzen, und die
 * Buchung auf „Abziehbare Vorsteuer“ (DATEV SKR03 1570, SKR04 1400) mit Kz 66, in beiden Kontenrahmen.
 */

describe("parseSteuersatz", () => {
  it.each([
    ["7,8", 780],
    ["7,8 %", 780],
    ["7.8", 780],
    ["5,5", 550],
    ["0,01", 1],
    ["25", 2500],
    ["25,00 %", 2500],
    ["19", 1900],
    ["0", 0],
    [" 9,0 ", 900],
  ])("„%s“ → %i Basispunkte", (text, satz) => {
    expect(parseSteuersatz(text)).toEqual({ satz });
  });

  it("rechnet ohne Gleitkommazahl: 0,07 und 8,29 bleiben genau", () => {
    // Mit parseFloat(text) * 100 wäre 8,29 → 828,9999… und 0,07 → 7,000000001
    expect(parseSteuersatz("8,29")).toEqual({ satz: 829 });
    expect(parseSteuersatz("0,07")).toEqual({ satz: 7 });
  });

  it("leer ist kein Fehler, sondern nichts", () => {
    expect(parseSteuersatz("")).toEqual({ leer: true });
    expect(parseSteuersatz(" % ")).toEqual({ leer: true });
  });

  it.each(["25,01", "26", "100"])("„%s“ liegt über 25 %%", (text) => {
    expect(parseSteuersatz(text)).toEqual({ fehler: "Höchstens 25 %." });
  });

  it.each(["7,825", "-7", "7,8,1", "abc", "1.000", "7 8"])("„%s“ ist keine Zahl mit höchstens zwei Nachkommastellen", (text) => {
    expect(parseSteuersatz(text)).toEqual({ fehler: "Eine Zahl wie 7,8 mit höchstens zwei Nachkommastellen." });
  });
});

describe("Vorgaben und eigener Satz", () => {
  const saetze = (datum: string) => steuersatzVorgaben(datum).map((zeile) => zeile.satz);

  it("19, 7 und 0 % gelten heute; ein eigener Satz ist alles andere", () => {
    expect(saetze("2026-09-15")).toEqual([1900, 700, 0]);
    expect([1900, 700, 0].map((rate) => istEigenerSatz(rate, "2026-09-15"))).toEqual([false, false, false]);
    expect([780, 550, 1, 2500, 1600, 500].map((rate) => istEigenerSatz(rate, "2026-09-15"))).toEqual([true, true, true, true, true, true]);
  });

  it("vom 1.7. bis 31.12.2020 gelten 16 % und 5 % (§ 28 UStG), 19 % und 7 % davor und danach", () => {
    expect(saetze("2020-06-30")).toEqual([1900, 700, 0]);
    expect(saetze("2020-07-01")).toEqual([1600, 500, 0]);
    expect(saetze("2020-12-31")).toEqual([1600, 500, 0]);
    expect(saetze("2021-01-01")).toEqual([1900, 700, 0]);
    expect(istEigenerSatz(1600, "2020-07-01")).toBe(false);
    expect(istEigenerSatz(1900, "2020-07-01")).toBe(true);
    expect(istEigenerSatz(1600, "2021-01-01")).toBe(true);
  });

  it("jede Zeile der Tabelle nennt ihre Quelle; 16 % und 5 % sind Tabellensätze, 7,8 % nicht", () => {
    expect(steuersatzVorgaben("2020-08-01").map((zeile) => [zeile.art, zeile.quelle.slice(0, 15)])).toEqual([
      ["regel", "§ 28 Abs. 1 USt"],
      ["ermaessigt", "§ 28 Abs. 2 USt"],
      ["null", "steuerfreie und"],
    ]);
    expect([1900, 1600, 700, 500, 0, 780].map(istTabellensatz)).toEqual([true, true, true, true, true, false]);
  });

  it("zeigt den Satz mit Komma und geschütztem Leerzeichen", () => {
    expect([780, 1900, 550, 1].map(formatSteuersatz)).toEqual(["7,8 %", "19 %", "5,5 %", "0,01 %"]);
    expect(EIGENER_SATZ_LABEL).toBe("Eigener Satz, § 24 UStG");
    expect(durchschnittssatzLabel(780)).toBe("7,8 % ist der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG)");
  });
});

describe("eigenerSatzProblem: was gegen einen eigenen Satz spricht", () => {
  const beleg = {
    rates: [1900, 780],
    datum: "2026-09-15",
    averageTaxRateApplies: true,
    vorsteuerAbzug: true,
    reverseCharge: null,
    currency: "EUR",
    category: "wareneinkauf",
  };

  it("ohne eigenen Satz und mit Bestätigung nichts", () => {
    expect(eigenerSatzProblem({ ...beleg, rates: [1900, 700, 0], averageTaxRateApplies: false })).toBeNull();
    expect(eigenerSatzProblem(beleg)).toBeNull();
  });

  it("ohne Bestätigung § 24 keine Vorsteuer, mit Hinweis auf ausländische Umsatzsteuer", () => {
    expect(eigenerSatzProblem({ ...beleg, averageTaxRateApplies: false })).toBe(
      "7,8 %: Bestätige den Durchschnittssatz nach § 24 UStG. Ausländische Umsatzsteuer ist keine Vorsteuer: dort 0 % wählen und die Steuer im Aufwand lassen.",
    );
  });

  it("ohne Vorsteuerabzug (Kleinunternehmer) braucht es keine Bestätigung: die Steuer ist Aufwand", () => {
    expect(eigenerSatzProblem({ ...beleg, averageTaxRateApplies: false, vorsteuerAbzug: false })).toBeNull();
  });

  it("16 % ist nur im 2. Halbjahr 2020 eine Vorgabe; davor und danach braucht er die Bestätigung", () => {
    expect(eigenerSatzProblem({ ...beleg, rates: [1600, 500], datum: "2020-10-01", averageTaxRateApplies: false })).toBeNull();
    expect(eigenerSatzProblem({ ...beleg, rates: [1600], datum: "2021-01-01", averageTaxRateApplies: false })).toMatch(/^16\u00a0%: Bestätige/);
  });

  it("lehnt ab, was nicht passt: zwei eigene Sätze, § 13b, Erwerb, Fremdwährung, Einfuhrumsatzsteuer, außerhalb der Grenzen", () => {
    expect(eigenerSatzProblem({ ...beleg, rates: [780, 550] })).toBe("Höchstens ein eigener Satz je Beleg.");
    expect(eigenerSatzProblem({ ...beleg, reverseCharge: "eu" })).toMatch(/^Bei § 13b und innergemeinschaftlichem Erwerb gelten nur der Regelsatz/);
    expect(eigenerSatzProblem({ ...beleg, reverseCharge: "ig_erwerb" })).toMatch(/^Bei § 13b und innergemeinschaftlichem Erwerb gelten nur der Regelsatz/);
    expect(eigenerSatzProblem({ ...beleg, currency: "USD" })).toMatch(/^Einen eigenen Satz gibt es nur bei Belegen in Euro/);
    expect(eigenerSatzProblem({ ...beleg, category: "einfuhrumsatzsteuer" })).toMatch(/Einfuhrumsatzsteuer/);
    expect(eigenerSatzProblem({ ...beleg, rates: [2501] })).toBe("Ein eigener Satz liegt zwischen 0,01 und 25 %.");
    expect(eigenerSatzProblem({ ...beleg, rates: [780.5] })).toBe("Ein eigener Satz liegt zwischen 0,01 und 25 %.");
  });
});

const KONTO: Record<
  Kontenrahmen,
  { wareneinkauf: string; vorsteuer19: string; vorsteuer16: string; vorsteuer5: string; andere: string; verbindlichkeiten: string; skonti: string }
> = {
  SKR03: { wareneinkauf: "3200", vorsteuer19: "1576", vorsteuer16: "1575", vorsteuer5: "1568", andere: "1570", verbindlichkeiten: "1600", skonti: "3730" },
  SKR04: { wareneinkauf: "5200", vorsteuer19: "1406", vorsteuer16: "1405", vorsteuer5: "1403", andere: "1400", verbindlichkeiten: "3300", skonti: "5730" },
};

const totals = (taxes: { rate: number; base: number; tax: number }[]) => {
  const net = taxes.reduce((s, t) => s + t.base, 0);
  const tax = taxes.reduce((s, t) => s + t.tax, 0);
  return { net, tax, gross: net + tax, taxes };
};

describe.each(["SKR03", "SKR04"] as const)("Buchung mit eigenem Satz, %s", (kr) => {
  const k = KONTO[kr];

  it("Steuerschlüssel VStAndere, Konto „Abziehbare Vorsteuer“", () => {
    expect(inputTaxCode(780)).toBe("VStAndere");
    expect(inputTaxCode(1)).toBe("VStAndere");
    expect(() => inputTaxCode(2501)).toThrow(RangeError);
    expect(vorsteuerKonto(kr, 780)).toBe(k.andere);
    expect(vorsteuerKonto(kr, 1900)).toBe(k.vorsteuer19);
    expect(ACCOUNTS[kr].vorsteuer.andere).toBe(k.andere);
  });

  it("19 % und 7,8 % auf einem Beleg: je Satz das eigene Vorsteuerkonto", () => {
    const lines = documentPosting(
      totals([
        { rate: 1900, base: 10_000, tax: 1_900 },
        { rate: 780, base: 25_000, tax: 1_950 },
      ]),
      "wareneinkauf",
      kr,
      "einzelunternehmen",
      "bank",
    );
    expect(lines).toEqual([
      { account: k.wareneinkauf, debit: 10_000, credit: 0, taxCode: "VSt19" },
      { account: k.vorsteuer19, debit: 1_900, credit: 0, taxCode: "VSt19" },
      { account: k.wareneinkauf, debit: 25_000, credit: 0, taxCode: "VStAndere" },
      { account: k.andere, debit: 1_950, credit: 0, taxCode: "VStAndere" },
      { account: k.verbindlichkeiten, debit: 0, credit: 38_850, taxCode: null },
    ]);
  });

  it.each(["ist", "soll"] as const)("Kz 66 zählt die Vorsteuer zum eigenen Satz (%s), auch die Minderung einer Gutschrift", (versteuerung: Versteuerung) => {
    const rechnung = documentPosting(totals([{ rate: 780, base: 25_000, tax: 1_950 }]), "wareneinkauf", kr, "einzelunternehmen", "bank");
    const gutschrift = documentPosting(totals([{ rate: 780, base: -5_000, tax: -390 }]), "wareneinkauf", kr, "einzelunternehmen", "bank");
    expect(kennzahlenAusJournal(kr, versteuerung, [rechnung]).kz66).toBe(1_950);
    expect(kennzahlenAusJournal(kr, versteuerung, [rechnung, gutschrift]).kz66).toBe(1_560);
  });

  it("ohne Vorsteuerabzug brutto als Aufwand, nichts in Kz 66", () => {
    const lines = documentPosting(totals([{ rate: 780, base: 25_000, tax: 1_950 }]), "wareneinkauf", kr, "einzelunternehmen", "bank", false);
    expect(lines).toEqual([
      { account: k.wareneinkauf, debit: 26_950, credit: 0, taxCode: "keineVSt" },
      { account: k.verbindlichkeiten, debit: 0, credit: 26_950, taxCode: null },
    ]);
    expect(kennzahlenAusJournal(kr, "soll", [lines]).kz66).toBe(0);
  });

  it("16 % und 5 % (2. Halbjahr 2020) stehen mit eigenem Schlüssel auf eigenen Konten (1575/1568, 1405/1403), Kz 66", () => {
    expect([inputTaxCode(1600), inputTaxCode(500)]).toEqual(["VSt16", "VSt5"]);
    const lines = documentPosting(
      totals([
        { rate: 1600, base: 10_000, tax: 1_600 },
        { rate: 500, base: 20_000, tax: 1_000 },
      ]),
      "wareneinkauf",
      kr,
      "einzelunternehmen",
      "bank",
    );
    expect(lines).toEqual([
      { account: k.wareneinkauf, debit: 10_000, credit: 0, taxCode: "VSt16" },
      { account: k.vorsteuer16, debit: 1_600, credit: 0, taxCode: "VSt16" },
      { account: k.wareneinkauf, debit: 20_000, credit: 0, taxCode: "VSt5" },
      { account: k.vorsteuer5, debit: 1_000, credit: 0, taxCode: "VSt5" },
      { account: k.verbindlichkeiten, debit: 0, credit: 32_600, taxCode: null },
    ]);
    expect(kennzahlenAusJournal(kr, "soll", [lines]).kz66).toBe(2_600);
  });

  it("die Anlage EÜR zeigt sie als Vorsteuer", () => {
    expect(euerZuordnung(kr, k.andere)).toBe("vorsteuer");
  });

  it("§ 13b lehnt einen eigenen Satz ab", () => {
    expect(() =>
      documentPosting(totals([{ rate: 780, base: 10_000, tax: 780 }]), "beratung", kr, "einzelunternehmen", "bank", true, undefined, 0, "eu"),
    ).toThrow(RangeError);
  });

  it("Aufteilung: je Position der Steuerschlüssel, die Vorsteuer zum eigenen Satz auf „Abziehbare Vorsteuer“", () => {
    const lines = documentSplitPosting(
      totals([{ rate: 780, base: 30_000, tax: 2_340 }]),
      [
        { category: "wareneinkauf", taxRate: 780, net: 25_000, tax: 1_950 },
        { category: "buero", taxRate: 780, net: 5_000, tax: 390 },
      ],
      kr,
      "einzelunternehmen",
      "bank",
    );
    expect(lines.filter((l) => l.account === k.andere)).toEqual([{ account: k.andere, debit: 2_340, credit: 0, taxCode: "VStAndere" }]);
    expect(lines.filter((l) => l.taxCode === "VStAndere" && l.account !== k.andere).reduce((s, l) => s + l.debit, 0)).toBe(30_000);
  });

  it("Skonto erhalten mindert die Vorsteuer auf demselben Konto", () => {
    // 2 % Skonto auf 269,50 €: 5,39 € weniger gezahlt, davon 0,39 € Vorsteuer
    const lines = documentWriteOffPosting(totals([{ rate: 780, base: 25_000, tax: 1_950 }]), -539, kr, true);
    expect(lines).toContainEqual({ account: k.andere, debit: 0, credit: 39, taxCode: "VStAndere" });
    expect(kennzahlenAusJournal(kr, "soll", [lines]).kz66).toBe(-39);
  });
});

// § 13b und Erwerb buchen nur 19 % und 7 % (document-posting.ts); auch für eine Leistung im 2. Halbjahr 2020 bleibt es wie vor
// #696 dabei, 16 % und 5 % dort sind #2171
describe("§ 13b und Erwerb: Vorgaben 19 % und 7 % unabhängig vom Tag der Leistung", () => {
  const rc = { datum: "2020-11-10", averageTaxRateApplies: false, vorsteuerAbzug: true, reverseCharge: "eu", currency: "EUR", category: "beratung" };
  it("19 % im November 2020 ist bei § 13b kein eigener Satz", () => {
    expect(istEigenerSatz(1900, "2020-11-10", true)).toBe(false);
    expect(eigenerSatzProblem({ ...rc, rates: [1900, 700] })).toBeNull();
  });
  it("16 % lehnt § 13b ab, mit Meldung statt Abbruch beim Buchen", () => {
    expect(istEigenerSatz(1600, "2020-11-10", true)).toBe(true);
    expect(eigenerSatzProblem({ ...rc, rates: [1600] })).toBe("Bei § 13b und innergemeinschaftlichem Erwerb gelten nur der Regelsatz und der ermäßigte Satz.");
  });
  it("die Vorgaben bei § 13b sind 19 % und 7 %, auch 2020", () => {
    expect(steuersatzVorgaben("2020-11-10", true).map((zeile) => zeile.satz)).toEqual([1900, 700]);
    expect(steuersatzVorgaben("2026-11-20", true).map((zeile) => zeile.satz)).toEqual([1900, 700]);
  });
});
