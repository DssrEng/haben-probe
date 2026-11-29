import { describe, expect, it } from "vitest";
import { auswahlTaste, type ListeZustand, listeSchritt, sprungStart, sprungZiel, TIPP_PAUSE_MS, tipptNoch, weiterTippen, type Zeile } from "./optionsliste.ts";

const zeile = (key: string, gesperrt = false): Zeile => ({ key, label: key, gesperrt });
const ZEILEN = [zeile("regulaer"), zeile("steuerfrei"), zeile("kleinunternehmer", true), zeile("drittland")];
const zu: ListeZustand = { offen: false, aktiv: -1 };
const offenAuf = (aktiv: number): ListeZustand => ({ offen: true, aktiv });
const kontext = { zeilen: ZEILEN, gewaehlt: 0, bleibtOffen: false };
const ohneMod = { alt: false, ctrl: false, meta: false };
const alt = { ...ohneMod, alt: true };

describe("listeSchritt: Probe", () => {
  it("öffnet beim gewählten Eintrag ohne Probe, woanders mit", () => {
    expect(listeSchritt(zu, { typ: "oeffnen", zeile: 0 }, kontext)).toEqual({ zustand: offenAuf(0) });
    expect(listeSchritt(zu, { typ: "oeffnen", zeile: 3 }, kontext)).toEqual({ zustand: offenAuf(3), probe: "drittland" });
  });

  it("zeigt beim Bewegen den Eintrag zur Probe, beim gewählten und gesperrten wieder den Wert", () => {
    expect(listeSchritt(offenAuf(0), { typ: "bewegen", zeile: 1 }, kontext).probe).toBe("steuerfrei");
    expect(listeSchritt(offenAuf(1), { typ: "bewegen", zeile: 0 }, kontext).probe).toBeNull();
    const gesperrt = listeSchritt(offenAuf(1), { typ: "bewegen", zeile: 2 }, kontext);
    expect(gesperrt).toEqual({ zustand: offenAuf(2), probe: null });
  });

  it("bewegt bei geschlossener Liste nichts", () => {
    expect(listeSchritt(zu, { typ: "bewegen", zeile: 1 }, kontext)).toEqual({ zustand: zu });
  });

  it("Esc beendet die Probe ohne Übernahme und schließt", () => {
    const probe = listeSchritt(offenAuf(0), { typ: "bewegen", zeile: 3 }, kontext);
    expect(listeSchritt(probe.zustand, { typ: "abbrechen" }, kontext)).toEqual({ zustand: zu, probe: null });
  });

  it("übernimmt, beendet die Probe und schließt", () => {
    expect(listeSchritt(offenAuf(3), { typ: "waehlen", zeile: 3 }, kontext)).toEqual({ zustand: zu, probe: null, gewaehlt: "drittland" });
  });

  it("bleibt mit bleibtOffen nach der Wahl offen, Tab schließt trotzdem", () => {
    const offen = { ...kontext, bleibtOffen: true };
    expect(listeSchritt(offenAuf(1), { typ: "waehlen", zeile: 1 }, offen)).toEqual({ zustand: offenAuf(1), probe: null, gewaehlt: "steuerfrei" });
    expect(listeSchritt(offenAuf(1), { typ: "waehlen", zeile: 1, schliessen: true }, offen).zustand).toEqual(zu);
  });
});

describe("listeSchritt: Aktionen der Fußzeile", () => {
  const mitAktion = { ...kontext, zeilen: [...ZEILEN, { key: "anlegen", label: "Neu anlegen", gesperrt: false, aktion: true as const }] };

  it("zeigt auf einer Aktion keine Probe", () => {
    expect(listeSchritt(offenAuf(3), { typ: "bewegen", zeile: 4 }, mitAktion)).toEqual({ zustand: offenAuf(4), probe: null });
  });

  it("löst mit Enter oder Klick aus und schließt, ohne etwas zu wählen", () => {
    expect(listeSchritt(offenAuf(4), { typ: "waehlen", zeile: 4 }, mitAktion)).toEqual({ zustand: zu, probe: null, ausgeloest: "anlegen" });
    expect(listeSchritt(offenAuf(4), { typ: "waehlen", zeile: 4 }, { ...mitAktion, bleibtOffen: true }).zustand).toEqual(zu);
  });

  it("löst mit Tab und Alt+Pfeil hoch nie aus, beide schließen nur; die Leertaste löst aus wie Enter", () => {
    expect(listeSchritt(offenAuf(4), { typ: "waehlen", zeile: 4, schliessen: true }, mitAktion)).toEqual({ zustand: zu, probe: null });
    const tasten = { offen: true, aktiv: 4, anzahl: 4, aktionen: 1, gewaehlt: 0, tippt: false };
    expect(auswahlTaste("Tab", ohneMod, tasten)).toEqual({ aktion: "waehlen", schliessen: true, prevent: false });
    expect(auswahlTaste("ArrowUp", alt, tasten)).toEqual({ aktion: "waehlen", schliessen: true, prevent: true });
    expect(auswahlTaste(" ", ohneMod, tasten)).toEqual({ aktion: "waehlen", schliessen: false, prevent: true });
  });
});

