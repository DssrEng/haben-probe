import { type SearchResult, searchOptions, type TrefferGruppe } from "./combobox.ts";

/**
 * Die Liste der Kontaktauswahl (`ContactCombobox`) ohne React: was bei leerem Feld und was nach einer Suche dasteht, in
 * welcher Reihenfolge und unter welchen Überschriften.
 */

/** So viele Kontakte stehen höchstens unter „Zuletzt verwendet“ */
export const ZULETZT_ANZAHL = 5;

/** Ab so vielen Kontakten der Rolle steht „Zuletzt verwendet“ über der Liste; darunter passt die Liste meist ohne Rollen ins Bild */
export const GRUPPEN_AB = 9;

/** So viele Zeilen zeichnet die Liste auf einmal; weitere kommen beim Rollen dazu (Optionsliste, `stueck`) */
export const KONTAKT_STUECK = 50;

/** Was die Liste von einem Kontakt braucht */
export interface KontaktEintrag {
  name: string;
  /** Wann der Kontakt zuletzt an einer Rechnung, einem Angebot oder Beleg stand (ISO-Zeitpunkt); null = nie */
  zuletzt?: string | null;
}

const namen = new Intl.Collator("de", { sensitivity: "base", numeric: true });

/** A bis Z wie im Telefonbuch: Umlaute bei ihrem Grundbuchstaben, Groß und klein gleich, „K-2“ vor „K-10“ */
export const nachName = <T extends KontaktEintrag>(kontakte: readonly T[]): T[] => [...kontakte].sort((a, b) => namen.compare(a.name, b.name));

/** Die zuletzt verwendeten Kontakte, der neueste zuerst; Kontakte ohne Verwendung fehlen */
export function zuletztVerwendet<T extends KontaktEintrag>(kontakte: readonly T[], anzahl = ZULETZT_ANZAHL): T[] {
  return kontakte
    .filter((kontakt) => kontakt.zuletzt)
    .sort((a, b) => (b.zuletzt! < a.zuletzt! ? -1 : b.zuletzt! > a.zuletzt! ? 1 : namen.compare(a.name, b.name)))
    .slice(0, anzahl);
}

/**
 * Die Liste für die Eingabe. Ohne Suche: oben „Zuletzt verwendet“, darunter alle Kontakte der Rolle von A bis Z; ein
 * zuletzt verwendeter steht so zweimal da, damit die Liste von A bis Z vollständig bleibt. Unter `GRUPPEN_AB` Kontakten
 * oder ohne zuletzt verwendeten bleibt es bei der einen Liste ohne Überschrift und ohne Doppelte. Mit Suche: alle Treffer
 * unter „n Treffer“, ohne Begrenzung, denn die Daten sind schon da und die Liste zeichnet stückweise. Die Reihenfolge der
 * Treffer bestimmt `searchOptions`: Treffer am Namensanfang und genau passende Nummern zuerst, sonst A bis Z.
 */
export function kontaktListe<T extends KontaktEintrag>(
  kontakte: readonly T[],
  suche: string,
  felder: (kontakt: T) => (string | null | undefined)[],
  rolle: "kunde" | "lieferant",
): SearchResult<T> {
  const alle = nachName(kontakte);
  if (suche.trim() !== "") {
    const { hits, total } = searchOptions(alle, suche, felder, Number.POSITIVE_INFINITY);
    return { hits, total, gruppen: hits.length > 0 ? [{ titel: `${total.toLocaleString("de-DE")} Treffer`, anzahl: hits.length }] : [] };
  }
  const zuletzt = zuletztVerwendet(kontakte);
  if (zuletzt.length === 0 || alle.length < GRUPPEN_AB) return { hits: alle, total: alle.length };
  const gruppen: TrefferGruppe[] = [
    { titel: "Zuletzt verwendet", anzahl: zuletzt.length },
    { titel: rolle === "kunde" ? "Alle Kunden, A bis Z" : "Alle Lieferanten, A bis Z", anzahl: alle.length },
  ];
  return { hits: [...zuletzt, ...alle], total: alle.length, gruppen };
}
