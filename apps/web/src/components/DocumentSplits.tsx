import {
  allocateSplitTax,
  betrieblicherAnteil,
  bruttoAnteile,
  formatEuro,
  parseEuro,
  privaterAnteil,
  privatanteileAbspalten,
  PRIVATENTNAHME,
  type Aufteilungszeile,
  type Cents,
  type ExpenseCategory,
  type Prozent,
} from "@haben/core";
import { useState } from "react";
import { parsePrivatanteil } from "../lib/anteil.ts";
import type { BetragsSatz } from "../lib/betragszeile.ts";
import { SplitZeile, type ZeilenVorschau } from "./DocumentSplitsZeile.tsx";
import type { OwnAccountChoice } from "./EigenesKontoWahl.tsx";

/*
 * Aufteilung eines Belegs auf mehrere Kategorien (#271): Zeilen mit Kategorie, Steuersatz, Netto und Privatanteil. Die
 * Vorsteuer je Zeile verteilt Haben aus der Vorsteuer des Satzes, dann spalten die Zeilen mit Anteil ihre Entnahme vom
 * Brutto ab (#2274, #2303); die Vorschau zeigt so den gebuchten Betrag. Die Summen je Satz werden laufend gegen die
 * Beträge des Belegs geprüft.
 */

export type Rate = BetragsSatz;

/** Höchstzahl der Zeilen, wie `splits` in server/modules/belege/documents.ts */
const MAX_ZEILEN = 50;

export interface SplitRowState {
  key: number;
  category: ExpenseCategory | "";
  taxRate: Rate;
  net: string;
  /** Eigenes Sachkonto der Zeile (#270); leer = das Konto der Kategorie */
  ownAccountId: string;
  /** Beschreibung der Position, etwa aus Auslesung oder E-Rechnung (#1975); das Formular zeigt sie nicht, trägt sie aber mit */
  description: string;
  /**
   * Nur an einer gespeicherten Entnahme: ihre Steuer, wie Haben sie gespeichert hat (Anteil an der Steuer, #1975), mit Satz,
   * Netto und Steuer des Satzes von damals. Bleibt das alles und die Kategorie, geht sie beim Speichern mit; sonst verteilt
   * Haben nach Netto, etwa nach einer korrigierten Steuer laut Rechnung.
   */
  gespeichert?: { taxRate: Rate; net: Cents | null; tax: Cents; satzSteuer: Cents };
  /**
   * Privatanteil der Zeile in Prozent (#2274) als Text; leer heißt „Vorgabe der Firmendaten“, die der Server auflöst.
   * Gespeichert wird der Prozentwert nicht, sondern die Entnahme als eigene Position.
   */
  privateShare: string;
}

let nextSplitKey = 1;

export function splitRow(
  category: ExpenseCategory | "",
  taxRate: Rate,
  net: string,
  ownAccountId = "",
  description = "",
  tax: Cents | null = null,
  /** Steuer des Satzes am Beleg beim Laden; ohne sie geht die Steuer der Entnahme nicht mit */
  satzSteuer: Cents | null = null,
  /** Privatanteil der Zeile in Prozent (#2274); leer heißt die Vorgabe der Firmendaten */
  privateShare = "",
): SplitRowState {
  const gespeichert =
    category === PRIVATENTNAHME && tax !== null && satzSteuer !== null ? { gespeichert: { taxRate, net: parseEuro(net || "0"), tax, satzSteuer } } : {};
  return { key: nextSplitKey++, category, taxRate, net, ownAccountId, description, ...gespeichert, privateShare };
}

/** Die gespeicherte Steuer einer Entnahme, solange Kategorie, Satz, Netto und Steuer des Satzes unverändert sind; sonst null */
function gespeicherteSteuer(row: SplitRowState, saetze: readonly { taxRate: number; tax: number | null }[]): Cents | null {
  const g = row.gespeichert;
  // Verglichen wird der Betrag, nicht die Schreibweise: „2,5“ ist dasselbe Netto wie „2,50“
  if (!g || g.net === null || row.category !== PRIVATENTNAHME || row.taxRate !== g.taxRate || parseEuro(row.net || "0") !== g.net) return null;
  return saetze.find((satz) => satz.taxRate === g.taxRate)?.tax === g.satzSteuer ? g.tax : null;
}

/** Fehler am Privatanteil einer Zeile; leer ist die Vorgabe der Firmendaten, 0 bis 99 sind gültig */
export function privatanteilZeilenFehler(text: string): string | null {
  if (text.trim() === "") return null;
  const wert = parsePrivatanteil(text);
  return wert === null || wert >= 100 ? "Trag eine ganze Zahl von 0 bis 99 ein; 100 % wäre keine Betriebsausgabe mehr." : null;
}

