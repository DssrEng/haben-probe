import { describe, expect, it } from "vitest";
import {
  ausstehendeSaetze,
  satzBeimVerlassen,
  satzDatum,
  satzFeldFehler,
  satzVorgaben,
  satzZeilen,
  durchschnittssatzBestaetigt,
  bestaetigterSatzBeimLaden,
} from "./steuersatz-feld.ts";

/*
 * Das Steuersatz-Feld am Eingangsbeleg (#696) ohne React: welche Zeilen die Liste beim Tippen zeigt und was das Verlassen
 * übernimmt. Bedienung im Browser: e2e/steuersatz.spec.ts.
 */

const HEUTE = "2026-09-15";
const vorgaben = satzVorgaben({ datum: HEUTE });
const zeilen = (text: string, getippt = true, eigenerSatz = true) => satzZeilen(text, vorgaben, getippt, eigenerSatz).map((z) => [z.rate, z.neu]);

describe("satzVorgaben", () => {
  it("19, 7 und 0 % mit Zeile darunter; bei § 13b ohne 0 %", () => {
    expect(vorgaben.map((z) => [z.rate, z.meta])).toEqual([
      [1900, "Regelsatz"],
      [700, "Ermäßigt"],
      [0, "Ohne Umsatzsteuer"],
    ]);
    expect(satzVorgaben({ datum: HEUTE, ohneNull: true }).map((z) => z.rate)).toEqual([1900, 700]);
  });

  it("nimmt die eigenen Sätze des Belegs dazu, gekennzeichnet, je einmal", () => {
    expect(satzVorgaben({ datum: HEUTE, weitere: [780, 1900, 780] }).map((z) => [z.rate, z.meta])).toEqual([
      [1900, "Regelsatz"],
      [700, "Ermäßigt"],
      [0, "Ohne Umsatzsteuer"],
      [780, "Eigener Satz, § 24 UStG"],
    ]);
  });
});

describe("satzZeilen beim Tippen", () => {
  it("ohne Eingabe seit dem Öffnen alle Sätze", () => {
    expect(zeilen("19 %", false)).toEqual([
      [1900, false],
      [700, false],
      [0, false],
    ]);
  });

  it("„1“: zuerst die passende Vorgabe 19 %, der eigene Satz 1 % als letzte Zeile", () => {
    expect(zeilen("1")).toEqual([
      [1900, false],
      [100, true],
    ]);
  });

  it("„7“ ist die Vorgabe; „7,8“ und „7.8“ der eigene Satz", () => {
    expect(zeilen("7")).toEqual([[700, false]]);
    expect(zeilen("7,8")).toEqual([[780, true]]);
    expect(zeilen("7.8 %")).toEqual([[780, true]]);
  });

  it("„0“ ist die Vorgabe, „0,5“ ein eigener Satz", () => {
    expect(zeilen("0")).toEqual([[0, false]]);
    expect(zeilen("0,5")).toEqual([[50, true]]);
  });

  it("über 25 % oder keine Zahl: keine Zeile", () => {
    expect(zeilen("26")).toEqual([]);
    expect(zeilen("x")).toEqual([]);
  });

  it("ohne freien Text (§ 13b) nur die Vorgaben", () => {
    expect(zeilen("1", true, false)).toEqual([[1900, false]]);
    expect(zeilen("7,8", true, false)).toEqual([]);
  });

  it("ein eigener Satz, den der Beleg schon hat, steht als Vorgabe, nicht noch einmal neu", () => {
    const mitBeleg = satzVorgaben({ datum: HEUTE, weitere: [780] });
    expect(satzZeilen("7,8", mitBeleg, true, true).map((z) => [z.rate, z.neu])).toEqual([[780, false]]);
  });
});

