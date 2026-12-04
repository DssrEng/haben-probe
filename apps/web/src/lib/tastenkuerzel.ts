import { istEingabeziel, type Taste } from "./tastatur.ts";

/**
 * Alle Tastenkürzel an einer Stelle (#2453): Die Übersicht („?“ oder „Tastenkürzel anzeigen“ in der Suche) zeigt diese
 * Liste, Knöpfe nehmen `title` und `aria-keyshortcuts` aus denselben Konstanten, und ein Test gleicht sie mit der Tabelle in
 * `docs/barrierefreiheit.md` ab. Wer ein Kürzel hinzufügt, trägt es hier ein (DESIGN.md, Tastenkürzel).
 */

/** Öffnet die Schnellsuche von jeder Seite; angezeigt in der Navigation */
export const PALETTE_KUERZEL: readonly Taste[] = ["mod", "K"];
export const PALETTE_ALT_KUERZEL: readonly Taste[] = ["/"];
/** Seitenleiste ein- und ausklappen, wie in VS Code; B liegt auf ISO-DE ohne Umschalt */
export const EINKLAPP_KUERZEL: readonly Taste[] = ["mod", "B"];
/** Bucht den Beleg, auch aus einem Eingabefeld */
export const BUCHEN_KUERZEL: readonly Taste[] = ["mod", "Enter"];
/**
 * Öffnet die Übersicht. Wie `/` für die Suche zählt das Zeichen, nicht die Taste: auf ISO-DE Umschalt+ß, auf US Umschalt+/.
 * Die Ausnahme von der Regel „ohne Umschalt“ ist in DESIGN.md festgehalten; `?` ist die übliche Taste für die Hilfe.
 */
export const UEBERSICHT_KUERZEL: readonly Taste[] = ["?"];

/** Die einzigen Kürzel, die auch im Eingabefeld wirken; alle übrigen tippen dort wie sonst */
export const IM_FELD: readonly (readonly Taste[])[] = [PALETTE_KUERZEL, BUCHEN_KUERZEL];

export interface Tastenkuerzel {
  /** Eine oder mehrere gleichwertige Varianten, etwa `J` und `→` */
  tasten: readonly (readonly Taste[])[];
  text: string;
}

export interface KuerzelGruppe {
  titel: string;
  kuerzel: readonly Tastenkuerzel[];
}

/** Kürzel einer Seite: `seite` prüft den Pfad, `doku` ist die erste Spalte ihrer Zeile in docs/barrierefreiheit.md */
export interface SeitenKuerzel extends KuerzelGruppe {
  seite: (pfad: string) => boolean;
  doku: string;
}

export const ALLGEMEINE_KUERZEL: KuerzelGruppe = {
  titel: "Allgemein",
  kuerzel: [
    { tasten: [PALETTE_KUERZEL, PALETTE_ALT_KUERZEL], text: "Suche öffnen" },
    { tasten: [EINKLAPP_KUERZEL], text: "Seitenleiste ein- und ausklappen (am Desktop)" },
    { tasten: [UEBERSICHT_KUERZEL], text: "Tastenkürzel anzeigen" },
  ],
};

export const SEITEN_KUERZEL: readonly SeitenKuerzel[] = [
  {
    titel: "Bankabgleich",
    doku: "[Bankabgleich]",
    seite: (pfad) => pfad === "/bank",
    kuerzel: [
      { tasten: [["Enter"]], text: "Umsatz zuordnen" },
      { tasten: [["J"]], text: "nächster Umsatz" },
      { tasten: [["K"]], text: "voriger Umsatz" },
      { tasten: [["Leertaste"]], text: "Umsatz mit bestätigbarem Vorschlag zum gemeinsamen Bestätigen markieren" },
    ],
  },
  {
    titel: "Beleg prüfen",
    doku: "[Beleg prüfen]",
    seite: (pfad) => /^\/belege\/[^/]+$/.test(pfad),
    kuerzel: [
      { tasten: [["J"], ["→"]], text: "nächster Beleg" },
      { tasten: [["K"], ["←"]], text: "voriger Beleg" },
      { tasten: [BUCHEN_KUERZEL], text: "Beleg buchen, auch aus einem Eingabefeld" },
      { tasten: [["Esc"]], text: "zurück zur Liste" },
    ],
  },
];

/** Was die Übersicht auf einer Seite zeigt: erst die Kürzel der Seite, dann die allgemeinen */
export function kuerzelFuer(pfad: string): KuerzelGruppe[] {
  return [...SEITEN_KUERZEL.filter((gruppe) => gruppe.seite(pfad)), ALLGEMEINE_KUERZEL];
}

/** Ob ein Tastendruck die Übersicht öffnet: das Zeichen `?` ohne Strg, ⌘ oder Alt (AltGr meldet Strg+Alt), nicht im Feld */
export function istUebersichtTaste(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target">): boolean {
  return event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey && !istEingabeziel(event.target);
}
