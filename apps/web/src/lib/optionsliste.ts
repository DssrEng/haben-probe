import { moveActive, normalize } from "./combobox.ts";

/**
 * Logik der aufgeklappten Liste ohne React (`components/Optionsliste.tsx`): welcher Eintrag aktiv ist, was eine Taste
 * in der Auswahl bewirkt, wohin getippte Buchstaben springen und wann ein Eintrag zur Probe gezeigt wird.
 */

/** Was die Logik von einem Eintrag wissen muss */
export interface Zeile {
  key: string;
  label: string;
  gesperrt: boolean;
  /** Aktion der Fußzeile (etwa „Neuen Kunden anlegen“): steht nach den Optionen, wird ausgelöst statt gewählt */
  aktion?: true;
}

export interface ListeZustand {
  offen: boolean;
  /** Eintrag, auf dem Pfeiltasten oder Maus stehen; -1 heißt: keiner */
  aktiv: number;
}

export type ListeEreignis =
  | { typ: "oeffnen"; zeile: number }
  | { typ: "bewegen"; zeile: number }
  /** `schliessen` schließt auch mit bleibtOffen, etwa bei Tab */
  | { typ: "waehlen"; zeile: number; schliessen?: boolean }
  /** Esc, Klick daneben oder Fokus weg: nichts übernehmen */
  | { typ: "abbrechen" };

export interface ListeSchritt {
  zustand: ListeZustand;
  /** Eintrag zur Probe; null heißt: wieder den gewählten Wert zeigen. Fehlt, ändert sich nichts an der Probe */
  probe?: string | null;
  /** Übernommener Eintrag */
  gewaehlt?: string;
  /** Ausgelöste Aktion der Fußzeile */
  ausgeloest?: string;
}

/**
 * Ein Schritt der Liste. Pfeiltasten und Maus zeigen den aktiven Eintrag zur Probe, ein gesperrter zeigt keine; Klick
 * oder Enter übernehmen und beenden die Probe, Esc beendet sie ohne Übernahme und stellt so den vorherigen Wert zurück.
 * Ein gesperrter Eintrag lässt sich ansteuern, damit sein Grund vorgelesen wird, aber nicht wählen. Eine Aktion der
 * Fußzeile zeigt keine Probe; Enter oder Klick lösen sie aus und schließen die Liste, Tab löst sie nie aus.
 */
export function listeSchritt(
  zustand: ListeZustand,
  ereignis: ListeEreignis,
  { zeilen, gewaehlt, bleibtOffen }: { zeilen: readonly Zeile[]; gewaehlt: number; bleibtOffen: boolean },
): ListeSchritt {
  const probeVon = (zeile: number) => {
    const eintrag = zeilen[zeile];
    return eintrag && !eintrag.gesperrt && !eintrag.aktion && zeile !== gewaehlt ? eintrag.key : null;
  };
  switch (ereignis.typ) {
    case "oeffnen": {
      const aktiv = Math.min(ereignis.zeile, zeilen.length - 1);
      // Öffnet die Liste woanders als beim gewählten Eintrag (Pos1, Ende, Buchstabe), gilt das wie eine Bewegung
      return aktiv !== gewaehlt ? { zustand: { offen: true, aktiv }, probe: probeVon(aktiv) } : { zustand: { offen: true, aktiv } };
    }
    case "bewegen": {
      if (!zustand.offen) return { zustand };
      const aktiv = Math.min(ereignis.zeile, zeilen.length - 1);
      return { zustand: { offen: true, aktiv }, probe: probeVon(aktiv) };
    }
    case "waehlen": {
      const eintrag = zeilen[ereignis.zeile];
      // Ohne aktiven Eintrag schließt die Liste; ein gesperrter bleibt offen stehen, außer Tab geht weiter
      if (!eintrag || (eintrag.gesperrt && ereignis.schliessen)) return { zustand: { offen: false, aktiv: -1 }, probe: null };
      if (eintrag.gesperrt) return { zustand };
      if (eintrag.aktion)
        return ereignis.schliessen
          ? { zustand: { offen: false, aktiv: -1 }, probe: null }
          : { zustand: { offen: false, aktiv: -1 }, probe: null, ausgeloest: eintrag.key };
      const offen = bleibtOffen && !ereignis.schliessen;
      return { zustand: { offen, aktiv: offen ? ereignis.zeile : -1 }, probe: null, gewaehlt: eintrag.key };
    }
    case "abbrechen":
      return { zustand: { offen: false, aktiv: -1 }, probe: null };
  }
}

/** Was eine Taste auf dem Knopf der Auswahl bewirkt; `prevent` verhindert die Standardaktion, `stop` das Weiterreichen */
export type AuswahlTaste = { prevent: boolean; stop?: true } & (
  | { aktion: "oeffnen" | "bewegen"; zeile: number }
  | { aktion: "waehlen"; schliessen: boolean }
  | { aktion: "abbrechen" }
  | { aktion: "tippen"; zeichen: string }
);

/** Druckbares Zeichen ohne Strg, Alt oder Befehlstaste */
const druckbar = (key: string, mod: { alt: boolean; ctrl: boolean; meta: boolean }) => key.length === 1 && !mod.alt && !mod.ctrl && !mod.meta;

/** Sprung mit Bild auf und ab */
const SEITE = 10;

