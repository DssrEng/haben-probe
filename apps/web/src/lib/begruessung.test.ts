import { describe, expect, it } from "vitest";
import { ermutigung, gruss, SAETZE, vorname } from "./begruessung.ts";

describe("vorname", () => {
  it("nimmt das erste Wort des Namens, ohne Titel", () => {
    expect(vorname("Erika Musterfrau")).toBe("Erika");
    expect(vorname("  Erika  ")).toBe("Erika");
    expect(vorname("Dr. Erika Musterfrau")).toBe("Erika");
    expect(vorname("Prof. Dr. Hans-Peter Muster")).toBe("Hans-Peter");
  });

  it("gibt ohne brauchbaren Namen null", () => {
    expect(vorname("")).toBeNull();
    expect(vorname("   ")).toBeNull();
    expect(vorname("erika@example.org")).toBeNull();
    expect(vorname("Dr.")).toBeNull();
  });
});

describe("gruss", () => {
  // Winterzeit: deutsche Zeit ist UTC+1
  const um = (stunde: number) => new Date(Date.UTC(2026, 11, 2, stunde - 1, 30));

  it("grüßt nach der Stunde in Deutschland, nicht nach der Zeitzone des Servers", () => {
    expect(gruss("Erika Musterfrau", um(5))).toBe("Guten Morgen, Erika");
    expect(gruss("Erika Musterfrau", um(10))).toBe("Guten Morgen, Erika");
    expect(gruss("Erika Musterfrau", um(11))).toBe("Hallo, Erika");
    expect(gruss("Erika Musterfrau", um(17))).toBe("Hallo, Erika");
    expect(gruss("Erika Musterfrau", um(18))).toBe("Guten Abend, Erika");
    expect(gruss("Erika Musterfrau", um(22))).toBe("Guten Abend, Erika");
    expect(gruss("Erika Musterfrau", new Date(Date.UTC(2026, 11, 2, 23, 30)))).toBe("Hallo, Erika");
    expect(gruss("Erika Musterfrau", um(4))).toBe("Hallo, Erika");
  });

  it("lässt den Namen weg, wenn es keinen Vornamen gibt", () => {
    expect(gruss("erika@example.org", um(9))).toBe("Guten Morgen");
  });
});

describe("ermutigung", () => {
  const am = (tag: string) => new Date(`${tag}T12:00:00+01:00`);

  it("sagt „alles erledigt“, wenn nichts ansteht, vor jedem anderen Anlass", () => {
    expect(ermutigung(am("2026-01-01"), true)).toBe("Alles erledigt. Genieß den Moment!");
  });

  it("kennt Jahreswechsel, Jahresende und Monatsanfang", () => {
    expect(ermutigung(am("2027-01-01"))).toBe("Neues Jahr, neuer Schwung. Schön, dass du da bist.");
    expect(ermutigung(am("2027-01-07"))).toBe("Neues Jahr, neuer Schwung. Schön, dass du da bist.");
    expect(ermutigung(am("2026-12-15"))).toBe("Das Jahr ist fast geschafft. Gut gemacht!");
    expect(ermutigung(am("2026-12-31"))).toBe("Das Jahr ist fast geschafft. Gut gemacht!");
    expect(ermutigung(am("2026-12-02"))).toBe("Neuer Monat, frischer Start.");
  });

  it("kennt Wochenanfang und Wochenende", () => {
    expect(ermutigung(am("2026-11-16"))).toBe("Guter Start in die Woche!");
    expect(ermutigung(am("2026-11-20"))).toBe("Fast Wochenende. Schön, dass du noch vorbeischaust.");
  });

  it("nimmt sonst einen allgemeinen Satz, den ganzen Tag denselben und am nächsten einen anderen", () => {
    const morgens = ermutigung(new Date("2026-11-17T06:00:00+01:00"));
    expect(SAETZE).toContain(morgens);
    expect(ermutigung(new Date("2026-11-17T23:30:00+01:00"))).toBe(morgens);
    expect(ermutigung(am("2026-11-18"))).not.toBe(morgens);
  });

  it("enthält keine Zahlen", () => {
    const tage = Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i, 12)));
    for (const tag of tage) expect(ermutigung(tag)).not.toMatch(/\d/);
  });
});
