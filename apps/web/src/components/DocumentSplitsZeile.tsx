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

/** Eine Zeile der Aufteilung: Kategorie, Satz, Netto mit der anteiligen Steuer, Privatanteil, Entfernen und das eigene Sachkonto */
export function SplitZeile({
  row,
  index,
  categories,
  ownAccounts,
  tax,
  vorschau,
  taxLabel,
  vorgabe,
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
  /** Privatanteil der Firmendaten zu einer Kategorie (#2274) */
  vorgabe: (category: string) => number;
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
          <CategoryCombobox
            {...control}
            categories={categories}
            value={row.category}
            onChoose={(next) =>
              update({
                category: next as ExpenseCategory | "",
                ownAccountId: passendesKonto(ownAccounts, next, row.ownAccountId),
                // Vorbelegt aus den Firmendaten; ein schon eingetragener Wert bleibt stehen (#2274)
                ...(row.privateShare.trim() === "" ? { privateShare: String(next === "" ? 0 : vorgabe(next)) } : {}),
              })
            }
          />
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
      <Field label={`Privatanteil Zeile ${index + 1}`} hint={anteilText} error={error("privatanteil", row.key)}>
        {(control) => (
          <input
            {...control}
            className="amount"
            inputMode="numeric"
            value={row.privateShare}
            placeholder={`${vorschau.vorgabe} %`}
            onChange={(e) => update({ privateShare: e.target.value })}
          />
        )}
      </Field>
      {remove && (
        <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Zeile ${index + 1} der Aufteilung entfernen`} onClick={remove}>
          <Icon name="close" size={16} />
        </button>
      )}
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
