import { describe, expect, it } from "vitest";
import { kursFuerSpeichern } from "./-beleg-pruefung.ts";

// Ein Formular mit übernommenem USt-Kurs schickt ihn nicht zurück, solange er unverändert im Feld steht (#2138): Stellt
// Haben den Beleg inzwischen um, würde der alte Kurs sonst als eigener Kurs gespeichert
describe("Kurs, den das Belegformular speichert (#2138)", () => {
  it("unveränderter übernommener USt-Kurs: kein Kurs, der Server ermittelt ihn neu", () => {
    expect(kursFuerSpeichern({ exchangeRate: "1,15", exchangeRateGeladen: "1.150000" })).toBeNull();
    expect(kursFuerSpeichern({ exchangeRate: " 1,1500 ", exchangeRateGeladen: "1.150000" })).toBeNull();
  });

  it("geänderter Kurs, eigener Kurs und leeres Feld: wie eingegeben", () => {
    expect(kursFuerSpeichern({ exchangeRate: "1,1202", exchangeRateGeladen: "1.150000" })).toBe("1,1202");
    // Ohne übernommenen USt-Kurs beim Öffnen (eigener Kurs, Tageskurs oder noch keiner)
    expect(kursFuerSpeichern({ exchangeRate: "1,15", exchangeRateGeladen: null })).toBe("1,15");
    expect(kursFuerSpeichern({ exchangeRate: "", exchangeRateGeladen: "1.150000" })).toBe("");
  });
});
