/**
 * Farbe und Modus der Oberfläche, getrennt wählbar; die Wahl liegt nur im Browser (localStorage), nicht auf dem Server.
 * Jede Farbe gibt es hell und dunkel; `<html>` trägt die Farbe in data-theme und den Modus in data-mode (light, dark).
 */
export const THEMES = [
  { id: "wald", label: "Wald" },
  { id: "ozean", label: "Ozean" },
  { id: "pflaume", label: "Pflaume" },
  { id: "graphit", label: "Graphit" },
] as const;

/** In der Reihenfolge der Auswahl: „System“ zuerst, weil es der Standard ist */
export const MODES = [
  { id: "system", label: "System" },
  { id: "hell", label: "Hell" },
  { id: "dunkel", label: "Dunkel" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type ModeId = (typeof MODES)[number]["id"];

export const THEME_KEY = "haben-theme";
export const MODE_KEY = "haben-modus";
export const DEFAULT_THEME: ThemeId = "wald";
/** Ohne gespeicherten Modus folgt Haben dem Gerät; ein gespeicherter Modus, auch „Hell“, bleibt */
export const DEFAULT_MODE: ModeId = "system";

/** Frühere Werte von THEME_KEY, als Farbe und Modus; gilt, solange kein Modus gespeichert ist */
const LEGACY: Record<string, [ThemeId, ModeId]> = {
  nacht: ["wald", "dunkel"],
  tiefsee: ["ozean", "dunkel"],
  auto: ["wald", "system"],
};

/**
 * Läuft als Inline-Skript im <head>, bevor die Seite gezeichnet wird, damit nichts aufblitzt.
 * „System“ folgt der Einstellung des Geräts, auch wenn sie sich später ändert.
 */
export const THEME_SCRIPT = `(function(){var tk=${JSON.stringify(THEME_KEY)},mk=${JSON.stringify(MODE_KEY)},themes=${JSON.stringify(THEMES.map((t) => t.id))},modes=${JSON.stringify(MODES.map((m) => m.id))},legacy=${JSON.stringify(LEGACY)};
var m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)");
function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
function apply(){var t=get(tk),mo=get(mk),l=Object.prototype.hasOwnProperty.call(legacy,t)?legacy[t]:null;
var theme=themes.indexOf(t)>=0?t:l?l[0]:${JSON.stringify(DEFAULT_THEME)};
if(modes.indexOf(mo)<0)mo=l?l[1]:${JSON.stringify(DEFAULT_MODE)};
var e=document.documentElement;e.dataset.theme=theme;e.dataset.mode=mo==="dunkel"||(mo==="system"&&m&&m.matches)?"dark":"light"}
apply();if(m&&m.addEventListener)m.addEventListener("change",apply);window.__habenTheme=apply})();`;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function legacy(): [ThemeId, ModeId] | null {
  const value = stored(THEME_KEY);
  return value !== null && Object.hasOwn(LEGACY, value) ? LEGACY[value]! : null;
}

/** Eine Wahl, die sich nicht speichern ließ (Speicher gesperrt oder voll): Sie gilt bis zum Neuladen */
let fluechtig: { theme: ThemeId; mode: ModeId } | null = null;

/** Was die Auswahl gerade zur Probe zeigt (zeigeProbe): nur die geprobte Spalte, die andere bleibt bei der Wahl */
type Probe = { theme?: ThemeId | null; mode?: ModeId | null };
let probe: Probe | null = null;

export function readTheme(): ThemeId {
  if (fluechtig) return fluechtig.theme;
  const value = stored(THEME_KEY);
  if (THEMES.some((t) => t.id === value)) return value as ThemeId;
  return legacy()?.[0] ?? DEFAULT_THEME;
}

export function readMode(): ModeId {
  if (fluechtig) return fluechtig.mode;
  const value = stored(MODE_KEY);
  if (MODES.some((m) => m.id === value)) return value as ModeId;
  return legacy()?.[1] ?? DEFAULT_MODE;
}

const listeners = new Set<() => void>();

/** Ein anderer Tab hat Farbe oder Modus gespeichert: einmal zeigen, dann alle Felder melden */
function ausAnderemTab(event: StorageEvent) {
  if (event.key !== THEME_KEY && event.key !== MODE_KEY) return;
  anwenden();
  for (const listener of listeners) listener();
}

/**
 * Für useSyncExternalStore: meldet Änderungen aus saveTheme und saveMode und aus einem anderen Tab (Ereignis `storage`);
 * dann zeigt auch dieser Tab die neue Wahl. Ein Listener auf `storage` für alle Felder, sonst zeigte jedes Feld die Wahl
 * für sich und in wechselnder Reihenfolge mit der Probe
 */
export function subscribeTheme(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", ausAnderemTab);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", ausAnderemTab);
  };
}