describe("satzBeimVerlassen: nur Eindeutiges, sonst zurück", () => {
  it("leer oder unverändert stellt den Wert wieder her", () => {
    expect(satzBeimVerlassen("", vorgaben, 1900, true)).toEqual({ zurueck: true });
    expect(satzBeimVerlassen("19 %", vorgaben, 1900, true)).toEqual({ zurueck: true });
  });

  it("eine Vorgabe genau getippt gilt, auch wenn ein eigener Satz mit derselben Ziffer anfinge", () => {
    expect(satzBeimVerlassen("7", vorgaben, 1900, true)).toEqual({ satz: 700 });
    expect(satzBeimVerlassen("19", vorgaben, 700, true)).toEqual({ satz: 1900 });
    expect(satzBeimVerlassen("0", vorgaben, 1900, true)).toEqual({ satz: 0 });
  });

  it("ein eigener Satz ohne passende Vorgabe gilt", () => {
    expect(satzBeimVerlassen("7,8", vorgaben, 1900, true)).toEqual({ satz: 780 });
    expect(satzBeimVerlassen("5,5 %", vorgaben, 1900, true)).toEqual({ satz: 550 });
    expect(satzBeimVerlassen("25", vorgaben, 1900, true)).toEqual({ satz: 2500 });
  });

  it("nicht eindeutig springt still auf den vorigen Satz zurück, ohne Fehlertext und ohne Aufzählung", () => {
    // „1“ passt auf 19 % und 1 %: nie still 1 %, sondern der bisherige Satz
    expect(satzBeimVerlassen("1", vorgaben, 700, true)).toEqual({ zurueck: true });
    expect(satzBeimVerlassen("7,825", vorgaben, 1900, true)).toEqual({ zurueck: true });
    expect(satzBeimVerlassen("abc", vorgaben, 1900, true)).toEqual({ zurueck: true });
  });

  it("über 25 % bleibt stehen, damit das Feld ihn als ungültig zeigt (Vorgabe des Maintainers)", () => {
    expect(satzBeimVerlassen("26", vorgaben, 1900, true)).toEqual({ satz: 2600 });
    expect(satzBeimVerlassen("25,01", vorgaben, 1900, true)).toEqual({ satz: 2501 });
    expect(satzBeimVerlassen("100 %", vorgaben, 1900, true)).toEqual({ satz: 10_000 });
  });

  it("eindeutig ist auch ein eigener Satz, der keine Vorgabe beginnt („16“)", () => {
    expect(satzBeimVerlassen("16", vorgaben, 1900, true)).toEqual({ satz: 1600 });
  });

  it("ohne freien Text (§ 13b) springt ein eigener Satz zurück", () => {
    expect(satzBeimVerlassen("7,8", satzVorgaben({ datum: HEUTE, ohneNull: true }), 1900, false)).toEqual({ zurueck: true });
  });
});

describe("satzFeldFehler", () => {
  it("über 25 % ist das Feld rot: „Höchstens 25 %.“; sonst kein Fehler", () => {
    expect(satzFeldFehler(2600)).toBe("Höchstens 25 %.");
    expect(satzFeldFehler(2501)).toBe("Höchstens 25 %.");
    expect([2500, 780, 1900, 0].map(satzFeldFehler)).toEqual([null, null, null, null]);
  });
});

describe("Vorgaben nach dem Tag der Leistung (§ 27 Abs. 1 UStG)", () => {
  const zeilenAm = (datum: string) => satzVorgaben({ datum }).map((z) => [z.rate, z.meta]);

  it("im 2. Halbjahr 2020 16 % und 5 % mit ihrem Zeitraum, davor und danach 19 % und 7 %", () => {
    expect(zeilenAm("2020-06-30")).toEqual([
      [1900, "Regelsatz"],
      [700, "Ermäßigt"],
      [0, "Ohne Umsatzsteuer"],
    ]);
    expect(zeilenAm("2020-07-01")).toEqual([
      [1600, "Regelsatz 01.07.–31.12.2020"],
      [500, "Ermäßigt 01.07.–31.12.2020"],
      [0, "Ohne Umsatzsteuer"],
    ]);
    expect(zeilenAm("2020-12-31").map(([rate]) => rate)).toEqual([1600, 500, 0]);
    expect(zeilenAm("2021-01-01").map(([rate]) => rate)).toEqual([1900, 700, 0]);
  });

  it("„16“ ist im 2. Halbjahr 2020 die Vorgabe, danach ein eigener Satz", () => {
    expect(satzZeilen("16", satzVorgaben({ datum: "2020-10-01" }), true, true).map((z) => [z.rate, z.neu])).toEqual([[1600, false]]);
    expect(satzZeilen("16", satzVorgaben({ datum: HEUTE }), true, true).map((z) => [z.rate, z.neu])).toEqual([[1600, true]]);
  });

  it("maßgeblich ist das Ende der Leistung, sonst ihr Anfang, sonst das Belegdatum", () => {
    expect(satzDatum({ documentDate: "2021-01-15", serviceFrom: "2020-11-01", serviceTo: "2020-11-30" })).toBe("2020-11-30");
    expect(satzDatum({ documentDate: "2021-01-15", serviceFrom: "2020-12-01", serviceTo: "" })).toBe("2020-12-01");
    expect(satzDatum({ documentDate: "2020-12-31", serviceFrom: "", serviceTo: "" })).toBe("2020-12-31");
  });
});

