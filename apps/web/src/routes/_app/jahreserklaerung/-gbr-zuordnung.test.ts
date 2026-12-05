import { formatEuro } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { formatDateTime } from "../../../lib/format.ts";
import { bewegungText, nachAbgabeHinweis, protokollText, zuordnungFehler } from "./-gbr-zuordnung.tsx";

// Der Abschnitt holt Server-Funktionen; hier zählen nur die Sätze
vi.mock("../../../server/functions/gbr.ts", () => ({ assignGbrPartnerFn: vi.fn() }));

/* Nachträgliche Zuordnung (#2540): Betrag der Buchung und Protokoll mit wer, wann, vorher und nachher */

const partners = [
  { number: 1, name: "Testperson A" },
  { number: 2, name: "Testperson B" },
];

describe("Zuordnung von Einlagen und Entnahmen", () => {
  it("nennt Einlage und Entnahme mit Betrag, nur was nicht null ist", () => {
    expect(bewegungText({ einlagen: 0, entnahmen: 11_900 })).toBe(`Entnahme ${formatEuro(11_900)}`);
    expect(bewegungText({ einlagen: 5_000, entnahmen: 0 })).toBe(`Einlage ${formatEuro(5_000)}`);
    expect(bewegungText({ einlagen: 5_000, entnahmen: 2_380 })).toBe(`Einlage ${formatEuro(5_000)}, Entnahme ${formatEuro(2_380)}`);
  });

  it("meldet am Feld, wenn kein oder derselbe Gesellschafter gewählt ist", () => {
    expect(zuordnungFehler(undefined, null)).toBe("Wähle den Gesellschafter der Einlage oder Entnahme.");
    expect(zuordnungFehler(2, 2)).toBe("Die Buchung ist diesem Gesellschafter schon zugeordnet.");
    expect(zuordnungFehler(1, 2)).toBeNull();
    expect(zuordnungFehler(1, null)).toBeNull();
  });

  // REVIEW-2540-zuordnung Punkt 2: vor dem Zuordnen in einem abgegebenen Jahr warnen, nicht sperren
  it("warnt in einem vermerkten Jahr, dass die Zuordnung die abgegebene Feststellung ändert", () => {
    expect(nachAbgabeHinweis(2025)).toBe(
      "Die Anlage EÜR 2025 ist als abgegeben vermerkt. Eine Zuordnung ändert danach Feststellung, Kapitalkonten und Vortrag ins Folgejahr; die Feststellung nennt die Abweichung vom abgegebenen Stand.",
    );
  });

  it("nennt im Protokoll Zeitpunkt, Person, nachher und vorher", () => {
    const createdAt = new Date("2026-02-03T10:15:00Z");
    const eintrag = { version: 2, partnerNumber: 1, previousPartnerNumber: 2, createdBy: "u1", createdByName: "Testnutzerin", createdAt };
    expect(protokollText(eintrag, partners)).toBe(`${formatDateTime(createdAt)}, Testnutzerin: Testperson A statt Testperson B`);
    const erste = { ...eintrag, version: 1, partnerNumber: 2, previousPartnerNumber: null, createdByName: null };
    expect(protokollText(erste, partners)).toBe(`${formatDateTime(createdAt)}, u1: Testperson B statt ohne Gesellschafter`);
    expect(protokollText({ ...eintrag, partnerNumber: 7 }, partners)).toContain("Nr. 7 statt Testperson B");
  });
});