/**
 * Der eingetragene Privatanteil einer Zeile als Zahl; null heißt „Feld leer", dann gilt die Vorgabe der Firmendaten, die
 * der Server einsetzt. Eine eingetragene 0 bleibt 0 (voll betrieblich) und ist nicht dasselbe wie ein leeres Feld.
 */
export function privatanteilDerZeile(text: string): Prozent | null {
  if (text.trim() === "") return null;
  const wert = parsePrivatanteil(text);
  return wert !== null && wert < 100 ? wert : null;
}

/**
 * Eingegebene Zeilen als Daten; null, wenn eine Zeile noch keine Kategorie, kein lesbares Netto oder keinen gültigen Anteil
 * hat. `saetze` sind die Beträge des Belegs je Satz, wie sie gerade im Formular stehen (gespeicherteSteuer).
 */
export function parseSplitRows(
  rows: SplitRowState[],
  saetze: readonly { taxRate: number; tax: number | null }[] = [],
):
  | {
      category: ExpenseCategory;
      taxRate: Rate;
      net: Cents;
      ownAccountId: string | null;
      description: string;
      tax: Cents | null;
      privateShare: Prozent | null;
    }[]
  | null {
  const parsed = rows.map((row) => ({
    category: row.category,
    taxRate: row.taxRate,
    net: parseEuro(row.net || "0"),
    ownAccountId: row.ownAccountId || null,
    description: row.description,
    tax: gespeicherteSteuer(row, saetze),
    privateShare: privatanteilDerZeile(row.privateShare),
  }));
  if (parsed.some((p) => p.category === "" || p.net === null)) return null;
  if (rows.some((row) => privatanteilZeilenFehler(row.privateShare) !== null)) return null;
  return parsed.map((p) => ({
    category: p.category as ExpenseCategory,
    taxRate: p.taxRate,
    net: p.net!,
    ownAccountId: p.ownAccountId,
    description: p.description,
    tax: p.tax,
    privateShare: p.privateShare,
  }));
}

type GeleseneZeile = NonNullable<ReturnType<typeof parseSplitRows>>[number];

/**
 * Die Zeilen, wie Haben sie beim Speichern abspaltet (#2274): Je Zeile mit Anteil steht ihre Entnahme direkt dahinter.
 * `steuer` ist die verteilte Steuer der Zeile (allocateSplitTax); erst sie, dann spaltet die Zeile davon ihren Anteil ab,
 * die Entnahme bringt ihre Steuer mit (#2303). `stellen` nennt für jede Formularzeile den Platz ihrer betrieblichen Zeile
 * in dieser Liste. Ohne einen einzigen Prozentwert bleibt es bei den Zeilen selbst (Fremdwährung, Altbestand). null,
 * solange eine Eingabe das Abspalten nicht zulässt (100 %, gerundet 0 Cent).
 */
function geteilteZeilen(
  lines: GeleseneZeile[],
  steuer: readonly Cents[],
  anteile: (Prozent | null)[],
): { zeilen: Aufteilungszeile[]; stellen: number[] } | null {
  const stellen: number[] = [];
  let platz = 0;
  lines.forEach((_line, i) => {
    stellen.push(platz);
    platz += anteile[i] !== null && anteile[i]! > 0 ? 2 : 1;
  });
  const mitSteuer: Aufteilungszeile[] = lines.map(({ privateShare: _prozent, tax: _steuer, ...zeile }, i) => ({ ...zeile, tax: steuer[i]! }));
  if (anteile.every((anteil) => anteil === null || anteil === 0)) return { zeilen: mitSteuer, stellen };
  try {
    return { zeilen: privatanteileAbspalten(mitSteuer, anteile), stellen };
  } catch {
    return null;
  }
}

const percent = (rate: number) => `${rate / 100} %`;

/**
 * Warum sich die Aufteilung nicht aufheben lässt, oder null, wenn sie es lässt (#2274): Trägt eine Zeile einen Anteil,
 * ginge die Entnahme beim Aufheben still verloren. Beim Aufheben wandert nur die Kategorie der ersten Zeile an den Beleg,
 * und bei zwei verschiedenen Sätzen passt der Anteil dort ohnehin nicht hin.
 */
export function aufhebenHindernis(rows: SplitRowState[], vorgabe: (category: string) => number = () => 0): string | null {
  const anteilige = rows.flatMap((row, i) => {
    const eingetragen = privatanteilDerZeile(row.privateShare);
    const anteil = eingetragen ?? (row.privateShare.trim() === "" && row.category !== "" ? vorgabe(row.category) : 0);
    return anteil > 0 && anteil < 100 ? [`${i + 1} (${anteil} %)`] : [];
  });
  if (anteilige.length === 0) return null;
  const welche = anteilige.length === 1 ? `Zeile ${anteilige[0]} trägt` : `die Zeilen ${anteilige.slice(0, -1).join(", ")} und ${anteilige.at(-1)} tragen`;
  return `Aufheben geht erst, wenn der Privatanteil weg ist: ${welche} eine Entnahme. Setz ihn dort auf 0 %, sonst ginge sie verloren.`;
}

