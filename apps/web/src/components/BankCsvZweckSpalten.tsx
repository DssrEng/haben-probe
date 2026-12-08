import { useState } from "react";
import type { BankCsvFile, BankCsvMapping } from "@haben/import/bank-zuordnung";
import { SpaltenOptionen } from "./BankCsvRohzeilen.tsx";
import { Field } from "./Field.tsx";

/**
 * Weitere Spalten für den Verwendungszweck (#2442): Manche Banken verteilen ihn auf mehrere Spalten, etwa ING Business
 * für DATEV auf „Verwendungszweck 1“ bis „14“. Haben hängt sie in dieser Reihenfolge mit Leerzeichen an.
 */
export function BankCsvZweckSpalten({
  records,
  headerRow,
  mapping,
  onChange,
}: {
  records: BankCsvFile["records"];
  headerRow: number;
  mapping: BankCsvMapping;
  onChange: (extraPurposeColumns: number[]) => void;
}) {
  const spalten = mapping.extraPurposeColumns ?? [];
  const [offen, setOffen] = useState(() => spalten.length > 0 && spalten.length <= 3);
  const setzen = (at: number, value: string) => {
    const next = [...spalten];
    if (value === "") next.splice(at, 1);
    else next[at] = Number(value);
    onChange(next);
  };
  return (
    // Offen beginnt der Bereich nur mit wenigen Spalten; danach entscheidet die Person (sonst klappte er beim vierten Eintrag zu)
    <details className="form-section" open={offen} onToggle={(e) => setOffen(e.currentTarget.open)}>
      <summary className="small">Verwendungszweck aus weiteren Spalten{spalten.length > 0 && ` · ${spalten.length}`}</summary>
      <div className="form-grid" style={{ marginTop: 12 }}>
        {[...spalten, null].map((index, at) => (
          <Field
            // Die Stelle ist die Identität: mit dem Wert im Schlüssel verlöre die Auswahl nach jeder Wahl den Fokus
            key={at}
            label={index === null ? "Spalte anhängen" : `Verwendungszweck, Teil ${at + 2}`}
            hint={index === null ? "Hinter den Verwendungszweck, mit Leerzeichen" : undefined}
          >
            {(control) => (
              <select {...control} value={index ?? ""} onChange={(e) => setzen(at, e.target.value)}>
                <option value="">{index === null ? "– keine –" : "– entfernen –"}</option>
                <SpaltenOptionen records={records} headerRow={headerRow} header={mapping.header} />
              </select>
            )}
          </Field>
        ))}
      </div>
    </details>
  );
}
