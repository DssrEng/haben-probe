import { formatDecimal, type BasisPoints } from "@haben/core";
import { type Basis, gefuellt, type PositionState, saetzeDerPositionen, type SteuerLautBeleg, wechsleBasis } from "./-beleg-positionen.ts";

/*
 * Steuer laut Beleg, die Haben selbst festhält (#1975): Beim Umschalten brutto ↔ netto bliebe die Steuer je Satz nicht immer
 * gleich (brutto rechnet sie aus Brutto minus Netto, netto aus dem Netto). Wo sie sich um Cents änderte, steht sie danach als
 * Steuer laut Beleg, damit das Umschalten keinen Betrag ändert. Ändert sich danach ein Betrag des Satzes oder fällt eine
 * Position weg, folgt sie wieder den Beträgen; eine eingetippte Steuer bleibt.
 */

/** Brutto ↔ netto: die umgeschalteten Positionen und die Steuer je Satz, die Haben dafür festhält */
export function basisWechseln(
  positionen: PositionState[],
  steuerLautBeleg: SteuerLautBeleg,
  von: Basis,
  nach: Basis,
): { positionen: PositionState[]; halten: SteuerLautBeleg } {
  const umgeschaltet = wechsleBasis(positionen, nach);
  const vorher = saetzeDerPositionen(positionen, steuerLautBeleg, von);
  const nachher = saetzeDerPositionen(umgeschaltet, steuerLautBeleg, nach);
  const halten = (vorher ?? []).filter((s) => !steuerLautBeleg[s.taxRate]?.trim() && nachher?.find((n) => n.taxRate === s.taxRate)?.tax !== s.tax);
  return { positionen: umgeschaltet, halten: Object.fromEntries(halten.map((s) => [s.taxRate, formatDecimal(s.tax)])) };
}

/** Die Steuer laut Beleg ohne die Sätze, deren festgehaltene Steuer wieder den Beträgen folgt */
export function ohneSaetze(steuerLautBeleg: SteuerLautBeleg, saetze: readonly BasisPoints[]): SteuerLautBeleg {
  return Object.fromEntries(Object.entries(steuerLautBeleg).filter(([satz]) => !saetze.includes(Number(satz))));
}

/** Die Sätze, deren Summe sich ändert, wenn die Positionen wegfallen; eine leere Zeile zählt nicht und ändert nichts */
export const saetzeDerEntfernten = (entfernt: readonly PositionState[]): BasisPoints[] => gefuellt(entfernt).map((p) => p.taxRate);