describe("listeSchritt: gesperrte Einträge", () => {
  it("lässt sich ansteuern, aber nicht wählen", () => {
    expect(listeSchritt(offenAuf(2), { typ: "waehlen", zeile: 2 }, kontext)).toEqual({ zustand: offenAuf(2) });
  });

  it("Tab auf einem gesperrten Eintrag schließt ohne Übernahme", () => {
    expect(listeSchritt(offenAuf(2), { typ: "waehlen", zeile: 2, schliessen: true }, kontext)).toEqual({ zustand: zu, probe: null });
  });

  it("Enter ohne aktiven Eintrag schließt", () => {
    expect(listeSchritt(offenAuf(-1), { typ: "waehlen", zeile: -1 }, kontext)).toEqual({ zustand: zu, probe: null });
  });
});

describe("auswahlTaste", () => {
  const geschlossen = { offen: false, aktiv: -1, anzahl: 4, gewaehlt: 1, tippt: false };
  const offen = { ...geschlossen, offen: true, aktiv: 1 };

  it("öffnet mit Pfeilen, Enter und Leertaste beim gewählten Eintrag", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " "])
      expect(auswahlTaste(key, ohneMod, geschlossen)).toEqual({ aktion: "oeffnen", zeile: 1, prevent: true });
    expect(auswahlTaste("ArrowDown", alt, geschlossen)).toEqual({ aktion: "oeffnen", zeile: 1, prevent: true });
    expect(auswahlTaste("ArrowDown", ohneMod, { ...geschlossen, gewaehlt: -1 })).toEqual({ aktion: "oeffnen", zeile: 0, prevent: true });
  });

  it("öffnet mit Pos1 und Ende beim ersten und letzten Eintrag", () => {
    expect(auswahlTaste("Home", ohneMod, geschlossen)).toEqual({ aktion: "oeffnen", zeile: 0, prevent: true });
    expect(auswahlTaste("End", ohneMod, geschlossen)).toEqual({ aktion: "oeffnen", zeile: 3, prevent: true });
  });

  it("lässt geschlossen Esc, Tab und Kürzel durch", () => {
    expect(auswahlTaste("Escape", ohneMod, geschlossen)).toBeNull();
    expect(auswahlTaste("Tab", ohneMod, geschlossen)).toBeNull();
    expect(auswahlTaste("s", { ...ohneMod, meta: true }, geschlossen)).toBeNull();
    expect(auswahlTaste("ArrowUp", alt, geschlossen)).toBeNull();
  });

  it("bewegt offen mit Umlauf wie die Combobox, Bild auf und ab ohne", () => {
    expect(auswahlTaste("ArrowDown", ohneMod, { ...offen, aktiv: 3 })).toMatchObject({ aktion: "bewegen", zeile: 0 });
    expect(auswahlTaste("ArrowUp", ohneMod, { ...offen, aktiv: 0 })).toMatchObject({ aktion: "bewegen", zeile: 3 });
    expect(auswahlTaste("ArrowDown", ohneMod, offen)).toMatchObject({ aktion: "bewegen", zeile: 2 });
    expect(auswahlTaste("PageDown", ohneMod, offen)).toMatchObject({ aktion: "bewegen", zeile: 3 });
    expect(auswahlTaste("PageUp", ohneMod, offen)).toMatchObject({ aktion: "bewegen", zeile: 0 });
    expect(auswahlTaste("End", ohneMod, offen)).toMatchObject({ aktion: "bewegen", zeile: 3 });
  });

  it("geht mit den Pfeilen über die Optionen hinaus in die Aktionen und zurück; Pos1 und Ende bleiben bei den Optionen", () => {
    const mitAktionen = { ...offen, aktionen: 2 };
    expect(auswahlTaste("ArrowDown", ohneMod, { ...mitAktionen, aktiv: 3 })).toMatchObject({ zeile: 4 });
    expect(auswahlTaste("ArrowDown", ohneMod, { ...mitAktionen, aktiv: 5 })).toMatchObject({ zeile: 0 });
    expect(auswahlTaste("ArrowUp", ohneMod, { ...mitAktionen, aktiv: 4 })).toMatchObject({ zeile: 3 });
    expect(auswahlTaste("ArrowUp", ohneMod, { ...mitAktionen, aktiv: 0 })).toMatchObject({ zeile: 5 });
    expect(auswahlTaste("End", ohneMod, { ...mitAktionen, aktiv: 0 })).toMatchObject({ zeile: 3 });
    expect(auswahlTaste("End", ohneMod, { ...geschlossen, aktionen: 2 })).toMatchObject({ aktion: "oeffnen", zeile: 3 });
    // Bild ab bleibt wie Ende bei den Optionen und führt nie auf eine andere Aktion, die Enter dann auslöste
    expect(auswahlTaste("PageDown", ohneMod, { ...mitAktionen, aktiv: 1 })).toMatchObject({ zeile: 3 });
    expect(auswahlTaste("PageDown", ohneMod, { ...mitAktionen, aktiv: 4 })).toMatchObject({ zeile: 4 });
    // Nur Aktionen, keine Optionen: Pfeile gehen durch die Aktionen
    expect(auswahlTaste("ArrowDown", ohneMod, { ...mitAktionen, anzahl: 0, aktiv: -1 })).toMatchObject({ zeile: 0 });
    expect(auswahlTaste("ArrowDown", ohneMod, { ...mitAktionen, anzahl: 0, aktiv: 1 })).toMatchObject({ zeile: 0 });
  });

  it("übernimmt mit Enter, Leertaste und Alt+Pfeil hoch; Tab übernimmt und lässt den Fokus weitergehen", () => {
    expect(auswahlTaste("Enter", ohneMod, offen)).toEqual({ aktion: "waehlen", schliessen: false, prevent: true });
    expect(auswahlTaste(" ", ohneMod, offen)).toEqual({ aktion: "waehlen", schliessen: false, prevent: true });
    expect(auswahlTaste("ArrowUp", alt, offen)).toEqual({ aktion: "waehlen", schliessen: true, prevent: true });
    expect(auswahlTaste("Tab", ohneMod, offen)).toEqual({ aktion: "waehlen", schliessen: true, prevent: false });
  });

  it("Esc bricht ab und hält einen umgebenden Dialog offen", () => {
    expect(auswahlTaste("Escape", ohneMod, offen)).toEqual({ aktion: "abbrechen", prevent: true, stop: true });
  });

  it("nimmt Buchstaben als Eingabe, die Leertaste nur während einer", () => {
    expect(auswahlTaste("k", ohneMod, geschlossen)).toEqual({ aktion: "tippen", zeichen: "k", prevent: true });
    expect(auswahlTaste("ä", ohneMod, offen)).toEqual({ aktion: "tippen", zeichen: "ä", prevent: true });
    expect(auswahlTaste(" ", ohneMod, { ...offen, tippt: true })).toEqual({ aktion: "tippen", zeichen: " ", prevent: true });
  });
});

