import { BANK_CSV_FIELDS, type BankCsvFile, type BankCsvMapping, sampleValue } from "@haben/import/bank-zuordnung";
import { ScrollBox } from "./ScrollTable.tsx";

type CsvRow = BankCsvFile["records"][number];

/** So viele Zeilen der Datei unter der Kopfzeile zeigt die Tabelle */
const ROHZEILEN = 5;

/** Spalten der Kopfzeile als Auswahl, je mit dem ersten Wert darunter */
export function SpaltenOptionen({ records, headerRow, header }: { records: CsvRow[]; headerRow: number; header: string[] }) {
  return header.map((name, index) => {
    const sample = sampleValue(records, headerRow, index);
    return (
      <option key={index} value={index}>
        {name || `Spalte ${index + 1}`}
        {sample && ` – ${sample.slice(0, 30)}`}
      </option>
    );
  });
}

/** Feld, dem die Spalte zugeordnet ist; weitere Zweck-Spalten zählen hinter dem Verwendungszweck weiter (#2442) */
function feldDerSpalte(mapping: BankCsvMapping, index: number): string | null {
  const feld = BANK_CSV_FIELDS.find((f) => mapping.columns[f.key] === index);
  if (feld) return feld.label;
  const teil = (mapping.extraPurposeColumns ?? []).indexOf(index);
  return teil >= 0 ? `Verwendungszweck, Teil ${teil + 2}` : null;
}

/**
 * Kopfzeile und die ersten Zeilen darunter so, wie sie in der Datei stehen (#2442). Unter jedem Spaltennamen steht das
 * Feld, dem die Spalte zugeordnet ist; so sieht man an den Rohwerten, ob Betrag, Vorzeichen und Gegenseite stimmen.
 */
export function BankCsvRohzeilen({ records, headerRow, mapping }: { records: CsvRow[]; headerRow: number; mapping: BankCsvMapping }) {
  const zeilen = records.slice(headerRow + 1, headerRow + 1 + ROHZEILEN);
  const kopf = records[headerRow];
  return (
    <ScrollBox label="Zeilen der Datei">
      <table className="report-table csv-rohzeilen">
        <caption className="small muted">
          Datei ab der Kopfzeile (Zeile {kopf?.line}), {zeilen.length === 1 ? "die Zeile darunter" : `die ersten ${zeilen.length} Zeilen darunter`}
        </caption>
        <thead>
          <tr>
            <th scope="col">Zeile</th>
            {mapping.header.map((name, index) => {
              const feld = feldDerSpalte(mapping, index);
              return (
                <th scope="col" key={index} className={feld ? "csv-zugeordnet" : undefined}>
                  {name || `Spalte ${index + 1}`}
                  <span className="csv-feld small">{feld ?? "nicht übernommen"}</span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {zeilen.map((row) => (
            <tr key={row.line}>
              <th scope="row" className="num">
                {row.line}
              </th>
              {mapping.header.map((_, index) => (
                <td key={index} className={feldDerSpalte(mapping, index) ? "csv-zugeordnet" : undefined}>
                  {row.cells[index] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}
