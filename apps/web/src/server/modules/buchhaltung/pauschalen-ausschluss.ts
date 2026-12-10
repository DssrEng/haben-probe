import { type Cents, type PauschaleArt, pauschaleMonateAusDetails } from "@haben/core";
import { and, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

export interface PauschaleZeile {
  // id und reversesId braucht nur die Storno-Aufloesung; die reine Rechnung kommt ohne sie aus.
  id?: string;
  art: PauschaleArt;
  date: string;
  amount: Cents;
  details: Record<string, string | number | boolean | number[]>;
  reversesId?: string | null;
}

/**
 * Die Tagespauschale, die im Jahr mit dem Arbeitszimmer zusammenfaellt. Nr. 6c Satz 3 sagt "soweit": Wer den
 * Mittelpunkt nur einen Teil des Jahres hat, verliert die Tagespauschale nur fuer diese Monate. Ohne Arbeitszimmer
 * gibt es nichts auszuschliessen. Hat eine alte Buchung nur die Anzahl der Monate gespeichert, gilt sie ganzjaehrig,
 * weil Haben dann nicht weiss, welche Monate es sind.
 *
 * Die Rechnung steht ohne Datenbank da, damit sie ohne Postgres geprueft werden kann.
 */
export function tagespauschaleAusschlussAus(rows: readonly PauschaleZeile[]): {
  betrag: Cents;
  monate: number[];
  ganzjaehrig: boolean;
} {
  // Ein Storno ist eine eigene Zeile mit reversesId (reversePauschale). Die aufgehobene Buchung zaehlt damit so
  // wenig wie ihre Gegenzeile; sonst bliebe ein aufgehobenes Arbeitszimmer im Ausschluss stehen.
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const aktiv = rows.filter((r) => !r.reversesId && !(r.id !== undefined && aufgehoben.has(r.id)));
  const arbeitszimmer = aktiv.filter((r) => r.art === "arbeitszimmer");
  if (arbeitszimmer.length === 0) return { betrag: 0, monate: [], ganzjaehrig: false };
  const monate = new Set<number>();
  let ganzjaehrig = false;
  for (const r of arbeitszimmer) {
    if (Array.isArray(r.details.monate)) {
      for (const m of pauschaleMonateAusDetails(r.details)) monate.add(m);
    } else {
      ganzjaehrig = true;
    }
  }
  const betragImMonat = new Map<number, Cents>();
  for (const r of aktiv.filter((x) => x.art === "homeoffice")) {
    const monat = Number(r.date.slice(5, 7));
    betragImMonat.set(monat, (betragImMonat.get(monat) ?? 0) + r.amount);
  }
  // Was sich je Monat aufhebt, nimmt nichts heraus
  for (const [monat, betrag] of betragImMonat) {
    if (betrag <= 0) betragImMonat.delete(monat);
  }
  // Nur die Monate, die wirklich zusammenfallen: Ein Arbeitszimmer-Monat ohne Tagespauschale nimmt nichts heraus
  // und gehoert deshalb nicht in die Liste, die der Hinweis nennt.
  const betroffen: number[] = [];
  let ausschluss = 0;
  for (const [monat, betrag] of betragImMonat) {
    if (ganzjaehrig || monate.has(monat)) {
      ausschluss += betrag;
      betroffen.push(monat);
    }
  }
  return { betrag: ausschluss, monate: betroffen.sort((a, b) => a - b), ganzjaehrig };
}

/** Liest die Pauschalen des Jahres und rechnet den Ausschluss */
export async function tagespauschaleAusschluss(year: number): Promise<{
  betrag: Cents;
  monate: number[];
  ganzjaehrig: boolean;
}> {
  const rows = await db
    .select({
      id: schema.pauschalen.id,
      art: schema.pauschalen.art,
      date: schema.pauschalen.date,
      amount: schema.pauschalen.amount,
      details: schema.pauschalen.details,
      reversesId: schema.pauschalen.reversesId,
    })
    .from(schema.pauschalen)
    .where(and(gte(schema.pauschalen.date, `${year}-01-01`), lt(schema.pauschalen.date, `${year + 1}-01-01`)));
  return tagespauschaleAusschlussAus(rows);
}

/** Betrag der gebuchten Jahrespauschale eines Jahres nach Storno (0, wenn keine gebucht ist) */
export async function jahrespauschaleBetrag(year: number): Promise<Cents> {
  const rows = await db
    .select({ id: schema.pauschalen.id, amount: schema.pauschalen.amount, reversesId: schema.pauschalen.reversesId })
    .from(schema.pauschalen)
    .where(and(eq(schema.pauschalen.art, "arbeitszimmer"), gte(schema.pauschalen.date, `${year}-01-01`), lt(schema.pauschalen.date, `${year + 1}-01-01`)));
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  return rows.filter((r) => !r.reversesId && !(r.id !== undefined && aufgehoben.has(r.id))).reduce((sum, r) => sum + r.amount, 0);
}