// Die Bestätigung § 24 gilt dem Satz, für den sie gesetzt wurde (#696): Ein anderer eigener Satz danach braucht eine neue
describe("Bestätigung des Durchschnittssatzes", () => {
  const datum = "2026-11-20";
  it("gilt für den bestätigten eigenen Satz", () => {
    expect(durchschnittssatzBestaetigt(780, [1900, 780], datum)).toBe(true);
  });
  it("gilt nicht mehr, wenn der eigene Satz danach ein anderer ist: 7,8 % bestätigt, dann 20 %", () => {
    expect(durchschnittssatzBestaetigt(780, [1900, 2000], datum)).toBe(false);
  });
  it("gilt nicht ohne Haken und nicht ohne eigenen Satz", () => {
    expect(durchschnittssatzBestaetigt(null, [780], datum)).toBe(false);
    expect(durchschnittssatzBestaetigt(780, [1900, 700], datum)).toBe(false);
  });
  it("richtet sich nach dem Tag der Leistung: 16 % bestätigt gilt 2026, im 2. Halbjahr 2020 ist 16 % kein eigener Satz", () => {
    expect(durchschnittssatzBestaetigt(1600, [1600], datum)).toBe(true);
    expect(durchschnittssatzBestaetigt(1600, [1600], "2020-11-10")).toBe(false);
  });
  it("der Satz eines gespeicherten Belegs mit Haken: der eigene am Tag der Leistung, sonst keiner", () => {
    expect(bestaetigterSatzBeimLaden(true, [1900, 780], datum)).toBe(780);
    expect(bestaetigterSatzBeimLaden(false, [1900, 780], datum)).toBeNull();
    expect(bestaetigterSatzBeimLaden(true, [1900, 700], datum)).toBeNull();
  });
});

// Welche Sätze warten in der Summenzeile auf die Bestätigung § 24 (#696)
describe("ausstehendeSaetze", () => {
  const zeilen = [
    { taxRate: 1900, abziehbar: true },
    { taxRate: 780, abziehbar: true },
  ];
  const offen = { gebucht: false, bestaetigt: false, reverseCharge: false, datum: "2026-11-20", zeilen };
  it("ein unbestätigter eigener Satz wartet", () => {
    expect(ausstehendeSaetze(offen)).toEqual([780]);
  });
  it("bestätigt wartet nichts", () => {
    expect(ausstehendeSaetze({ ...offen, bestaetigt: true })).toEqual([]);
  });
  it("ohne abziehbaren Teil wartet nichts, etwa beim Kleinunternehmer", () => {
    expect(ausstehendeSaetze({ ...offen, zeilen: [{ taxRate: 780, abziehbar: false }] })).toEqual([]);
  });
  it("ein gebuchter Beleg wartet nicht mehr: 19 % im November 2020, vor dem Update gebucht, zeigt die gebuchte Vorsteuer", () => {
    expect(ausstehendeSaetze({ ...offen, gebucht: true, datum: "2020-11-10", zeilen: [{ taxRate: 1900, abziehbar: true }] })).toEqual([]);
    expect(ausstehendeSaetze({ ...offen, datum: "2020-11-10", zeilen: [{ taxRate: 1900, abziehbar: true }] })).toEqual([1900]);
  });
});

describe("§ 13b im 2. Halbjahr 2020", () => {
  it("bietet 19 % und 7 % an wie bisher", () => {
    expect(satzVorgaben({ datum: "2020-11-10", ohneNull: true }).map((zeile) => zeile.rate)).toEqual([1900, 700]);
  });
});
