import type { AfaVerteilung } from "./bwa-afa.ts";
import { FORM43, euerZeileLabel, euerZeilenKonto, type Form43Anteil } from "./bwa.ts";
import { imZeitraum, type Zeitraum } from "./bwa-zeitraum.ts";
import type { EuerLineKey } from "./euer.ts";
import type { Cents } from "./money.ts";

/*
 * Kontennachweis der BWA (#1635) für den Export: je Zeile, was darin steht, nur für den gewählten Zeitraum. Form 43 rechnet
 * aus den Zeilen der EÜR; der Nachweis steht deshalb je Konto der Kategorie bzw. Pauschale und, wo eine Zeile der EÜR kein
 * eigenes Konto hat (Erlöse, Umsatzsteuer, Vorsteuer), je Zeile der EÜR. Die AfA aus dem Anlagenverzeichnis steht je Anlage
 * mit dem Vermerk, wie die BWA sie verteilt. Form 01 bildet der Server aus den Salden (bwa-form01.ts) im selben Format.
 */

/** Was ein Betrag der AfA ohne eigene Buchung im Nachweis und im Drilldown heißt */
export const AFA_VERTEILUNG_TEXT: Record<AfaVerteilung, string> = {
  anteilig: "anteilig",
  voll: "voll im Anschaffungsmonat",
  abweichung: "Abweichung der Jahres-AfA",
};

/** Ein Posten im Nachweis: ein Konto, eine Zeile der EÜR ohne eigenes Konto oder eine Anlage */
export interface BwaNachweisPosten {
  konto: string | null;
  bezeichnung: string;
  betrag: Cents;
  /** Nur aus dem Anlagenverzeichnis: wie die BWA den Betrag verteilt, etwa „anteilig“ */
  vermerk?: string;
}

export interface BwaNachweisZeile {
  key: string;
  label: string;
  posten: BwaNachweisPosten[];
  /** Form 01: die Anlagen, deren Beträge schon in den Konten oben stehen; Form 43 führt sie unter `posten` */
  davon: BwaNachweisPosten[];
}

/**
 * Vermerk einer Anlage aus den Verteilungen ihrer Beträge im Zeitraum, etwa „anteilig, Abweichung der Jahres-AfA“; ohne
 * Verteilung „laut Anlagenverzeichnis“ (aus dem Plan, etwa der Restbuchwert) bzw. „gebucht“
 */
export function anlagenVermerk(verteilungen: ReadonlySet<AfaVerteilung>, ausPlan: boolean): string {
  const texte = (Object.keys(AFA_VERTEILUNG_TEXT) as AfaVerteilung[]).filter((v) => verteilungen.has(v)).map((v) => AFA_VERTEILUNG_TEXT[v]);
  if (texte.length > 0) return texte.join(", ");
  return ausPlan ? "laut Anlagenverzeichnis" : "gebucht";
}

/** Konten aufsteigend, dann Zeilen der EÜR ohne Konto, dann Anlagen, je nach Bezeichnung */
export function nachweisOrdnung(a: BwaNachweisPosten, b: BwaNachweisPosten): number {
  const rang = (p: BwaNachweisPosten) => (p.konto !== null ? 0 : p.vermerk === undefined ? 1 : 2);
  return rang(a) - rang(b) || (a.konto ?? "").localeCompare(b.konto ?? "") || a.bezeichnung.localeCompare(b.bezeichnung, "de");
}

interface Sammlung {
  posten: BwaNachweisPosten;
  verteilungen: Set<AfaVerteilung>;
  ausPlan: boolean;
}

/** Ein Anteil in die Sammlung seiner Zeile: je Anlage bzw. je Kontenrahmen und Zeile der EÜR */
function sammeln(jeZeile: Map<string, Map<string, Sammlung>>, zeile: string, a: Form43Anteil): void {
  const gruppen = jeZeile.get(zeile) ?? new Map<string, Sammlung>();
  jeZeile.set(zeile, gruppen);
  const { anlage } = a.quelle;
  const schluessel = anlage ? `anlage|${anlage.id}` : `${a.kontenrahmen}|${a.euerZeile}`;
  const s = gruppen.get(schluessel) ?? {
    posten: anlage
      ? { konto: null, bezeichnung: anlage.name, betrag: 0 }
      : {
          konto: euerZeilenKonto(a.kontenrahmen, a.euerZeile as EuerLineKey),
          bezeichnung: euerZeileLabel(a.euerZeile),
          betrag: 0,
        },
    verteilungen: new Set<AfaVerteilung>(),
    ausPlan: false,
  };
  s.posten.betrag += a.betrag;
  if (anlage?.verteilung) s.verteilungen.add(anlage.verteilung);
  if (anlage?.ausPlan) s.ausPlan = true;
  gruppen.set(schluessel, s);
}

/** Der Nachweis der Form 43 aus den Anteilen: je Zeile mit Beträgen die Konten bzw. Zeilen der EÜR und die Anlagen im Zeitraum */
export function form43Nachweis(anteile: readonly Form43Anteil[], zeitraum: Zeitraum): BwaNachweisZeile[] {
  const jeZeile = new Map<string, Map<string, Sammlung>>();
  for (const a of anteile) {
    if (!imZeitraum(zeitraum, a.datum)) continue;
    // Der nicht abziehbare Teil steht bei seiner Kostenart und noch einmal in der Überleitung (form43)
    for (const zeile of a.euerZeile === "nichtAbziehbar" ? [a.zeile, "nichtAbziehbar"] : [a.zeile]) sammeln(jeZeile, zeile, a);
  }
  return FORM43.flatMap((d) => {
    const gruppen = [...(jeZeile.get(d.key)?.entries() ?? [])];
    const posten = gruppen
      .map(([schluessel, s]) => (schluessel.startsWith("anlage|") ? { ...s.posten, vermerk: anlagenVermerk(s.verteilungen, s.ausPlan) } : s.posten))
      .filter((p) => p.betrag !== 0)
      .sort(nachweisOrdnung);
    return posten.length > 0 ? [{ key: d.key, label: d.label, posten, davon: [] }] : [];
  });
}
