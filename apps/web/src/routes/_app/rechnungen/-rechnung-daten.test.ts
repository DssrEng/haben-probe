import type { InvoiceListStatus } from "@haben/core";
import { describe, expect, it } from "vitest";
import { naechsterSchritt } from "./-rechnung-daten.ts";

// #2113: genau ein Knopf der festgeschriebenen Rechnung ist die Hauptaktion, bei Erledigtem keiner
describe("Nächster Schritt einer festgeschriebenen Rechnung", () => {
  const schritt = (listStatus: InvoiceListStatus, versendet: boolean, mahnwesen = true) => naechsterSchritt({ listStatus, versendet, mahnwesen });

  it("senden, solange eine offene Rechnung, ein Storno oder eine Korrektur nicht per E-Mail ging", () => {
    for (const status of ["offen", "teilbezahlt", "storno", "korrektur"] as const) expect(schritt(status, false), status).toBe("senden");
    for (const status of ["offen", "teilbezahlt", "storno", "korrektur"] as const) expect(schritt(status, true), status).toBeNull();
  });

  it("mahnen, sobald die Rechnung überfällig ist und das Mahnwesen eingeschaltet, auch ohne Versand per E-Mail", () => {
    expect(schritt("ueberfaellig", true)).toBe("mahnen");
    expect(schritt("ueberfaellig", false)).toBe("mahnen");
    expect(schritt("ueberfaellig", true, false)).toBeNull();
    expect(schritt("ueberfaellig", false, false)).toBe("senden");
  });

  it("keiner bei bezahlten, ausgebuchten und stornierten Rechnungen", () => {
    for (const status of ["bezahlt", "ausgebucht", "storniert"] as const) {
      expect(schritt(status, false), status).toBeNull();
      expect(schritt(status, true), status).toBeNull();
    }
    expect(naechsterSchritt({ listStatus: null, versendet: false, mahnwesen: true })).toBeNull();
  });
});
