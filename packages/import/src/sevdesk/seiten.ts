import { SevdeskApiError } from "./error.ts";

/** Eine Seite einer Liste und die Gesamtzahl, wenn sevDesk sie nennt (`countAll=true`) */
export interface ListPage<T> {
  objects: T[];
  total: number | null;
}

/** `total` der Listenantwort als Zahl; fehlt sie oder ist sie keine Zahl, null */
export function totalOf(total: string | number | null | undefined): number | null {
  if (total == null || total === "") return null;
  const n = Number(total);
  return Number.isFinite(n) ? n : null;
}

/**
 * Alle Einträge einer Liste, seitenweise. sevDesk sortiert etwa Belege nach Datum und reicht bei gleichem Datum an der
 * Seitengrenze je Abfrage eine andere Reihenfolge aus: Ein Eintrag kommt doppelt, ein anderer gar nicht (Version 1.0
 * belegt, eine Sortierung nach id nimmt die API nicht an). Die erste Seite fragt deshalb mit `countAll` die Gesamtzahl
 * ab; fehlt danach etwas, holt eine Abfrage ohne Seitengrenze den Rest. Kommt auch sie nicht vollständig, bricht der
 * Abruf ab, statt still Einträge zu verlieren. `seite` hängt die Abfrage an die eigene der Liste an.
 */
export async function* blaettern<T>(
  path: string,
  seite: (query: Record<string, string>) => Promise<ListPage<T>>,
  { pageSize, maxPages }: { pageSize: number; maxPages: number },
): AsyncGenerator<T> {
  const seen = new Set<string>();
  const neue = (objects: T[]) =>
    objects.filter((o) => {
      const key = String((o as { id: string | number }).id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  let total: number | null = null;
  for (let page = 0; ; page++) {
    if (page === maxPages) throw new SevdeskApiError(`Zu viele Seiten bei ${path} – Abbruch`, 0, path);
    const first: Record<string, string> = page === 0 ? { countAll: "true" } : {};
    const list = await seite({ ...first, limit: String(pageSize), offset: String(page * pageSize) });
    if (page === 0) total = list.total;
    yield* neue(list.objects);
    if (list.objects.length < pageSize) break;
  }
  if (total === null || seen.size >= total) return;
  const ganz = await seite({ countAll: "true", limit: String(total) });
  yield* neue(ganz.objects);
  const erwartet = ganz.total ?? total;
  if (ganz.objects.length < erwartet) {
    throw new SevdeskApiError(`Liste ${path} unvollständig: ${ganz.objects.length} von ${erwartet} Einträgen. Abruf bitte wiederholen.`, 0, path);
  }
}
