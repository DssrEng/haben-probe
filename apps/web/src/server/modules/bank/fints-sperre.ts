import type { Cents } from "@haben/core";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema, type Tx } from "../../db/index.ts";

/*
 * Sperre nach einer Überweisung über FinTS (#2722): Steht als letztes Ergebnis einer Überweisung „gesendet“,
 * „bestaetigt“, „unklar“ oder „ausgefuehrt“, kann die Bank das Geld schon abgebucht haben. Dann lässt sich der Beleg auf
 * keinem Weg noch einmal überweisen (FinTS, GiroCode, SEPA-Datei), bis der Inhaber ihn freigibt. Eigene Datei, weil
 * sepa-transfers.ts und fints-ueberweisung.ts sie beide brauchen.
 */

export type FintsUeberweisungStatus = (typeof schema.fintsTransferResults.$inferSelect)["status"];

const SPERREND: FintsUeberweisungStatus[] = ["gesendet", "bestaetigt", "unklar", "ausgefuehrt"];

export interface FintsUeberweisungSperre {
  status: FintsUeberweisungStatus;
  am: Date;
  amount: Cents;
  meldung: string | null;
}

/** Letztes Ergebnis je Überweisung über FinTS */
export function letzteErgebnisse(tx: Tx | typeof db = db) {
  return tx
    .selectDistinctOn([schema.fintsTransferResults.transferItemId], {
      itemId: schema.fintsTransferResults.transferItemId,
      status: schema.fintsTransferResults.status,
      message: schema.fintsTransferResults.message,
    })
    .from(schema.fintsTransferResults)
    .orderBy(schema.fintsTransferResults.transferItemId, desc(schema.fintsTransferResults.createdAt))
    .as("letzte");
}

/** Je Beleg die jüngste Überweisung über FinTS, die eine weitere sperrt */
export async function fintsSperren(documentIds: string[], tx: Tx | typeof db = db): Promise<Map<string, FintsUeberweisungSperre & { itemId: string }>> {
  if (documentIds.length === 0) return new Map();
  const letzte = letzteErgebnisse(tx);
  const rows = await tx
    .select({
      documentId: schema.sepaTransferItems.documentId,
      itemId: letzte.itemId,
      status: letzte.status,
      meldung: letzte.message,
      am: schema.sepaTransfers.createdAt,
      amount: schema.sepaTransferItems.amount,
    })
    .from(letzte)
    .innerJoin(schema.sepaTransferItems, eq(schema.sepaTransferItems.id, letzte.itemId))
    .innerJoin(schema.sepaTransfers, eq(schema.sepaTransfers.id, schema.sepaTransferItems.transferId))
    .where(and(inArray(schema.sepaTransferItems.documentId, documentIds), inArray(letzte.status, SPERREND)))
    .orderBy(desc(schema.sepaTransfers.createdAt));
  const map = new Map<string, FintsUeberweisungSperre & { itemId: string }>();
  for (const { documentId, ...sperre } of rows) if (!map.has(documentId)) map.set(documentId, sperre);
  return map;
}

export async function fintsSperre(documentId: string, tx: Tx | typeof db = db) {
  return (await fintsSperren([documentId], tx)).get(documentId) ?? null;
}

/** Warum der Beleg gesperrt ist, als Grund wie die übrigen unter „Überweisungen“ und am GiroCode */
export function sperrGrund(s: FintsUeberweisungSperre): string {
  return s.status === "ausgefuehrt"
    ? "Schon über die Bank überwiesen: am Beleg wieder freigeben, wenn noch etwas offen ist"
    : "Über die Bank überwiesen, Ausgang unklar: im Online-Banking nachsehen und am Beleg freigeben";
}
