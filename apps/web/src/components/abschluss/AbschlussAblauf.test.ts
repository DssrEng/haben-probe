import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AbschlussAblauf, abschlussStand, type AbschlussLage } from "./AbschlussAblauf.tsx";

/** Ein Jahr, das bereit zum Abschluss ist: keine Fehler, Angaben gespeichert, nichts mehr zurückzustellen */
const bereit: AbschlussLage = {
  year: 2025,
  closed: false,
  fehler: 0,
  steuern: { gespeichert: true, rueckstellungOffen: false },
  ebilanzGesendet: false,
  frist: "2026-12-31",
  fristAbgelaufen: false,
};

describe("Ablauf des Jahresabschlusses (#2115)", () => {
  it("offen: zuerst die offenen Punkte, die den Abschluss sperren", () => {
    expect(abschlussStand({ ...bereit, fehler: 2 })).toEqual({ schritt: 1, naechster: { text: "2 offene Punkte klären", ziel: "issues-heading" } });
    expect(abschlussStand({ ...bereit, fehler: 1, steuern: { gespeichert: false, rueckstellungOffen: false } }).naechster.text).toBe("Offenen Punkt klären");
  });

  it("offen: dann Hebesatz und Vorträge speichern und die Rückstellungen buchen", () => {
    expect(abschlussStand({ ...bereit, steuern: { gespeichert: false, rueckstellungOffen: false } })).toEqual({
      schritt: 2,
      naechster: { text: "Hebesatz und Verlustvorträge speichern", ziel: "steuern-heading" },
    });
    expect(abschlussStand({ ...bereit, steuern: { gespeichert: true, rueckstellungOffen: true } }).naechster.text).toBe("Steuerrückstellungen buchen");
  });

  it("offen und bereit: abschließen, wenn die Steuerberatung freigegeben hat", () => {
    expect(abschlussStand(bereit)).toEqual({
      schritt: 3,
      naechster: { text: "2025 abschließen, sobald die Steuerberatung den Abschluss freigegeben hat", ziel: "close-heading" },
    });
  });

  it("abgeschlossen: die E-Bilanz senden", () => {
    expect(abschlussStand({ ...bereit, closed: true })).toEqual({
      schritt: 4,
      naechster: { text: "E-Bilanz an das Finanzamt senden", ziel: "ebilanz-heading" },
    });
  });

  it("E-Bilanz gesendet: Hinterlegen bleibt offen, der Satz nennt nur die Frist", () => {
    const gesendet = { ...bereit, closed: true, ebilanzGesendet: true };
    expect(abschlussStand(gesendet)).toEqual({
      schritt: 5,
      naechster: { text: "Bilanz beim Unternehmensregister hinterlegen", ziel: "hinterlegung-heading", frist: "bis 31.12.2026" },
    });
    expect(abschlussStand({ ...gesendet, frist: "2025-12-31", fristAbgelaufen: true }).naechster.frist).toBe("die Frist lief am 31.12.2025 ab");
  });

  it("abgeschlossen ohne Hebesatz und Vorträge (#2119): Steuern ist wieder dran, Abschließen bleibt erledigt", () => {
    const ohne = { ...bereit, closed: true, steuern: { gespeichert: false, rueckstellungOffen: false } };
    expect(abschlussStand(ohne)).toEqual({
      schritt: 2,
      erledigt: [true, false, true, false, false],
      naechster: { text: "Hebesatz und Verlustvorträge speichern", ziel: "steuern-heading" },
    });
    expect(abschlussStand({ ...ohne, ebilanzGesendet: true }).erledigt).toEqual([true, false, true, true, false]);
  });

  it("zeigt die fünf Schritte und verlinkt den nächsten auf seinen Abschnitt", () => {
    const markup = renderToStaticMarkup(createElement(AbschlussAblauf, { lage: { ...bereit, closed: true, ebilanzGesendet: true } }));
    expect(markup).toContain('aria-label="Ablauf des Jahresabschlusses"');
    expect(markup.match(/<li/g)).toHaveLength(5);
    // Ob hinterlegt ist, weiß Haben nicht: kein Haken am letzten Schritt
    expect(markup.match(/\(erledigt\)/g)).toHaveLength(4);
    expect(markup).toMatch(/<li aria-current="step">.*Hinterlegen<\/li>/);
    expect(markup).toContain('Nächster Schritt: <a href="#hinterlegung-heading">Bilanz beim Unternehmensregister hinterlegen</a>, bis 31.12.2026');
  });
});