/**
 * Tasten nach dem WAI-ARIA-Muster „Select-Only Combobox“ (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/):
 * Pfeile, Enter und Leertaste öffnen beim gewählten Eintrag, Pos1 und Ende beim ersten und letzten, ein Buchstabe beim
 * passenden. Offen bewegen Pfeile mit Umlauf wie in der Combobox, über die Optionen hinaus in die Aktionen der Fußzeile;
 * Pos1 und Ende bleiben bei den Optionen. Enter, Leertaste und Alt+Pfeil hoch übernehmen, Tab übernimmt und geht weiter,
 * Esc schließt ohne Übernahme. Während einer Eingabe zählt die Leertaste als Zeichen. null heißt: Die Liste verbraucht
 * die Taste nicht.
 */
export function auswahlTaste(
  key: string,
  mod: { alt: boolean; ctrl: boolean; meta: boolean },
  {
    offen,
    aktiv,
    anzahl,
    aktionen = 0,
    gewaehlt,
    tippt,
  }: {
    offen: boolean;
    aktiv: number;
    /** Zahl der Optionen */
    anzahl: number;
    /** Zahl der Aktionen der Fußzeile */
    aktionen?: number;
    gewaehlt: number;
    tippt: boolean;
  },
): AuswahlTaste | null {
  const letzte = Math.max(anzahl - 1, 0);
  const alle = anzahl + aktionen;
  if (!offen) {
    if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
      if (key === "ArrowUp" && mod.alt) return null;
      return { aktion: "oeffnen", zeile: Math.max(gewaehlt, 0), prevent: true };
    }
    if (key === "Home") return { aktion: "oeffnen", zeile: 0, prevent: true };
    if (key === "End") return { aktion: "oeffnen", zeile: letzte, prevent: true };
    if (druckbar(key, mod)) return { aktion: "tippen", zeichen: key, prevent: true };
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return { aktion: "bewegen", zeile: mod.alt ? aktiv : moveActive(aktiv, alle, "ArrowDown"), prevent: true };
    case "ArrowUp":
      return mod.alt ? { aktion: "waehlen", schliessen: true, prevent: true } : { aktion: "bewegen", zeile: moveActive(aktiv, alle, "ArrowUp"), prevent: true };
    case "Home":
      return { aktion: "bewegen", zeile: 0, prevent: true };
    case "End":
      return { aktion: "bewegen", zeile: letzte, prevent: true };
    case "PageUp":
      return { aktion: "bewegen", zeile: Math.max(aktiv - SEITE, 0), prevent: true };
    case "PageDown":
      // Wie Ende bleibt Bild ab bei den Optionen; Enter am Ende der Liste soll nie eine Aktion auslösen
      return { aktion: "bewegen", zeile: aktiv < anzahl ? Math.min(aktiv + SEITE, letzte) : Math.min(aktiv + SEITE, alle - 1), prevent: true };
    case "Enter":
      return { aktion: "waehlen", schliessen: false, prevent: true };
    case "Escape":
      return { aktion: "abbrechen", prevent: true, stop: true };
    case "Tab":
      return { aktion: "waehlen", schliessen: true, prevent: false };
    case " ":
      return tippt ? { aktion: "tippen", zeichen: " ", prevent: true } : { aktion: "waehlen", schliessen: false, prevent: true };
  }
  if (druckbar(key, mod)) return { aktion: "tippen", zeichen: key, prevent: true };
  return null;
}

/** Getippte Zeichen für den Sprung zu einem Eintrag; nach einer Pause beginnt eine neue Eingabe */
export interface Getippt {
  text: string;
  zeit: number;
}

export const TIPP_PAUSE_MS = 500;

export function weiterTippen(bisher: Getippt, zeichen: string, jetzt: number): Getippt {
  const text = jetzt - bisher.zeit > TIPP_PAUSE_MS ? zeichen : bisher.text + zeichen;
  return { text, zeit: jetzt };
}

/** Läuft eine Eingabe noch, zählt die Leertaste zu ihr */
export const tipptNoch = (bisher: Getippt, jetzt: number) => bisher.text !== "" && jetzt - bisher.zeit <= TIPP_PAUSE_MS;

/**
 * Eintrag, dessen Bezeichnung mit dem Getippten beginnt; -1 heißt: keiner. Ein einzelner Buchstabe sucht ab dem Eintrag
 * nach dem aktiven, so springt wiederholtes Drücken derselben Taste („r“, „r“) durch alle passenden. Mehr Zeichen suchen
 * ab dem aktiven, damit „re“ nach „r“ auf demselben Eintrag bleibt, wenn er passt. Verglichen wird wie in der Suche der
 * Combobox: „ä“ findet sich mit „a“.
 */
/**
 * Ab wo der Sprung per Buchstabe sucht: offen ab der aktiven Option, geschlossen ab der gewählten. Steht die Tastatur auf
 * einer Aktion der Fußzeile, ab der ersten Option, damit der erste passende Eintrag gewinnt.
 */
export const sprungStart = ({ offen, aktiv, gewaehlt, anzahl }: { offen: boolean; aktiv: number; gewaehlt: number; anzahl: number }) =>
  !offen ? gewaehlt : aktiv < anzahl ? aktiv : -1;

export function sprungZiel(labels: readonly string[], aktiv: number, text: string): number {
  const anzahl = labels.length;
  if (anzahl === 0 || text === "") return -1;
  const gleich = [...text].every((zeichen) => zeichen === text[0]);
  const gesucht = normalize(gleich ? text[0]! : text);
  const start = gleich ? aktiv + 1 : Math.max(aktiv, 0);
  for (let schritt = 0; schritt < anzahl; schritt++) {
    const zeile = (((start + schritt) % anzahl) + anzahl) % anzahl;
    if (normalize(labels[zeile]!).startsWith(gesucht)) return zeile;
  }
  return -1;
}
