import { describe, expect, it } from "vitest";
import { postenKacheln } from "./konten-kacheln.ts";

const saldo = { forderungen: 595_00, verbindlichkeiten: 238_00 };

describe("postenKacheln", () => {
  it.each([
    ["SKR03", "Forderungen (1400)", "Verbindlichkeiten (1600)"],
    ["SKR04", "Forderungen (1200)", "Verbindlichkeiten (3300)"],
  ] as const)("ohne Vortrag (%s): nach dem Konto benannt, mit den offenen Posten, wo sie abweichen", (kontenrahmen, forderungen, verbindlichkeiten) => {
    // Rechnung 1.190,00 € und Beleg 130,90 € aus dem Vorjahr sind noch offen, stehen aber nicht auf den Konten
    const kacheln = postenKacheln({ kontenrahmen, vortrag: false, saldo, offen: { forderungen: 1_785_00, verbindlichkeiten: 368_90 } });
    expect(kacheln).toEqual([
      {
        label: forderungen,
        wert: 595_00,
        hinweis: "Saldo ohne Vortrag aus dem Vorjahr",
        offen: { betrag: 1_785_00, anker: "receivables" },
      },
      {
        label: verbindlichkeiten,
        wert: 238_00,
        hinweis: "Saldo ohne Vortrag aus dem Vorjahr",
        offen: { betrag: 368_90, anker: "payables" },
      },
    ]);
    expect(kacheln.map((k) => k.label).join()).not.toMatch(/Offene/);
  });

  it("ohne Vortrag: kein Verweis, wo Saldo und offene Posten gleich sind; auch 0,00 € offen ist eine Abweichung", () => {
    const kacheln = postenKacheln({ kontenrahmen: "SKR03", vortrag: false, saldo, offen: { forderungen: 595_00, verbindlichkeiten: 0 } });
    expect(kacheln.map((k) => k.offen)).toEqual([null, { betrag: 0, anker: "payables" }]);
  });

  it.each(["SKR03", "SKR04"] as const)("mit Vortrag (GmbH, UG, %s): Namen und Zahlen wie bisher", (kontenrahmen) => {
    expect(postenKacheln({ kontenrahmen, vortrag: true, saldo, offen: null })).toEqual([
      { label: "Offene Forderungen", wert: 595_00, hinweis: "Rechnungen noch nicht bezahlt", offen: null },
      { label: "Offene Verbindlichkeiten", wert: 238_00, hinweis: "Belege noch nicht bezahlt", offen: null },
    ]);
  });
});
