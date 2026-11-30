import { sprungZiel } from "./optionsliste.ts";
import { MODES, type ModeId, THEMES, type ThemeId } from "./theme.ts";

/**
 * Logik der Farbschema-Auswahl ohne React (`components/ThemePicker.tsx`): eine Liste mit zwei Spalten, links die Farbe,
 * rechts der Modus. Jede Spalte ist eine eigene Optionsliste; hier steht, was über beide hinweg gilt.
 */

/** 0 ist die Farbe, 1 der Modus */
export type Spalte = 0 | 1;

/** Was im Knopf steht: „Wald · System“ */
export function farbschemaText(theme: ThemeId, mode: ModeId): string {
  const farbe = THEMES.find((t) => t.id === theme)?.label ?? theme;
  const modus = MODES.find((m) => m.id === mode)?.label ?? mode;
  return `${farbe} · ${modus}`;
}

/**
 * Pfeil links und rechts wechseln bei offener Liste die Spalte; am Rand bleibt die Spalte stehen (kein Umlauf, wie in
 * einem Raster nach WAI-ARIA). null heißt: Die Taste gehört der Spalte selbst (hoch, runter, Enter …) oder nichts.
 */
export function spaltenTaste(key: string, mod: { alt: boolean; ctrl: boolean; meta: boolean }, offen: boolean): Spalte | null {
  if (!offen || mod.alt || mod.ctrl || mod.meta) return null;
  if (key === "ArrowLeft") return 0;
  if (key === "ArrowRight") return 1;
  return null;
}

/**
 * Sprung per Buchstabe über beide Spalten: „o“ geht zu Ozean, „d“ zu Dunkel. Gesucht wird ab der aktiven Zeile in der
 * Reihenfolge Farben, dann Modi, wie in einer Liste; null heißt: kein Eintrag passt.
 */
export function sprungInSpalten(
  spalten: readonly [readonly string[], readonly string[]],
  aktiv: { spalte: Spalte; zeile: number } | null,
  text: string,
): { spalte: Spalte; zeile: number } | null {
  const [links, rechts] = spalten;
  const start = aktiv === null ? -1 : aktiv.spalte === 0 ? aktiv.zeile : links.length + aktiv.zeile;
  const ziel = sprungZiel([...links, ...rechts], start, text);
  if (ziel < 0) return null;
  return ziel < links.length ? { spalte: 0, zeile: ziel } : { spalte: 1, zeile: ziel - links.length };
}

/** Was eine Spalte gerade zur Probe zeigt; null heißt: ihr gespeicherter Wert */
export interface Probe {
  theme: ThemeId | null;
  mode: ModeId | null;
}

/** So lange ruht die Maus auf einer Zeile, bevor die Probe sie zeigt */
export const MAUS_VERWEILEN_MS = 150;

const leer = (probe: Probe) => probe.theme === null && probe.mode === null;

/**
 * Wann eine Probe zu sehen ist. Die Maus probt erst nach `MAUS_VERWEILEN_MS`, Pfeiltasten sofort, das Ende einer Probe
 * gilt sofort. `erneut` zeigt nach einem Wechsel des Geräts oder in einem anderen Tab, die die gespeicherte Wahl zeigen,
 * wieder die sichtbare Probe; eine noch wartende bleibt bei ihrer Zeit. `beenden` räumt beim Abbau auf.
 */
export function probeSteuerung(zeigen: (probe: Probe | null) => void, uhr: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout } = globalThis) {
  let ziel: Probe = { theme: null, mode: null };
  let sichtbar: Probe = ziel;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const anzeigen = () => {
    sichtbar = ziel;
    zeigen(leer(sichtbar) ? null : sichtbar);
  };
  return {
    proben(teil: Partial<Probe>, vonMaus: boolean) {
      ziel = { ...ziel, ...teil };
      uhr.clearTimeout(timer);
      if (vonMaus && Object.values(teil).some((wert) => wert !== null)) timer = uhr.setTimeout(anzeigen, MAUS_VERWEILEN_MS);
      else anzeigen();
    },
    erneut() {
      if (!leer(sichtbar)) zeigen(sichtbar);
    },
    beenden() {
      uhr.clearTimeout(timer);
      if (!leer(sichtbar)) zeigen(null);
    },
  };
}
