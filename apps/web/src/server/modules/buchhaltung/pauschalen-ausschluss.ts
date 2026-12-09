import { type Cents, type PauschaleArt, pauschaleMonateAusDetails } from "@haben/core";
import { and, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

export interface PauschaleZeile {
  art: PauschaleArt;
  date: string;
  amount: Cents;
  details: Record<string, string | number | boolean | number[]>;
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
  // Stornozeilen zaehlen negativ: Sie heben die Pauschale auf und damit auch den Ausschluss
  const aktiv = rows.filter((r) => r.amount > 0);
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
      art: schema.pauschalen.art,
      date: schema.pauschalen.date,
      amount: schema.pauschalen.amount,
      details: schema.pauschalen.details,
    })
    .from(schema.pauschalen)
    .where(and(gte(schema.pauschalen.date, `${year}-01-01`), lt(schema.pauschalen.date, `${year + 1}-01-01`)));
  return tagespauschaleAusschlussAus(rows);
}

/** Betrag der gebuchten Jahrespauschale eines Jahres nach Storno (0, wenn keine gebucht ist) */
export async function jahrespauschaleBetrag(year: number): Promise<Cents> {
  const rows = await db
    .select({ amount: schema.pauschalen.amount })
    .from(schema.pauschalen)
    .where(
      and(
        eq(schema.pauschalen.art, "arbeitszimmer"),
        gte(schema.pauschalen.date, `${year}-01-01`),
        lt(schema.pauschalen.date, `${year + 1}-01-01`),
      ),
    );
  return rows.reduce((sum, r) => sum + r.amount, 0);
}