export function DocumentSplits({
  rows,
  amounts,
  categories,
  ownAccounts = [],
  privateShares = {},
  jeFuerSich = false,
  disabled,
  onChange,
  onDissolve,
  taxLabel = "Vorsteuer",
  error = () => undefined,
}: {
  rows: SplitRowState[];
  /** Beträge des Belegs je Satz in Euro; null, solange ein Betrag oben nicht lesbar ist */
  amounts: { taxRate: Rate; net: number; tax: number }[] | null;
  categories: { value: string; label: string }[];
  /** Eigene Sachkonten (#270), je Zeile zur Kategorie wählbar */
  ownAccounts?: OwnAccountChoice[];
  /** Privatanteile der Firmendaten je Kategorie (#2274): Vorbelegung und Vorgabe einer Zeile ohne eigenen Wert */
  privateShares?: Partial<Record<string, number>>;
  /**
   * Der Privatanteil des Belegs ist mit Netto und Steuer je für sich gerundet gespeichert (#1975, jeFuerSichGerundet): so
   * ist er gebucht, und so rechnet die Vorschau der Zeile. Gilt am festgeschriebenen Beleg; offen gilt beim Speichern die
   * Regel vom Brutto.
   */
  jeFuerSich?: boolean;
  /** Gebucht oder während der Auslesung: nur ansehen */
  disabled: boolean;
  onChange: (rows: SplitRowState[]) => void;
  /** Aufteilung aufheben: wieder eine Kategorie für den ganzen Beleg */
  onDissolve: () => void;
  /** Fehler je Zeile aus der Prüfung beim Buchen (useSubmitCheck), erst danach zu sehen */
  error?: (feld: "kategorie" | "netto" | "privatanteil", key: number) => string | undefined;
  /** Steuer je Zeile: Vorsteuer, ohne Abzug Umsatzsteuer (#978), bei § 13b (#508) die selbst geschuldete Steuer */
  taxLabel?: string;
}) {
  const vorgabe = (category: string) => privateShares[category] ?? 0;
  // Was je Zeile gespeichert wird: der eingetragene Wert, sonst die Vorgabe der Firmendaten (der Server löst dasselbe auf)
  const anteile = rows.map((row): Prozent | null => {
    const eingetragen = privatanteilDerZeile(row.privateShare);
    if (eingetragen !== null || row.privateShare.trim() !== "" || row.category === "") return eingetragen;
    const wert = vorgabe(row.category);
    return wert > 0 && wert < 100 ? wert : null;
  });
  const lines = parseSplitRows(rows, amounts ?? []);
  // Erst die Steuer verteilen (wie beim Speichern), dann mit Steuer abspalten (#2274, #2303): Die Entnahme bringt ihre
  // Steuer mit, eine zweite Verteilung gäbe ihr wieder einen Anteil nach Netto
  const allocated =
    lines && amounts
      ? allocateSplitTax(
          lines.map(({ tax, ...line }) => (tax === null ? line : { ...line, tax })),
          amounts,
        )
      : null;
  const geteilt =
    allocated && lines
      ? geteilteZeilen(
          lines,
          allocated.map((line) => line.tax),
          anteile,
        )
      : null;
  // Anlagegüter werden über das Anlagenverzeichnis abgeschrieben und lassen sich nicht aufteilen
  const options = categories.filter((c) => c.value !== "anlage");
  const [dissolveHint, setDissolveHint] = useState<string | null>(null);

  const update = (key: number, patch: Partial<SplitRowState>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  // Aufheben ist nur erlaubt, solange keine Zeile einen Anteil trägt (#2274)
  const aufheben = () => {
    const hindernis = aufhebenHindernis(rows, vorgabe);
    if (hindernis) return setDissolveHint(hindernis);
    setDissolveHint(null);
    onDissolve();
  };

  return (
    <fieldset className="card" style={{ margin: 0 }} disabled={disabled} aria-describedby="split-hint">
      <legend style={{ fontWeight: 600, fontSize: 16, padding: 0, marginBottom: 4 }}>Aufteilung auf Kategorien</legend>
      <p id="split-hint" className="small muted" style={{ margin: 0 }}>
        Netto je Zeile; zusammen ergibt jeder Steuersatz das Netto des Belegs. Die {taxLabel} verteilt Haben anteilig, den Rundungscent bekommt die größte
        Zeile. Der Privatanteil steht je Zeile in der eingerückten Zeile darunter: Sein Platzhalter zeigt die Vorgabe der Firmendaten, die beim Speichern gilt,
        solange nichts eingetragen ist; gerechnet wird vom Brutto, beim Speichern entsteht die Entnahme.
      </p>
      {rows.map((row, index) => (
        <SplitZeile
          key={row.key}
          row={row}
          index={index}
          categories={options}
          ownAccounts={ownAccounts}
          tax={geteilt ? (geteilt.zeilen[geteilt.stellen[index]!]?.tax ?? null) : null}
          vorschau={vorschauFuer(
            index,
            parseEuro(row.net || "0"),
            allocated?.[index]?.tax ?? null,
            geteilt,
            anteile[index]!,
            vorgabe(row.category),
            jeFuerSich,
          )}
          taxLabel={taxLabel}
          error={error}
          update={(patch) => update(row.key, patch)}
          // Eine Aufteilung braucht zwei Zeilen: An ihnen fehlt „Entfernen“ (DESIGN.md, Gesperrte Knöpfe)
          remove={rows.length > 2 ? () => onChange(rows.filter((r) => r.key !== row.key)) : null}
        />
      ))}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        {/* Bei der Höchstzahl steht die Grenze an der Stelle des Knopfs (DESIGN.md, Gesperrte Knöpfe) */}
        {rows.length < MAX_ZEILEN ? (
          <button type="button" className="btn btn-dashed" onClick={() => onChange([...rows, splitRow("", rows.at(-1)?.taxRate ?? 1900, "")])}>
            + Zeile
          </button>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            Höchstens {MAX_ZEILEN} Zeilen.
          </p>
        )}
        <button type="button" className="btn" onClick={aufheben}>
          Aufteilung aufheben
        </button>
        {dissolveHint && (
          <p className="small" role="status" style={{ margin: 0, flexBasis: "100%" }}>
            {dissolveHint}
          </p>
        )}
      </div>
      <SummenJeSatz rows={rows} amounts={amounts} />
    </fieldset>
  );
}

/**
 * Was eine Zeile mit ihrem Privatanteil ergibt: vorbelegter Wert, privater und betrieblicher Teil, Steuer der Zeile. Der
 * private Teil ist nach B2 der gerundete Anteil am Brutto der Zeile, sein Netto Brutto minus Steuer (#2303). Ist der Beleg
 * mit Netto und Steuer je für sich gerundet gebucht (jeFuerSich, Migration 0352), zeigt die Zeile diesen Betrag: dann ist
 * der private Teil je Betrag der gerundete Anteil (betrieblicherAnteil, wie die Vorschau der Vorsteuer), die Steuer der
 * Entnahme ist bei beiden dieselbe.
 */
function vorschauFuer(
  index: number,
  netto: Cents | null,
  steuer: Cents | null,
  geteilt: ReturnType<typeof geteilteZeilen>,
  anteil: Prozent | null,
  vorgabe: number,
  jeFuerSich: boolean,
): ZeilenVorschau {
  const teile =
    netto !== null && steuer !== null && anteil !== null && anteil > 0
      ? jeFuerSich
        ? {
            private: { net: privaterAnteil(netto, anteil), tax: privaterAnteil(steuer, anteil) },
            business: { net: betrieblicherAnteil(netto, anteil), tax: betrieblicherAnteil(steuer, anteil) },
          }
        : bruttoAnteile({ net: netto, tax: steuer }, anteil)
      : null;
  return {
    vorgabe,
    anteil: teile === null ? null : anteil,
    privat: teile?.private.net ?? 0,
    betrieblich: teile?.business.net ?? null,
    steuer: geteilt ? (geteilt.zeilen[geteilt.stellen[index]!]?.tax ?? null) : null,
  };
}

/** Summe der Zeilen je Satz gegen das Netto des Belegs, mit dem Rest, der noch zu verteilen ist */
function SummenJeSatz({ rows, amounts }: { rows: SplitRowState[]; amounts: { taxRate: Rate; net: number }[] | null }) {
  const parsed = rows.map((row) => parseEuro(row.net || "0"));
  const rates = [...new Set([...(amounts ?? []).map((a) => a.taxRate), ...rows.map((r) => r.taxRate)])].sort((a, b) => b - a);
  return (
    <ul className="small" aria-live="polite" style={{ margin: 0, paddingLeft: 20 }}>
      {rates.map((rate) => {
        const target = amounts?.find((a) => a.taxRate === rate)?.net ?? 0;
        const sum = rows.reduce((s, row, i) => (row.taxRate === rate ? s + (parsed[i] ?? 0) : s), 0);
        const rest = target - sum;
        return (
          <li key={rate}>
            {percent(rate)}: Zeilen {formatEuro(sum)} von {formatEuro(target)} netto
            {amounts === null ? "" : rest === 0 ? " · stimmt" : rest > 0 ? ` · noch ${formatEuro(rest)} zu verteilen` : ` · ${formatEuro(-rest)} zu viel`}
          </li>
        );
      })}
    </ul>
  );
}
