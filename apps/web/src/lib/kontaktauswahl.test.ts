import { describe, expect, it } from "vitest";
import { GRUPPEN_AB, kontaktListe, nachName, ZULETZT_ANZAHL, zuletztVerwendet } from "./kontaktauswahl.ts";

interface Kontakt {
  name: string;
  nummer: string;
  ort: string;
  zuletzt?: string | null;
}

const k = (name: string, nummer: string, ort: string, zuletzt: string | null = null): Kontakt => ({ name, nummer, ort, zuletzt });
const felder = (c: Kontakt) => [c.name, c.nummer, c.ort];
const namenVon = (liste: readonly Kontakt[]) => liste.map((c) => c.name);

const KONTAKTE = [
  k("Zimmerei Ährenfeld", "K-1080", "Regensburg"),
  k("Übersetzungsbüro Özdemir", "K-1081", "Nürnberg", "2026-11-02T10:00:00Z"),
  k("atelier Fuchs", "K-1070", "Bremen"),
  k("Ärztehaus am Markt", "K-1090", "Hamburg", "2026-11-20T08:00:00Z"),
  k("Brandner Architekten", "K-1034", "München", "2026-11-28T09:30:00Z"),
  k("Hofbräu Events GmbH", "K-1060", "München"),
];

/** Genug Kontakte für die Gruppen: KONTAKTE und drei, die nie verwendet wurden */
const NEUN = [...KONTAKTE, k("Nordlicht Media", "K-1007", "Kiel"), k("Werkstatt Ostwind", "K-1066", "Rostock"), k("Elbe Verlag GmbH", "K-1073", "Dresden")];

describe("nachName", () => {
  it("sortiert A bis Z wie im Telefonbuch: Umlaut beim Grundbuchstaben, klein wie groß", () => {
    expect(namenVon(nachName(KONTAKTE))).toEqual([
      "Ärztehaus am Markt",
      "atelier Fuchs",
      "Brandner Architekten",
      "Hofbräu Events GmbH",
      "Übersetzungsbüro Özdemir",
      "Zimmerei Ährenfeld",
    ]);
  });

  it("zählt Ziffern als Zahl und lässt die Eingabe unverändert", () => {
    const liste = [k("Halle 10", "", ""), k("Halle 2", "", "")];
    expect(namenVon(nachName(liste))).toEqual(["Halle 2", "Halle 10"]);
    expect(namenVon(liste)).toEqual(["Halle 10", "Halle 2"]);
  });
});

describe("zuletztVerwendet", () => {
  it("nimmt nur verwendete Kontakte, den neuesten zuerst", () => {
    expect(namenVon(zuletztVerwendet(KONTAKTE))).toEqual(["Brandner Architekten", "Ärztehaus am Markt", "Übersetzungsbüro Özdemir"]);
  });

  it(`nimmt höchstens ${ZULETZT_ANZAHL}; bei gleichem Zeitpunkt entscheidet der Name`, () => {
    const viele = Array.from({ length: 8 }, (_, i) => k(`Kunde ${8 - i}`, "", "", "2026-11-01T00:00:00Z"));
    expect(namenVon(zuletztVerwendet(viele))).toEqual(["Kunde 1", "Kunde 2", "Kunde 3", "Kunde 4", "Kunde 5"]);
  });
});

describe("kontaktListe", () => {
  it("zeigt ohne Suche erst die zuletzt verwendeten, dann alle von A bis Z, unter zwei Überschriften", () => {
    const liste = kontaktListe(NEUN, "", felder, "kunde");
    expect(liste.gruppen).toEqual([
      { titel: "Zuletzt verwendet", anzahl: 3 },
      { titel: "Alle Kunden, A bis Z", anzahl: 9 },
    ]);
    expect(namenVon(liste.hits)).toEqual(["Brandner Architekten", "Ärztehaus am Markt", "Übersetzungsbüro Özdemir", ...namenVon(nachName(NEUN))]);
    expect(liste.total).toBe(9);
  });

  it(`zeigt die Gruppen erst ab ${GRUPPEN_AB} Kontakten; mit 8 eine Liste A bis Z ohne Überschrift und ohne Doppelte`, () => {
    expect(GRUPPEN_AB).toBe(9);
    const acht = NEUN.slice(0, 8);
    expect(kontaktListe(acht, "", felder, "kunde")).toEqual({ hits: nachName(acht), total: 8 });
    expect(kontaktListe(NEUN, "", felder, "kunde").gruppen?.map((g) => g.titel)).toEqual(["Zuletzt verwendet", "Alle Kunden, A bis Z"]);
  });

  it("nennt die Rolle in der Überschrift der ganzen Liste", () => {
    expect(kontaktListe(NEUN, "", felder, "lieferant").gruppen?.[1]?.titel).toBe("Alle Lieferanten, A bis Z");
  });

  it("lässt die Überschriften weg, wenn nichts verwendet ist", () => {
    const nie = NEUN.map((c) => ({ ...c, zuletzt: null }));
    expect(kontaktListe(nie, "  ", felder, "kunde")).toEqual({ hits: nachName(nie), total: 9 });
  });

  it("zeigt nach einer Suche alle Treffer unter einer Überschrift mit ihrer Zahl, ohne die zuletzt verwendeten", () => {
    const liste = kontaktListe(KONTAKTE, "mün", felder, "kunde");
    expect(namenVon(liste.hits)).toEqual(["Brandner Architekten", "Hofbräu Events GmbH"]);
    expect(liste.gruppen).toEqual([{ titel: "2 Treffer", anzahl: 2 }]);
    expect(kontaktListe(KONTAKTE, "K-1080", felder, "kunde").gruppen).toEqual([{ titel: "1 Treffer", anzahl: 1 }]);
  });

  it("stellt Treffer am Namensanfang vor die übrigen, die übrigen A bis Z", () => {
    const liste = kontaktListe([k("Café Brandt", "", ""), k("Brauerei", "", ""), k("Alte Brauerei", "", "")], "bra", felder, "kunde");
    expect(namenVon(liste.hits)).toEqual(["Brauerei", "Alte Brauerei", "Café Brandt"]);
  });

  it("begrenzt die Treffer nicht", () => {
    const viele = Array.from({ length: 120 }, (_, i) => k(`Kunde ${i}`, "", "Kiel"));
    const liste = kontaktListe(viele, "kiel", felder, "kunde");
    expect(liste.hits).toHaveLength(120);
    expect(liste.gruppen).toEqual([{ titel: "120 Treffer", anzahl: 120 }]);
    const tausend = Array.from({ length: 1200 }, (_, i) => k(`Kunde ${i}`, "", "Kiel"));
    expect(kontaktListe(tausend, "kiel", felder, "kunde").gruppen?.[0]?.titel).toBe("1.200 Treffer");
  });

  it("hat ohne Treffer keine Gruppe", () => {
    expect(kontaktListe(KONTAKTE, "xyz", felder, "kunde")).toEqual({ hits: [], total: 0, gruppen: [] });
  });
});
