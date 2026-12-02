import { describe, expect, it } from "vitest";
import { ergebnisSatz } from "./-auswertungen-satz.ts";

// Der Satz formuliert nur: `gewinn` ist der EÜR-Gewinn der Gewinn-Karte (Zufluss/Abfluss, brutto laut EÜR).
// Das Ist/Soll-Verfahren (Versteuerung) ändert diesen Gewinn nicht, deshalb gibt es dafür keinen Parameter.
// Im Text steht vor „€“ ein geschütztes Leerzeichen ( ), wie bei formatEuro.

const JETZT = 2026;
const EUER = " Gewinn gemacht (Einnahmen minus Ausgaben nach Zahlung, EÜR).";
const EUER_VERLUST = " Verlust gemacht (Einnahmen minus Ausgaben nach Zahlung, EÜR).";

const satz = (gewinn: number, optionen: Partial<Parameters<typeof ergebnisSatz>[0]> = {}): string =>
  ergebnisSatz({
    jahr: JETZT,
    aktuellesJahr: JETZT,
    gewinn,
    totalEinnahmen: 500_000,
    totalAusgaben: 500_000 - gewinn,
    gesellschaft: false,
    ...optionen,
  });

const leer = { totalEinnahmen: 0, totalAusgaben: 0 };

describe("ergebnisSatz: Einzelunternehmen", () => {
  it("nennt im aktuellen Jahr den Gewinn mit „bisher“", () => {
    expect(satz(1_234_567)).toBe(`2026 hast du bisher 12.345,67 €${EUER}`);
  });

  it("nennt im Vorjahr den Gewinn ohne „bisher“", () => {
    expect(satz(1_234_567, { jahr: 2025 })).toBe(`2025 hast du 12.345,67 €${EUER}`);
  });

  it("nennt bei negativem Gewinn den Verlust ohne Minus", () => {
    expect(satz(-250_000)).toBe(`2026 hast du bisher 2.500,00 €${EUER_VERLUST}`);
  });

  it("nennt den Verlust im Vorjahr ohne „bisher“", () => {
    expect(satz(-250_000, { jahr: 2025 })).toBe(`2025 hast du 2.500,00 €${EUER_VERLUST}`);
  });

  it("sagt bei Gewinn 0 mit Buchungen, dass sich beides ausgleicht", () => {
    expect(satz(0, { totalEinnahmen: 100_000, totalAusgaben: 100_000 })).toBe(
      "2026 hast du bisher weder Gewinn noch Verlust gemacht: Einnahmen und Ausgaben nach Zahlung gleichen sich aus.",
    );
    expect(satz(0, { jahr: 2025, totalEinnahmen: 100_000, totalAusgaben: 100_000 })).toBe(
      "2025 hast du weder Gewinn noch Verlust gemacht: Einnahmen und Ausgaben nach Zahlung gleichen sich aus.",
    );
  });

  it("gilt auch bei Gewinn 0 mit nur Ausgaben oder nur Einnahmen als Buchung", () => {
    expect(satz(0, { totalEinnahmen: 0, totalAusgaben: 1 })).toContain("weder Gewinn noch Verlust");
    expect(satz(0, { totalEinnahmen: 1, totalAusgaben: 0 })).toContain("weder Gewinn noch Verlust");
  });

  it("sagt ohne Buchungen im aktuellen Jahr, dass noch nichts gebucht ist", () => {
    expect(satz(0, leer)).toBe("Für 2026 sind noch keine Einnahmen oder Ausgaben gebucht.");
  });

  it("behandelt ein Folgejahr mit Buchungen wie das laufende („bisher“)", () => {
    expect(satz(1_234_567, { jahr: 2027 })).toBe(`2027 hast du bisher 12.345,67 €${EUER}`);
  });

  it("sagt ohne Buchungen im Vorjahr, dass es nichts gibt", () => {
    expect(satz(0, { ...leer, jahr: 2025 })).toBe("Für 2025 gibt es keine Einnahmen oder Ausgaben.");
  });
});

describe("ergebnisSatz: Euro-Format in Cent", () => {
  it("formatiert 1 Cent als 0,01 €", () => {
    expect(satz(1)).toBe(`2026 hast du bisher 0,01 €${EUER}`);
  });

  it("formatiert −1 Cent als Verlust von 0,01 €", () => {
    expect(satz(-1)).toBe(`2026 hast du bisher 0,01 €${EUER_VERLUST}`);
  });

  it("formatiert einen großen Betrag mit Tausenderpunkten", () => {
    expect(satz(123_456_789)).toBe(`2026 hast du bisher 1.234.567,89 €${EUER}`);
  });

  it("setzt im Verlustsatz nie ein Minus vor den Betrag", () => {
    for (const gewinn of [-1, -250_000, -123_456_789]) {
      expect(satz(gewinn)).not.toMatch(/-\d/);
      expect(satz(gewinn, { gesellschaft: true })).not.toMatch(/-\d/);
    }
  });
});

describe("ergebnisSatz: Gesellschaft (GmbH/UG, Gewinn zeigt der Jahresabschluss)", () => {
  const abschluss = "den Gewinn zeigt der Jahresabschluss.";

  it("nennt bei Überschuss, wie viel mehr eingenommen als ausgegeben wurde", () => {
    expect(satz(1_234_567, { gesellschaft: true })).toBe(`Nach Zahlung hast du 2026 bisher 12.345,67 € mehr eingenommen als ausgegeben; ${abschluss}`);
    expect(satz(1_234_567, { gesellschaft: true, jahr: 2025 })).toBe(`Nach Zahlung hast du 2025 12.345,67 € mehr eingenommen als ausgegeben; ${abschluss}`);
  });

  it("nennt bei negativem Saldo, wie viel mehr ausgegeben als eingenommen wurde", () => {
    expect(satz(-250_000, { gesellschaft: true })).toBe(`Nach Zahlung hast du 2026 bisher 2.500,00 € mehr ausgegeben als eingenommen; ${abschluss}`);
    expect(satz(-250_000, { gesellschaft: true, jahr: 2025 })).toBe(`Nach Zahlung hast du 2025 2.500,00 € mehr ausgegeben als eingenommen; ${abschluss}`);
  });

  it("sagt bei Saldo 0 mit Buchungen, dass beides gleich ist", () => {
    const buchungen = { gesellschaft: true, totalEinnahmen: 100_000, totalAusgaben: 100_000 };
    expect(satz(0, buchungen)).toBe(`Nach Zahlung hast du 2026 bisher genauso viel eingenommen wie ausgegeben; ${abschluss}`);
    expect(satz(0, { ...buchungen, jahr: 2025 })).toBe(`Nach Zahlung hast du 2025 genauso viel eingenommen wie ausgegeben; ${abschluss}`);
  });

  it("sagt ohne Buchungen dasselbe wie beim Einzelunternehmen", () => {
    expect(satz(0, { ...leer, gesellschaft: true })).toBe("Für 2026 sind noch keine Einnahmen oder Ausgaben gebucht.");
    expect(satz(0, { ...leer, gesellschaft: true, jahr: 2025 })).toBe("Für 2025 gibt es keine Einnahmen oder Ausgaben.");
  });
});
