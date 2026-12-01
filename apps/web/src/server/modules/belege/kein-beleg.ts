import { sql } from "drizzle-orm";
import type { schema } from "../../db/index.ts";

/**
 * Laut KI gar kein Beleg (#2353), dieselbe Regel wie keinBelegLautKi: nach fertiger KI-Auslesung, deren Antwort es sagt,
 * und nicht bei einer erkannten eigenen Ausgangsrechnung, deren Hinweis vorgeht. Für Liste und Schnellsuche.
 */
export const keinBelegSql = (d: typeof schema.documents) =>
  sql<boolean>`coalesce(${d.extractedBy} = 'ki' and ${d.extractionStatus} = 'fertig' and (${d.extraction} ->> 'keinBeleg')::boolean
    and (${d.extraction} -> 'eigeneRechnung') is null, false)`;
