/** Wie oft die echte Vorschau neu gesetzt wird: mindestens 0,5 s Pause, bei langsamen Rechnern das Doppelte der letzten Renderzeit */
export const RENDER_MIN_DELAY_MS = 500;
/** Länger als das rendert nur noch auf Knopfdruck, sonst käme das Tippen nicht hinterher */
export const RENDER_MANUAL_ABOVE_MS = 2000;

export const renderDelay = (lastMs: number): number => Math.max(RENDER_MIN_DELAY_MS, lastMs * 2);

export const rendersOnDemand = (lastMs: number): boolean => lastMs > RENDER_MANUAL_ABOVE_MS;

/**
 * Nach einem Lauf: Passt das Blatt zum Formular, ist es fertig. Ist das Formular zu einem Stand zurückgekehrt, dessen
 * Blatt schon gemerkt ist und darum schon zu sehen ist (eine Probe ist zu Ende), wird der Lauf verworfen. Sonst bleibt
 * bei langsamen Läufen der Knopf, bei schnellen wird gleich neu gesetzt; die Entprellung der Eingabe hatte noch mit der
 * alten Renderzeit gerechnet. Während einer Probe setzt die Vorschau immer neu: Der Knopf schlösse die Liste.
 */
export function afterRender(
  renderedKey: string,
  currentKey: string,
  ms: number,
  currentGemerkt = false,
  probe = false,
): "fertig" | "verwerfen" | "knopf" | "neu" {
  if (renderedKey === currentKey) return "fertig";
  if (currentGemerkt) return "verwerfen";
  return rendersOnDemand(ms) && !probe ? "knopf" : "neu";
}

/**
 * Was ein neuer Stand des Formulars auslöst: ein gemerktes Blatt sofort, auf einem langsamen Rechner beim Tippen den
 * Knopf „Aktualisieren“, sonst (und während einer Probe immer) ein neues Blatt nach der Entprellung
 */
export function naechsterSchritt({ gemerkt, letzteMs, probe }: { gemerkt: boolean; letzteMs: number; probe: boolean }): "gemerkt" | "knopf" | "setzen" {
  if (gemerkt) return "gemerkt";
  return rendersOnDemand(letzteMs) && !probe ? "knopf" : "setzen";
}

/**
 * Gesetzte Blätter je Stand des Formulars, höchstens so viele, die zuletzt gesetzten zuletzt; gibt die verdrängten zurück.
 * 16 Plätze: mehr als die Liste „Schrift“ Einträge hat, so verdrängt keine Reihe von Proben das Blatt der gewählten
 */
export function merkeBlatt<T>(gemerkt: Map<string, T>, key: string, blatt: T, hoechstens = 16): T[] {
  const verdraengt: T[] = [];
  const vorher = gemerkt.get(key);
  if (vorher !== undefined && vorher !== blatt) verdraengt.push(vorher);
  gemerkt.delete(key);
  gemerkt.set(key, blatt);
  for (const [alt, altesBlatt] of gemerkt) {
    if (gemerkt.size <= hoechstens) break;
    gemerkt.delete(alt);
    verdraengt.push(altesBlatt);
  }
  return verdraengt;
}

const PREVIEW_FAILED = "Die Vorschau ließ sich nicht erzeugen.";
/** Texte, mit denen fetch einen Netzfehler meldet: Chromium, Firefox, Safari */
const NETWORK_ERROR = /^(Failed to fetch|NetworkError when attempting to fetch resource\.|Load failed)$/;
/**
 * Fehlerseite des Reverse Proxys, solange Haben neu startet: TanStack Start wirft den Text einer Antwort ohne eigenes
 * Format (serverFnFetcher), also das HTML von nginx, „Invariant failed“ beim leeren 502 von Caddy oder den Text von
 * Traefik: den Statustext, ohne gesunden Container (Provider Docker, Kubernetes) das 404 von Go, mit allowEmptyServices
 * „no available server“, beide mit Zeilenumbruch. Meldungen von Haben sind nie HTML.
 */
const PROXY_PAGE = /^\s*<|^Invariant failed|^(Bad Gateway|Service Unavailable|Gateway Timeout|404 page not found|no available server)\s*$/;

/**
 * Meldung, wenn das Blatt nicht gesetzt werden kann (#1147): immer zuerst der eigene Satz, damit sie sich von einer
 * Meldung zum Speichern unterscheidet. Eine Meldung des Servers (Fachfehler oder „Interner Fehler“) steht dahinter,
 * statt eines Netzfehlers des Browsers oder einer Fehlerseite des Proxys ein deutscher Satz.
 */
export function previewFailure(error: unknown): string {
  if (!(error instanceof Error) || !error.message) return PREVIEW_FAILED;
  if ((error instanceof TypeError && NETWORK_ERROR.test(error.message)) || PROXY_PAGE.test(error.message)) {
    return `${PREVIEW_FAILED} Haben ist gerade nicht erreichbar.`;
  }
  // renderPreview beginnt seine Meldung schon mit dem Satz
  return error.message.startsWith(PREVIEW_FAILED) ? error.message : `${PREVIEW_FAILED} ${error.message}`;
}

/** Ob der Fehler eines Laufs zu sehen sein soll: nur für den jüngsten Lauf, und nur wenn er dem jetzigen Stand galt */
export const fehlerGilt = (requested: string, currentKey: string, juengsterLauf: boolean): boolean => juengsterLauf && requested === currentKey;
