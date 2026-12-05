import type { AfaVerteilung } from "./bwa-afa.ts";
import { FORM43, euerZeileLabel, euerZeilenKonto, type Form43Anteil } from "./bwa.ts";
import { imZeitraum, type Zeitraum } from "./bwa-zeitraum.ts";
import type { Cents } from "./money.ts";
import type { Kontenrahmen } from "./posting.ts";

/*
 * Kontennachweis der BWA (#1635) für den Export: je Zeile, was darin steht, nur für den gewählten Zeitraum. Form 43 rechnet
 * aus den Zeilen der EÜR; der Nachweis steht je Konto der Buchungszeilen, aus denen die Beträge kommen (Erlöse, Umsatzsteuer,
 * Vorsteuer und Kosten gleich), bei einer Zahlung anteilig aus den Zeilen der Rechnung bzw. des Belegs. Ohne Konto bleibt, was
 * Haben ableitet: die AfA aus dem Anlagenverzeichnis je Anlage mit dem Vermerk, wie die BWA sie verteilt, und der nicht
 * abziehbare Teil. Form 01 bildet der Server aus den Salden (bwa-form01.ts) im selben Format.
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

/** Name eines Kontos für den Nachweis; der Server kennt auch die eigenen Konten */
export type KontoName = (kontenrahmen: Kontenrahmen, konto: string) => string;

const neu = (posten: BwaNachweisPosten): Sammlung => ({ posten, verteilungen: new Set<AfaVerteilung>(), ausPlan: false });

/** Betrag in die Gruppe `schluessel` einer Sammlung, die Gruppe bei Bedarf neu */
function addieren(gruppen: Map<string, Sammlung>, schluessel: string, posten: () => BwaNachweisPosten, betrag: Cents): Sammlung {
  const s = gruppen.get(schluessel) ?? neu(posten());
  s.posten.betrag += betrag;
  gruppen.set(schluessel, s);
  return s;
}

/**
 * Ein Anteil in die Sammlung seiner Zeile: je Anlage, sonst je Konto der Buchungszeilen. Was kein Konto mitbringt, steht beim
 * Konto der Kategorie bzw. Pauschale oder, ohne eines, mit der Bezeichnung der Zeile der EÜR (etwa der nicht abziehbare Teil).
 */
function sammeln(jeZeile: Map<string, Map<string, Sammlung>>, zeile: string, a: Form43Anteil, kontoName: KontoName): void {
  const gruppen = jeZeile.get(zeile) ?? new Map<string, Sammlung>();
  jeZeile.set(zeile, gruppen);
  const nachKonto = (kr: Kontenrahmen, konto: string, betrag: Cents) =>
    addieren(gruppen, `konto|${kr}|${konto}`, () => ({ konto, bezeichnung: kontoName(kr, konto), betrag: 0 }), betrag);
  const { anlage } = a.quelle;
  if (anlage) {
    const s = addieren(gruppen, `anlage|${anlage.id}`, () => ({ konto: null, bezeichnung: anlage.name, betrag: 0 }), a.betrag);
    if (anlage.verteilung) s.verteilungen.add(anlage.verteilung);
    if (anlage.ausPlan) s.ausPlan = true;
    return;
  }
  // Der nicht abziehbare Teil bringt keine Konten mit (form43Anteile): Er ist abgeleitet
  const konten = a.konten ?? [];
  for (const k of konten) nachKonto(k.kontenrahmen, k.konto, k.betrag);
  const rest = a.betrag - konten.reduce((s, k) => s + k.betrag, 0);
  const konto = a.euerZeile === "nichtAbziehbar" ? null : euerZeilenKonto(a.kontenrahmen, a.euerZeile);
  if (konto) nachKonto(a.kontenrahmen, konto, rest);
  else addieren(gruppen, `${a.kontenrahmen}|${a.euerZeile}`, () => ({ konto: null, bezeichnung: euerZeileLabel(a.euerZeile), betrag: 0 }), rest);
}

/** Der Nachweis der Form 43 aus den Anteilen: je Zeile mit Beträgen die Konten bzw. Zeilen der EÜR und die Anlagen im Zeitraum */
export function form43Nachweis(anteile: readonly Form43Anteil[], zeitraum: Zeitraum, kontoName: KontoName): BwaNachweisZeile[] {
  const jeZeile = new Map<string, Map<string, Sammlung>>();
  for (const a of anteile) {
    if (!imZeitraum(zeitraum, a.datum)) continue;
    // Der nicht abziehbare Teil steht bei seiner Kostenart und noch einmal in der Überleitung (form43)
    for (const zeile of a.euerZeile === "nichtAbziehbar" ? [a.zeile, "nichtAbziehbar"] : [a.zeile]) sammeln(jeZeile, zeile, a, kontoName);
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
