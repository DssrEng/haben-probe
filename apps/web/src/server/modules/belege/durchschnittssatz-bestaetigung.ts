import { istEigenerSatz, leistungsdatum, type BasisPoints } from "@haben/core";
import { eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { today } from "../../today.ts";
import type { Document } from "./documents.ts";

/*
 * Bestätigung § 24 am Beleg (#696): Die Spalte average_tax_rate_applies sagt nur ja oder nein, nicht für welchen Satz. Damit
 * ein Haken für 7,8 % nicht auch 20 % freigibt, hält der Server ihn nur, solange er zum eigenen Satz des Belegs passt.
 */

export interface BestaetigungStand {
  applies: boolean;
  rates: readonly BasisPoints[];
  /** Tag der Leistung (satzDatum), nach dem sich der eigene Satz richtet */
  datum: string;
  reverseCharge: string | null;
}

const eigenerSatz = (stand: BestaetigungStand) => stand.rates.find((rate) => istEigenerSatz(rate, stand.datum, Boolean(stand.reverseCharge))) ?? null;

/**
 * Der Haken nach einer Änderung. Nennt die Eingabe den bestätigten Satz (`fuerSatz`, das Formular), gilt er nur für ihn.
 * Sonst bleibt ein gespeicherter Haken nur, solange der eigene Satz derselbe ist; ein neu gesetzter gilt. Ohne eigenen Satz
 * gibt es keinen Haken.
 */
export function bestaetigungNachAenderung(bisher: BestaetigungStand, neu: BestaetigungStand & { fuerSatz?: BasisPoints | null }): boolean {
  const satz = eigenerSatz(neu);
  if (!neu.applies || satz === null) return false;
  if (neu.fuerSatz != null) return neu.fuerSatz === satz;
  return !bisher.applies || eigenerSatz(bisher) === satz;
}

/** Tag, nach dem sich die Vorgaben des Steuersatzes richten (#696): der Tag der Leistung, ohne Belegdatum heute */
export const satzDatum = (doc: { documentDate: string | null; serviceFrom: string | null; serviceTo: string | null }, heute: string): string =>
  leistungsdatum({ belegdatum: doc.documentDate ?? heute, leistungVon: doc.serviceFrom, leistungBis: doc.serviceTo });

/** Der Haken beim Speichern oder neuen Auslesen: gegen die gespeicherten Beträge, bevor sie ersetzt werden */
export async function bestaetigungBeimSpeichern(
  tx: Tx,
  bisher: Pick<Document, "id" | "averageTaxRateApplies" | "documentDate" | "serviceFrom" | "serviceTo" | "reverseCharge">,
  neu: {
    applies: boolean;
    fuerSatz?: BasisPoints | null;
    rates: readonly BasisPoints[];
    documentDate: string | null;
    serviceFrom: string | null;
    serviceTo: string | null;
    reverseCharge: string | null;
  },
): Promise<boolean> {
  const alt = await tx.select({ taxRate: schema.documentAmounts.taxRate }).from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, bisher.id));
  const heute = today();
  return bestaetigungNachAenderung(
    { applies: bisher.averageTaxRateApplies, rates: alt.map((a) => a.taxRate), datum: satzDatum(bisher, heute), reverseCharge: bisher.reverseCharge },
    { applies: neu.applies, fuerSatz: neu.fuerSatz, rates: neu.rates, datum: satzDatum(neu, heute), reverseCharge: neu.reverseCharge },
  );
}
