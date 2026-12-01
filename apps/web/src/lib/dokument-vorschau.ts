/** Ein Eintrag der Beleg- oder Rechnungsliste, wie ihn Vorschaubild und Fenster brauchen (#2253) */
export interface VorschauQuelle {
  /** Das Original; null ohne Datei (Entwurf einer Rechnung) */
  datei: string | null;
  art: "pdf" | "bild" | "sonst";
  /** Quelle des Vorschaubilds; null zeigt das Symbol */
  bild: string | null;
}

export function belegQuelle(id: string, mimeType: string): VorschauQuelle {
  const datei = `/api/beleg/${id}`;
  if (mimeType === "application/pdf") return { datei, art: "pdf", bild: `/api/vorschaubild/beleg/${id}` };
  // HEIC zeigt kaum ein Browser, wie auf der Detailseite
  if (mimeType.startsWith("image/") && mimeType !== "image/heic") return { datei, art: "bild", bild: datei };
  return { datei, art: "sonst", bild: null };
}

export function rechnungQuelle(id: string, nummer: string | null): VorschauQuelle {
  if (!nummer) return { datei: null, art: "sonst", bild: null };
  return { datei: `/api/rechnung/${id}/pdf`, art: "pdf", bild: `/api/vorschaubild/rechnung/${id}` };
}

/** Der Eintrag nach `id` in der Reihenfolge der Liste; null am Ende */
export function naechster(ids: string[], id: string): string | null {
  const stelle = ids.indexOf(id);
  return stelle < 0 ? null : (ids[stelle + 1] ?? null);
}

/** Steuersätze eines Dokuments in Hundertstel Prozent, jeder einmal, der höchste zuerst: „19 % · 7 %“; ohne Satz „–“ */
export function formatSaetze(saetze: number[]): string {
  const einmal = [...new Set(saetze)].sort((a, b) => b - a);
  return einmal.map((s) => `${(s / 100).toLocaleString("de-DE")} %`).join(" · ") || "–";
}
