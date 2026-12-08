import { flaecheMoeglich, flaechenRechnung, formatDecimal, formatEuro } from "@haben/core";
import { useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "../../../components/Icon.tsx";
import type { ActionMenuItem } from "../../../components/MoreActionsMenu.tsx";
import { privatErlaubt } from "./-beleg-davon-privat.tsx";
import { flaecheAendern, flaecheLesen, flaecheFehler, LEERE_FLAECHE, type FlaecheText } from "./-beleg-flaeche.ts";
import { nextPositionKey, type PositionState } from "./-beleg-positionen.ts";
import { anteilFehler, anteilVon, entnahme, neuerAnteil, nettoSteuer, positionVon } from "./-beleg-privatanteil.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Unterzeile „davon privat nach Fläche“ (#2721, DESIGN.md: Sonderfälle auf Abruf): zwei Flächen statt eines Prozentsatzes,
 * darunter die Rechnung mit der Rundung, die Entnahme nur zum Lesen. Grau hinterlegt, damit sie sich vom gewöhnlichen
 * „davon privat“ unterscheidet. Wer den Betrag ändern will, entfernt sie mit × und spaltet den Anteil neu ab.
 */

/**
 * Der Menüpunkt „Privatanteil nach Fläche“, nur bei Kategorien für Räume. Steht schon „davon privat“ darunter, wird es
 * zur Zeile nach Fläche; der Fokus geht in die betriebliche Fläche.
 */
export function flaechePunkt(f: DocumentFormState, data: Detail, p: PositionState): ActionMenuItem | null {
  if (!privatErlaubt(data) || !flaecheMoeglich(p.category)) return null;
  const anteil = anteilVon(f.positionen, p.key);
  return {
    key: "flaeche",
    label: "Privatanteil nach Fläche",
    icon: "wallet",
    disabled: Boolean(anteil?.flaeche),
    hinweis: anteil?.flaeche ? "Steht schon als Zeile darunter" : undefined,
    onSelect: () => {
      const key = anteil?.key ?? nextPositionKey();
      const zeile = { ...neuerAnteil(p.key, key, "", p.taxRate), flaeche: LEERE_FLAECHE };
      flushSync(() =>
        f.setPositionen((prev) => {
          if (anteil) return prev.map((x) => (x.key === anteil.key ? zeile : x));
          const i = prev.findIndex((x) => x.key === p.key);
          return [...prev.slice(0, i + 1), zeile, ...prev.slice(i + 1)].map((x) => (x.key === p.key ? { ...x, vorschlag: false } : x));
        }),
      );
      f.setDirty(true);
      document.getElementById(`position-privat-${key}`)?.focus();
    },
  };
}

/** Betrag mit Währung; in Fremdwährung mit dem Code */
const mitWaehrung = (f: DocumentFormState, cents: number) => (f.foreign ? `${formatDecimal(cents)} ${f.currencyCode}` : formatEuro(cents));

/** Die Rechnung mit dem aufgerundeten Satz hervorgehoben, wie im Entwurf zu #2721 */
function Rechnung({ flaeche }: { flaeche: FlaecheText }) {
  const gelesen = flaecheFehler(flaeche) ? null : flaecheLesen(flaeche);
  if (!gelesen) return null;
  const text = flaechenRechnung(gelesen);
  const teil = /aufgerundet auf [\d.,]+ %/.exec(text)?.[0];
  if (!teil) return <span className="flaeche-rechnung small muted">{text}</span>;
  const [vor, nach] = text.split(teil);
  return (
    <span className="flaeche-rechnung small muted">
      {vor}
      <strong>{teil}</strong>
      {nach}
    </span>
  );
}

export function FlaecheZeile({ f, p, nummer, entfernen }: { f: DocumentFormState; p: PositionState; nummer: number; entfernen: () => void }) {
  const { readOnly, error, updatePosition, positionen } = f;
  // Wie beim Prozentsatz meldet die Zeile einen Fehler erst nach dem Verlassen, nicht beim ersten Tastendruck
  const [verlassen, setVerlassen] = useState(false);
  // Mit dem Fokus in einem der Felder sagt der Screenreader beim Korrigieren nichts mitten ins Tippen
  const [imFeld, setImFeld] = useState(false);
  const basis = f.reverseCharge ? "netto" : f.basis;
  const position = positionVon(positionen, p);
  if (!position || !p.flaeche) return null;
  const flaeche = p.flaeche;
  const id = `position-privat-${p.key}`;
  const gesamtId = `position-privat-gesamt-${p.key}`;
  const ausgefuellt = flaeche.business.trim() !== "" && flaeche.total.trim() !== "";
  const fehler = error(id) ?? (verlassen && ausgefuellt && position.net !== null ? anteilFehler(position, p, basis) : null);
  const privat = fehler ? null : entnahme(position, p, basis);
  const gesamt = nettoSteuer(position, basis);
  const brutto = basis === "brutto";
  const entnahmeBetrag = privat && (brutto ? privat.net + privat.tax : privat.net);
  const restBetrag = privat && gesamt && (brutto ? gesamt.net + gesamt.tax - privat.net - privat.tax : gesamt.net - privat.net);
  const aendern = (teil: Partial<FlaecheText>) => updatePosition(p.key, flaecheAendern({ ...flaeche, ...teil }));
  const feld = (feldId: string, wert: string, label: string, teil: keyof FlaecheText) => (
    <input
      id={feldId}
      className="zeilen-feld num"
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      value={wert}
      readOnly={readOnly}
      aria-invalid={fehler ? true : undefined}
      aria-describedby={fehler ? `${id}-fehler` : undefined}
      onChange={(e) => {
        // Steht kein Fehler da, meldet eine neue Eingabe erst das nächste Verlassen; einen Fehler räumt die Korrektur gleich ab
        if (!fehler) setVerlassen(false);
        aendern({ [teil]: e.target.value });
      }}
      onFocus={() => setImFeld(true)}
      onBlur={() => {
        setImFeld(false);
        setVerlassen(true);
      }}
    />
  );
  return (
    <>
      <div className="position-row position-anteil position-flaeche" data-position={p.key}>
        <div className="position-griff" />
        <div className="position-kategorie anteil-name">
          <span>davon privat nach Fläche</span>
          {restBetrag !== null && <span className="small muted">betrieblich {mitWaehrung(f, restBetrag)}</span>}
        </div>
        <div className="position-text flaeche-mitte">
          <span className="flaeche-felder">
            {feld(id, flaeche.business, `Betriebliche Fläche Position ${nummer} in qm`, "business")}
            <span aria-hidden="true">von</span>
            {feld(gesamtId, flaeche.total, `Ganze Fläche Position ${nummer} in qm`, "total")}
            <span aria-hidden="true">qm betrieblich</span>
          </span>
          <Rechnung flaeche={flaeche} />
        </div>
        <div className="position-betrag flaeche-entnahme">
          <span className="num" aria-label={`Entnahme Position ${nummer} ${brutto ? "brutto" : "netto"}`}>
            {entnahmeBetrag !== null ? mitWaehrung(f, entnahmeBetrag) : "–"}
          </span>
          <span className="small muted" aria-hidden="true">
            Entnahme
          </span>
        </div>
        <div className="position-satz small muted">wie oben</div>
        <div className="position-aktionen">
          {!readOnly && (
            <button type="button" className="btn btn-ghost btn-icon" aria-label={`Privatanteil nach Fläche Position ${nummer} entfernen`} onClick={entfernen}>
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      </div>
      {fehler && (
        <div className="position-meldungen">
          <span key={imFeld ? "im-feld" : "verlassen"} id={`${id}-fehler`} className="field-error" role={imFeld ? undefined : "alert"}>
            {fehler}
          </span>
        </div>
      )}
    </>
  );
}