const DUNKEL_QUERY = "(prefers-color-scheme: dark)";

/** Stellt das Gerät gerade dunkel dar? Ohne matchMedia (Server, Tests) hell */
export function geraetDunkel(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DUNKEL_QUERY).matches;
}

/** Für useSyncExternalStore: meldet, wenn das Gerät zwischen hell und dunkel wechselt */
export function subscribeGeraet(listener: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(DUNKEL_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

/** Setzt data-theme und data-mode an <html>, ohne etwas zu speichern */
function zeigen(theme: ThemeId, mode: ModeId) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.mode = mode === "dunkel" || (mode === "system" && geraetDunkel()) ? "dark" : "light";
}

/**
 * Zeigt die Wahl: die gespeicherte über das Skript im <head>, damit „System“ dem Gerät weiter folgt, darüber eine
 * flüchtige Wahl oder eine laufende Probe, die das Skript nicht kennt
 */
function anwenden() {
  const apply = (window as { __habenTheme?: () => void }).__habenTheme;
  // readTheme und readMode liefern die flüchtige Wahl schon selbst
  if (apply && !probe && !fluechtig) apply();
  else zeigen(probe?.theme ?? readTheme(), probe?.mode ?? readMode());
}

let geraetBeobachtet = false;

/**
 * Wechselt das Gerät zwischen hell und dunkel, zeigt das Skript im <head> die gespeicherte Wahl; danach kommen flüchtige
 * Wahl und Probe wieder darüber. Angemeldet erst, wenn es eine von beiden gibt, also nach dem Skript
 */
function geraetBeobachten() {
  if (geraetBeobachtet || typeof window.matchMedia !== "function") return;
  const media = window.matchMedia(DUNKEL_QUERY);
  if (typeof media.addEventListener !== "function") return;
  geraetBeobachtet = true;
  media.addEventListener("change", () => {
    if (probe || fluechtig) anwenden();
  });
}

function save(theme: ThemeId, mode: ModeId) {
  try {
    // Beide Schlüssel, damit ein früheres „nacht“ nicht mehr als Modus mitzählt
    localStorage.setItem(THEME_KEY, theme);
    localStorage.setItem(MODE_KEY, mode);
    fluechtig = null;
  } catch {
    // Speicher gesperrt oder voll: Die Wahl gilt bis zum Neuladen, auch im Feld, nach einer Probe und beim Gerätewechsel
    fluechtig = { theme, mode };
    geraetBeobachten();
  }
  anwenden();
  for (const listener of listeners) listener();
}

/**
 * Zeigt Farbe und Modus zur Probe, solange man in der Auswahl darüberfährt, ohne zu speichern; null zeigt wieder die
 * gespeicherte Wahl
 */
export function zeigeProbe(naechste: Probe | null) {
  probe = naechste && (naechste.theme || naechste.mode) ? naechste : null;
  if (probe) geraetBeobachten();
  anwenden();
}

export function saveTheme(theme: ThemeId) {
  save(theme, readMode());
}

export function saveMode(mode: ModeId) {
  save(readTheme(), mode);
}

/**
 * Die Farbe der Browserleiste (meta theme-color) folgt der Navigation in Farbe und Modus. Der Server kennt die Wahl
 * nicht und liefert die Navigation von Wald hell; danach setzt das jede Änderung an data-theme oder data-mode neu,
 * auch „System“, wenn das Gerät umschaltet. Gibt das Ende der Beobachtung zurück.
 */
export function syncThemeColor(): () => void {
  const root = document.documentElement;
  const update = () => {
    const nav = getComputedStyle(root).getPropertyValue("--nav").trim();
    if (nav) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", nav);
  };
  update();
  const observer = new MutationObserver(update);
  observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-mode"] });
  return () => observer.disconnect();
}
