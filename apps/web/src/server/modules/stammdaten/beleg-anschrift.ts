import { eq } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { loadCompany } from "./company.ts";

/*
 * Anschrift auf den Belegen an Kunden (#923), etwa eine Geschäftsanschrift mit c/o: Einstellungen › Rechnungen. Ohne
 * Straße, PLZ und Ort steht die Firmenanschrift auf den Belegen; ELSTER, Lohn und Bescheinigungen nehmen immer die.
 */

/** Fehlt ein Feld, ist es leer, etwa in einer Einstellungsdatei vor #923 */
export const belegAnschriftSchema = z
  .object({
    belegAdresszusatz: z.string().trim().max(100).default(""),
    belegStrasse: z.string().trim().max(200).default(""),
    belegPlz: z
      .string()
      .trim()
      .regex(/^(\d{5})?$/, "PLZ hat fünf Ziffern")
      .default(""),
    belegOrt: z.string().trim().max(100).default(""),
  })
  // Eine halbe Anschrift stünde auf jeder Rechnung falsch: ganz oder gar nicht
  .refine((a) => new Set([a.belegStrasse, a.belegPlz, a.belegOrt].map(Boolean)).size === 1, {
    message: "Anschrift auf Belegen: Straße, PLZ und Ort angeben oder alle drei leer lassen",
    path: ["belegStrasse"],
  });

export type BelegAnschrift = z.infer<typeof belegAnschriftSchema>;

/** Schreibt die Anschrift auf Belegen in der Transaktion des Aufrufers, etwa beim Instanzwechsel */
export async function belegAnschriftIn(tx: Tx, input: BelegAnschrift): Promise<void> {
  await tx
    .update(schema.company)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(schema.company.id, 1));
}

export async function saveBelegAnschrift(actor: string, input: BelegAnschrift): Promise<void> {
  await loadCompany();
  await withActor(actor, (tx) => belegAnschriftIn(tx, input));
}
