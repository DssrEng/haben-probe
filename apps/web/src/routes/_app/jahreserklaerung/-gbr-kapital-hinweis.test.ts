import { formatEuro } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { ohneSchluesselHinweis, ohneZuordnungHinweis } from "./-gbr-kapital.tsx";

// Der Abschnitt holt Server-Funktionen; hier zählen nur die Sätze
vi.mock("../../../server/functions/gbr.ts", () => ({ saveGbrCapitalOpeningsFn: vi.fn() }));

/* Was im Kapitalkonto fehlt, nennt die Seite mit Jahr (und Betrag), statt es still wegzulassen (#2540) */

describe("Hinweise zum Kapitalkonto", () => {
  it("nennt Jahre ohne Verteilungsschlüssel", () => {
    expect(ohneSchluesselHinweis([])).toBeNull();
    expect(ohneSchluesselHinweis([2024, 2025])).toContain("(2024, 2025)");
  });

  it("nennt Einlagen und Entnahmen ohne Gesellschafter je Jahr mit Betrag", () => {
    expect(ohneZuordnungHinweis([])).toBeNull();
    const hinweis = ohneZuordnungHinweis([
      { year: 2024, einlagen: 11_900, entnahmen: 0 },
      { year: 2025, einlagen: 0, entnahmen: 35_700 },
    ]);
    expect(hinweis).toContain(`2024: Einlagen ${formatEuro(11_900)}, Entnahmen ${formatEuro(0)}`);
    expect(hinweis).toContain(`2025: Einlagen ${formatEuro(0)}, Entnahmen ${formatEuro(35_700)}`);
    expect(hinweis).toContain("unter „Einlagen und Entnahmen zuordnen“");
  });
});
