import { ACCOUNTS, gewinnanteile, type Cents, type Kontenrahmen } from "@haben/core";
import { and, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/** Die unzugeordneten Zeilen können etwa aus dem Import oder von privat bezahlten Belegen stammen. */
async function privateBewegungen(year: number) {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const kontenrahmen: Kontenrahmen[] = ["SKR03", "SKR04"];
  const reihen = await db
    .select({ number: e.gbrPartnerNumber, kontenrahmen: e.kontenrahmen, konto: l.account, saldo: sql<string>`sum(${l.debit} - ${l.credit})` })
    .from(e)
    .innerJoin(l, eq(e.id, l.entryId))
    .where(
      and(
        gte(e.date, `${year}-01-01`),
        lt(e.date, `${year + 1}-01-01`),
        or(
          ...kontenrahmen.map((kr) => {
            const { privateinlagen, privatentnahmen } = ACCOUNTS[kr];
            return and(eq(e.kontenrahmen, kr), inArray(l.account, [privateinlagen, privatentnahmen]));
          }),
        ),
      ),
    )
    .groupBy(e.gbrPartnerNumber, e.kontenrahmen, l.account);
  const bewegungen = new Map<number | null, { einlagen: Cents; entnahmen: Cents }>();
  for (const reihe of reihen) {
    const summe = bewegungen.get(reihe.number) ?? { einlagen: 0, entnahmen: 0 };
    if (reihe.konto === ACCOUNTS[reihe.kontenrahmen].privateinlagen) summe.einlagen -= Number(reihe.saldo);
    else summe.entnahmen += Number(reihe.saldo);
    bewegungen.set(reihe.number, summe);
  }
  return bewegungen;
}

/** Anteil am Gesamthandsgewinn nach § 709 Abs. 3 BGB als Grundlage der Feststellung nach § 180 Abs. 1 Satz 1 Nr. 2 Buchst. a AO. */
export async function gbrReport(year: number, gewinn: Cents) {
  const p = schema.gbrPartners;
  const s = schema.gbrShares;
  const [beteiligte, bewegungen] = await Promise.all([
    db
      .select({ number: p.id, name: p.name, gewicht: s.weight })
      .from(p)
      .leftJoin(s, and(eq(s.partnerNumber, p.id), eq(s.year, year)))
      .orderBy(p.id),
    privateBewegungen(year),
  ]);
  const gewichte = beteiligte.map(({ gewicht }) => gewicht ?? 0);
  const gewichtSumme = gewichte.reduce((summe, gewicht) => summe + gewicht, 0);
  const ergebnisse = gewichtSumme > 0 ? gewinnanteile(gewinn, gewichte) : [];
  const leer = { einlagen: 0, entnahmen: 0 };
  const rows = beteiligte.map((p, i) => ({
    ...p,
    gewinnanteil: p.gewicht === null ? null : (ergebnisse[i] ?? null),
    ...(bewegungen.get(p.number) ?? leer),
  }));
  return { year, gewinn, gewichtSumme, rows, ohneZuordnung: bewegungen.get(null) ?? leer };
}
