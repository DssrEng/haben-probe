import { lineAmount, type Millis } from "./invoice.ts";
import { type Cents, formatEuro } from "./money.ts";

/**
 * Kilometergeld für Fahrten mit dem Privatfahrzeug hinter einer Schnittstelle, die ein Länderpaket ersetzen kann
 * (#2359): Haben rechnet mit dem deutschen Anbieter, Haben AT liefert in `packages/at` den österreichischen
 * (haben-at#14). Strecke und Betrag rechnet `fahrtKilometergeld` für Formular und Server an einer Stelle.
 */
export interface KilometergeldAnbieter {
  /** Fahrzeugarten für Auswahl und Liste; die Kennung steht in den Details der Pauschale */
  fahrzeuge: readonly { id: string; label: string }[];
  /** Satz in Cent je Kilometer und Kennung des Rechtsstands; null heißt kein Satz, gebucht wird dann nichts */
  satz(datum: string, fahrzeug: string): { satz: Cents; stand: string } | null;
  /** Hinweis über dem Formular für Fahrten */
  hinweis: string;
}

/** Kilometersatz für betriebliche Fahrten mit dem Privatfahrzeug nach § 5 Abs. 2 BRKG: Auto 0,30 €, andere motorisierte Fahrzeuge 0,20 € */
const KM_SATZ_DE: Record<string, Cents> = { pkw: 30, andere: 20 };

export const kilometergeldDE: KilometergeldAnbieter = {
  fahrzeuge: [
    { id: "pkw", label: "Auto" },
    { id: "andere", label: "Motorrad, Roller oder Moped" },
  ],
  satz: (_datum, fahrzeug) => {
    const satz = Object.hasOwn(KM_SATZ_DE, fahrzeug) ? KM_SATZ_DE[fahrzeug] : undefined;
    return satz === undefined ? null : { satz, stand: "brkg" };
  },
  hinweis:
    `Fahrten zu Kunden, Terminen und auf Geschäftsreisen mit deinem privaten Fahrzeug: ${formatEuro(30)} je gefahrenem Kilometer mit dem Auto, ` +
    `${formatEuro(20)} mit Motorrad oder Roller. Arbeitest du dauerhaft beim selben Kunden, kann dort eine Betriebsstätte entstehen; dann zählen ` +
    "die Wege dorthin als „Wege zur Betriebsstätte“ mit der Entfernungspauschale, nicht mit dem Kilometersatz.",
};

export function fahrzeugLabel(anbieter: KilometergeldAnbieter, id: string): string {
  return anbieter.fahrzeuge.find((f) => f.id === id)?.label ?? id;
}

/** Gefahrene Strecke in Tausendsteln Kilometer: die Eingabe auf eine Nachkommastelle, bei hin und zurück doppelt */
export function fahrtStrecke(km: number, hinUndZurueck: boolean): Millis {
  if (!(km > 0)) return 0;
  const zehntel = Math.round(km * 10);
  return (hinUndZurueck ? zehntel * 2 : zehntel) * 100;
}

export interface FahrtKilometergeld {
  /** Strecke in Tausendsteln Kilometer */
  strecke: Millis;
  satz: Cents;
  stand: string;
  /** Strecke mal Satz, kaufmännisch auf Cent gerundet wie eine Rechnungszeile */
  betrag: Cents;
}

/** Kilometergeld einer Fahrt; null, wenn der Anbieter für Datum und Fahrzeug keinen Satz hat */
export function fahrtKilometergeld(
  anbieter: KilometergeldAnbieter,
  fahrt: { datum: string; km: number; fahrzeug: string; hinUndZurueck: boolean },
): FahrtKilometergeld | null {
  const satz = anbieter.satz(fahrt.datum, fahrt.fahrzeug);
  if (!satz) return null;
  const strecke = fahrtStrecke(fahrt.km, fahrt.hinUndZurueck);
  return { strecke, satz: satz.satz, stand: satz.stand, betrag: lineAmount(strecke, satz.satz) };
}
