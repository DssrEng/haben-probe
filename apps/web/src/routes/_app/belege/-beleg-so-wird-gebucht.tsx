import { formatEuro, type Cents } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { previewDocumentBooking } from "../../../server/functions/documents.ts";
import { documentInput } from "./-beleg-pruefung.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * „So wird gebucht“ (#1975): unter den Positionen, zugeklappt. Aufgeklappt rechnet der Server aus dem Stand des Formulars
 * die Zeilen, mit denen Haben den Beleg buchen würde (buchungsvorschau.ts), und rechnet nach jeder Änderung neu; gespeichert
 * wird dabei nichts. Lässt sich so nicht buchen, steht der Grund da.
 */

type Ergebnis = Awaited<ReturnType<typeof previewDocumentBooking>>;

/** Wartezeit nach einer Eingabe, bevor neu gerechnet wird */
const NACH_EINGABE_MS = 300;

export function SoWirdGebucht({ f, data }: { f: DocumentFormState; data: Detail }) {
  const [offen, setOffen] = useState(false);
  const [ergebnis, setErgebnis] = useState<Ergebnis | null>(null);
  const [ausgefallen, setAusgefallen] = useState(false);
  const vorschau = useServerFn(previewDocumentBooking);
  // Als Text, damit nur eine echte Änderung neu rechnen lässt
  const eingabe = JSON.stringify(documentInput(f, f, f));
  const lauf = useRef(0);
  const id = data.document.id;

  useEffect(() => {
    if (!offen) return;
    const nummer = ++lauf.current;
    const warten = setTimeout(() => {
      vorschau({ data: { id, document: JSON.parse(eingabe) } })
        .then((neu) => {
          // Eine spätere Eingabe hat schon neu gefragt: deren Antwort gilt
          if (nummer !== lauf.current) return;
          setErgebnis(neu);
          setAusgefallen(false);
        })
        .catch(() => {
          if (nummer === lauf.current) setAusgefallen(true);
        });
    }, NACH_EINGABE_MS);
    return () => clearTimeout(warten);
  }, [offen, eingabe, id, vorschau]);

  const zeilen = ergebnis && "zeilen" in ergebnis ? ergebnis.zeilen : null;
  return (
    <details className="card so-wird-gebucht" onToggle={(e) => setOffen(e.currentTarget.open)}>
      <summary>
        <h2>So wird gebucht</h2>
        {zeilen && ergebnis && "kontenrahmen" in ergebnis && (
          <span className="so-wird-gebucht-kurz">
            {ergebnis.kontenrahmen}, {zeilen.length} {zeilen.length === 1 ? "Zeile" : "Zeilen"}
          </span>
        )}
      </summary>
      {/* Neue Zeilen oder ein neuer Grund werden angesagt, ohne den Fokus zu nehmen */}
      <div className="so-wird-gebucht-inhalt" aria-live="polite">
        {ausgefallen ? (
          <p className="muted">Die Vorschau lässt sich gerade nicht rechnen. Speichern und Buchen gehen trotzdem.</p>
        ) : ergebnis === null ? (
          <p className="muted">Wird gerechnet …</p>
        ) : "problem" in ergebnis ? (
          <p>{ergebnis.problem}</p>
        ) : (
          <Buchungszeilen zeilen={ergebnis.zeilen} />
        )}
      </div>
    </details>
  );
}

function Buchungszeilen({ zeilen }: { zeilen: { account: string; name: string; debit: Cents; credit: Cents }[] }) {
  const summe = (seite: "debit" | "credit"): Cents => zeilen.reduce((s, z) => s + z[seite], 0);
  const betrag = (cents: Cents) => (cents === 0 ? "" : formatEuro(cents));
  return (
    // Ohne Rahmen zum Scrollen: Die Bezeichnung bricht um, so passt die Tabelle auch auf das Handy
    <table className="buchungszeilen">
      <thead>
        <tr>
          <th scope="col">Konto</th>
          <th scope="col">Bezeichnung</th>
          <th scope="col" className="num">
            Soll
          </th>
          <th scope="col" className="num">
            Haben
          </th>
        </tr>
      </thead>
      <tbody>
        {zeilen.map((z, i) => (
          <tr key={`${z.account}-${i}`}>
            <td>{z.account}</td>
            <td>{z.name}</td>
            <td className="num">{betrag(z.debit)}</td>
            <td className="num">{betrag(z.credit)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={2}>
            Summe
          </th>
          <td className="num">{formatEuro(summe("debit"))}</td>
          <td className="num">{formatEuro(summe("credit"))}</td>
        </tr>
      </tfoot>
    </table>
  );
}