describe("Sprung per Buchstabe", () => {
  const LABELS = ["Regulär", "Reverse Charge", "Steuerfrei", "Ausfuhr", "Übrige"];

  it("springt zum ersten passenden Eintrag nach dem aktiven", () => {
    expect(sprungZiel(LABELS, -1, "r")).toBe(0);
    expect(sprungZiel(LABELS, 0, "r")).toBe(1);
    expect(sprungZiel(LABELS, 1, "r")).toBe(0);
    expect(sprungZiel(LABELS, 0, "s")).toBe(2);
  });

  it("bleibt bei mehr Zeichen auf dem aktiven, wenn er passt", () => {
    expect(sprungZiel(LABELS, 0, "re")).toBe(0);
    expect(sprungZiel(LABELS, 0, "rev")).toBe(1);
  });

  it("geht bei wiederholtem Buchstaben durch alle passenden", () => {
    expect(sprungZiel(LABELS, 1, "rr")).toBe(0);
    expect(sprungZiel(LABELS, 0, "rrr")).toBe(1);
  });

  it("vergleicht ohne Akzente und Groß- und Kleinschreibung", () => {
    expect(sprungZiel(LABELS, 0, "u")).toBe(4);
    expect(sprungZiel(LABELS, 0, "Ü")).toBe(4);
    expect(sprungZiel(LABELS, 0, "x")).toBe(-1);
    expect(sprungZiel([], 0, "a")).toBe(-1);
  });

  it("sucht von einer Aktion der Fußzeile aus ab der ersten Option", () => {
    const labels = ["Apfel", "Banane", "Avocado", "Birne"];
    expect(sprungZiel(labels, sprungStart({ offen: true, aktiv: 4, gewaehlt: 1, anzahl: 4 }), "a")).toBe(0);
    expect(sprungZiel(labels, sprungStart({ offen: true, aktiv: 0, gewaehlt: 1, anzahl: 4 }), "a")).toBe(2);
    expect(sprungZiel(labels, sprungStart({ offen: false, aktiv: -1, gewaehlt: 1, anzahl: 4 }), "a")).toBe(2);
  });

  it("beginnt nach einer Pause eine neue Eingabe", () => {
    const erst = weiterTippen({ text: "", zeit: 0 }, "r", 1000);
    const dann = weiterTippen(erst, "e", 1000 + TIPP_PAUSE_MS);
    expect(dann.text).toBe("re");
    expect(weiterTippen(dann, "s", 1001 + 2 * TIPP_PAUSE_MS).text).toBe("s");
    expect(tipptNoch(dann, 1000 + 2 * TIPP_PAUSE_MS)).toBe(true);
    expect(tipptNoch(dann, 1001 + 2 * TIPP_PAUSE_MS)).toBe(false);
  });
});
