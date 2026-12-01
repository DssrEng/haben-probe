import { formatDecimal, formatEuro, type Cents, type ExpenseCategory, type Prozent } from "@haben/core";
import { CategoryCombobox } from "./CategoryCombobox.tsx";
import type { Rate, SplitRowState } from "./DocumentSplits.tsx";
import { EigenesKontoWahl, passendesKonto, type OwnAccountChoice } from "./EigenesKontoWahl.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";

/** Was der Privatanteil einer Zeile ergibt: Vorbelegung, privater und betrieblicher Teil, Steuer der Zeile (#2274) */
export interface ZeilenVorschau {
  vorgabe: number;
  anteil: Prozent | null;
  privat: Cents;
  betrieblich: Cents | null;
  steuer: Cents | null;
}

/**
 * Was die Wahl einer Kategorie an einer Zeile ändert (#2274): Kategorie und das passende eigene Konto; der eingetragene
 * Privatanteil bleibt, wie er ist. Ein Vorschlag der Firmendaten kommt nicht als Wert ins Feld: Er steht als Platzhalter
 * am leeren Feld und gilt beim Speichern. Eingetragen würde er die ausdrückliche 0 („voll betrieblich“) überschreiben, und
 * ohne Vorgabe schriebe die Wahl die 0 als Wert hinein, die doch nur eine Aussage des Nutzers sein darf.
 */
export function kategorieWahl(next: string, row: SplitRowState, ownAccounts: OwnAccountChoice[]): Partial<SplitRowState> {
  return { category: next as ExpenseCategory | "", ownAccountId: passendesKonto(ownAccounts, next, row.ownAccountId) };
}

/**
 * Eine Zeile der Aufteilung in zwei Zeilen (#2274): oben Kategorie, Satz und Netto mit der anteiligen Steuer, darunter
 * eingerückt der Privatanteil mit der Vorschau; dazu das Entfernen und das eigene Sachkonto.
 */
export function SplitZeile({
  row,
  index,
  categories,
  ownAccounts,
  tax,
  vorschau,
  taxLabel,
  error,
  update,
  remove,
}: {
  row: SplitRowState;
  index: number;
  categories: { value: string; label: string }[];
  ownAccounts: OwnAccountChoice[];
  /** Anteilige Steuer der Zeile; null, solange eine Zeile oder ein Betrag des Belegs nicht lesbar ist */
  tax: number | null;
  /** Vorbelegter Anteil und was er ergibt; ohne Anteil bleibt es bei „voll betrieblich“ */
  vorschau: ZeilenVorschau;
  taxLabel: string;
  error: (feld: "kategorie" | "netto" | "privatanteil", key: number) => string | undefined;
  update: (patch: Partial<SplitRowState>) => void;
  /** null: Die Zeile lässt sich nicht entfernen, der Knopf fehlt */
  remove: (() => void) | null;
}) {
  const anteilText =
    vorschau.anteil === null
      ? "voll betrieblich"
      : `${vorschau.anteil} % = ${formatEuro(vorschau.privat)} privat, ${formatEuro(vorschau.betrieblich ?? 0)} betrieblich, ${taxLabel} ${
          vorschau.steuer === null ? "–" : formatDecimal(vorschau.steuer)
        }`;
  return (
    <div className="document-split-row">
      <Field label={`Kategorie Zeile ${index + 1}`} error={error("kategorie", row.key)}>
        {(control) => (
          <CategoryCombobox {...control} categories={categories} value={row.category} onChoose={(next) => update(kategorieWahl(next, row, ownAccounts))} />
        )}
      </Field>
      <Field label="Satz">
        {(control) => (
          <select {...control} value={row.taxRate} onChange={(e) => update({ taxRate: Number(e.target.value) as Rate })}>
            <option value={1900}>19 %</option>
            <option value={700}>7 %</option>
            <option value={0}>0 %</option>
          </select>
        )}
      </Field>
      <Field label="Netto" hint={`${taxLabel} ${tax === null ? "–" : formatDecimal(tax)}`} error={error("netto", row.key)}>
        {(control) => (
          <input {...control} className="amount" inputMode="decimal" value={row.net} placeholder="0,00" onChange={(e) => update({ net: e.target.value })} />
        )}
      </Field>
      {remove && (
        <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Zeile ${index + 1} der Aufteilung entfernen`} onClick={remove}>
          <Icon name="close" size={16} />
        </button>
      )}
      <div className="document-split-nebenzeile">
        <Field label={`Privatanteil Zeile ${index + 1}`} hint={anteilText} error={error("privatanteil", row.key)}>
          {(control) => (
            <input
              {...control}
              className="amount"
              inputMode="numeric"
              value={row.privateShare}
              // Die Vorgabe der Firmendaten ist ein Platzhalter, kein Wert (#2274); leer heißt: sie gilt beim Speichern
              placeholder={vorschau.vorgabe > 0 ? `${vorschau.vorgabe} %` : undefined}
              onChange={(e) => update({ privateShare: e.target.value })}
            />
          )}
        </Field>
      </div>
      <EigenesKontoWahl
        accounts={ownAccounts}
        category={row.category}
        value={row.ownAccountId}
        onChange={(ownAccountId) => update({ ownAccountId })}
        style={{ gridColumn: "1 / -1" }}
      />
    </div>
  );
}
