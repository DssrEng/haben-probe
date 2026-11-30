import { useRef } from "react";
import { flushSync } from "react-dom";
import { durchschnittssatzLabel, formatDecimal, formatEuro, formatSteuersatz, isKapitalgesellschaft, istEigenerSatz } from "@haben/core";
import { BelegUmsatzsteuer } from "../../../components/BelegUmsatzsteuer.tsx";
import { betragszeileAus } from "../../../lib/betragszeile.ts";
import { Field } from "../../../components/Field.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { SteuersatzFeld } from "../../../components/SteuersatzFeld.tsx";
import { ausstehendeSaetze, durchschnittssatzBestaetigt, satzDatum, satzFeldFehler } from "../../../lib/steuersatz-feld.ts";
import { VorsteuerAnteil, privatanteilHinweis, steuerSpalte, zeilenAnteil } from "../../../components/VorsteuerAnteil.tsx";
import { type AmountState, freierSatz, nextRowKey } from "./-beleg-zeile.ts";
import type { DocumentFormState } from "./-beleg-zustand.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/** Karte „Beträge je Steuersatz“ mit § 13b, Summe, Vorsteueranteil und Privatanteil */
export function Betraege({ f, data }: { f: DocumentFormState; data: Detail }) {
  const {
    fieldsDisabled,
    category,
    privateShare,
    setPrivateShare,
    setVorsteuerAnteil,
    reverseCharge,
    rows,
    setRows,
    splitting,
    setDirty,
    parsed,
    privateShareValue,
    vorsteuerBeleg,
    currencyCode,
    foreign,
    error,
    gross,
    euroRows,
    euroGross,
    looksLikeReverseCharge,
    chooseReverseCharge,
    touch,
    updateRow,
  } = f;
  const neuerSatz = freierSatz(rows, { reverseCharge: Boolean(reverseCharge), foreign, datum: satzDatum(f) });
  const karte = useRef<HTMLFieldSetElement>(null);
  return (
    <fieldset ref={karte} className="card" disabled={fieldsDisabled} style={{ margin: 0 }}>
      <legend style={{ fontWeight: 600, fontSize: 16, padding: 0, marginBottom: 4 }}>Beträge je Steuersatz</legend>
      <BelegUmsatzsteuer value={reverseCharge} onChange={chooseReverseCharge} looksLikeReverseCharge={looksLikeReverseCharge} />
      {rows.map((row, index) => (
        <AmountRow key={row.key} f={f} row={row} index={index} />
      ))}
      {reverseCharge && (
        <p id="self-assessed-tax-hint" className="small">
          Haben berechnet die Steuer automatisch aus Netto und Satz. Änderungen am Netto oder am Satz aktualisieren den schreibgeschützten Steuerbetrag.
        </p>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        {/* Hat jede Vorgabe eine Zeile und kann kein eigener Satz mehr dazu, fehlt der Knopf (DESIGN.md, Gesperrte Knöpfe).
            Die Zeile für einen eigenen Satz beginnt beim Regelsatz; der Fokus springt in ihr Satzfeld, getippt wird der Satz */}
        {neuerSatz !== undefined && (
          <button
            type="button"
            className="btn btn-dashed"
            onClick={() => {
              flushSync(() => setRows((prev) => [...prev, { ...betragszeileAus(nextRowKey(), neuerSatz.satz, 0, 0, true, false), vorsteuerAnteil: "" }]));
              setDirty(true);
              if (!neuerSatz.eigener) return;
              const feld = satzfeldDerLetztenZeile(karte.current);
              feld?.focus();
              feld?.select();
            }}
          >
            {neuerSatz.eigener ? "+ Eigener Satz" : "+ Steuersatz"}
          </button>
        )}
        {/* Ohne den Knopf bleibt die Summe rechts */}
        <div style={{ textAlign: "right", marginLeft: "auto" }}>
          <span className="muted small">{reverseCharge ? "Zu zahlen (netto) " : "Gesamt "}</span>
          <span className="amount" style={{ fontWeight: 600 }}>
            {gross === null ? "–" : foreign ? `${formatDecimal(gross)} ${currencyCode}` : formatEuro(gross)}
          </span>
          {foreign && (
            <div className="small" aria-live="polite">
              {euroRows ? (
                <>
                  in Euro{" "}
                  <span className="amount" style={{ fontWeight: 600 }}>
                    {formatEuro(euroGross!)}
                  </span>
                  {euroRows.length > 0 && (
                    <span className="muted">
                      {" "}
                      ({euroRows.map((e) => `${formatSteuersatz(e.taxRate)}: ${formatDecimal(e.net)} + ${formatDecimal(e.tax)}`).join(" · ")})
                    </span>
                  )}
                </>
              ) : (
                <span className="muted">in Euro erst mit Kurs</span>
              )}
            </div>
          )}
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Gutschriften mit Minus eingeben.
      </p>
      <Durchschnittssatz f={f} fehler={data.issues.find((issue) => issue.feld === "averageTaxRateApplies")?.text} />
      <VorsteuerAnteil
        {...vorsteuerBeleg}
        privateShare={privateShareValue}
        asset={category === "anlage"}
        importVat={category === "einfuhrumsatzsteuer"}
        onChange={touch(setVorsteuerAnteil)}
        onRateChange={(key, value) => updateRow(key, { vorsteuerAnteil: value })}
        ausstehend={ausstehendeSaetze({
          gebucht: f.locked,
          bestaetigt: bestaetigt(f),
          reverseCharge: Boolean(f.reverseCharge),
          datum: satzDatum(f),
          zeilen: rows.map((row) => ({ taxRate: row.taxRate, abziehbar: zeilenAnteil(f.vorsteuerBeleg, row.vorsteuerAnteil) > 0 })),
        })}
        rows={rows.map((row, index) => ({
          key: row.key,
          taxRate: row.taxRate,
          vorsteuerAnteil: row.vorsteuerAnteil,
          net: foreign ? (euroRows?.[index]?.net ?? null) : parsed[index]!.net,
          tax: foreign ? (euroRows?.[index]?.tax ?? null) : parsed[index]!.tax,
        }))}
      />
      {/* Privatanteil nur im Einzelunternehmen; in GmbH und UG wäre er Arbeitslohn oder verdeckte Gewinnausschüttung */}
      {category !== "anlage" && !splitting && !isKapitalgesellschaft(data.rechtsform) && (
        <Field label="Privatanteil in %" hint={privatanteilHinweis(vorsteuerBeleg, rows)} error={error("privatanteil")} style={{ maxWidth: 220 }}>
          {(control) => (
            <input {...control} inputMode="numeric" value={privateShare} placeholder="0" onChange={(e) => touch(setPrivateShare)(e.target.value)} />
          )}
        </Field>
      )}
    </fieldset>
  );
}

/** Satzfeld der letzten Betragszeile, für den Fokus nach „+ Eigener Satz“ */
function satzfeldDerLetztenZeile(karte: HTMLElement | null): HTMLInputElement | undefined {
  const felder = karte?.querySelectorAll<HTMLInputElement>(".amount-row .steuersatz-feld input");
  return felder?.[felder.length - 1];
}

/** Gilt der Haken § 24 dem eigenen Satz, der jetzt im Beleg steht? */
const bestaetigt = (f: DocumentFormState) =>
  durchschnittssatzBestaetigt(
    f.bestaetigterSatz,
    f.rows.map((row) => row.taxRate),
    satzDatum(f),
  );

/**
 * Braucht die Zeile die Bestätigung § 24? Eigener Satz, kein § 13b und etwas abziehbar; an einem gebuchten Beleg nur, wenn er
 * bestätigt gebucht ist (das Kästchen steht dann gesperrt mit Haken), nicht an einem vor dem Update gebuchten (ausstehendeSaetze)
 */
const brauchtBestaetigung = (f: DocumentFormState, row: AmountState) =>
  istEigenerSatz(row.taxRate, satzDatum(f)) && !f.reverseCharge && zeilenAnteil(f.vorsteuerBeleg, row.vorsteuerAnteil) > 0 && (!f.locked || bestaetigt(f));

/**
 * Bestätigung zum eigenen Satz (#696): Nur der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG) ist Vorsteuer.
 * Erscheint, sobald ein eigener Satz gewählt ist und von ihm etwas abziehbar wäre; ohne Abzug (Kleinunternehmer) ist die
 * Steuer ohnehin Aufwand. Ein Satz über 25 % ist ungültig: Das Kästchen ist dann rot und gesperrt.
 */
function Durchschnittssatz({ f, fehler }: { f: DocumentFormState; fehler: string | undefined }) {
  const { rows, setBestaetigterSatz, touch } = f;
  const averageTaxRateApplies = bestaetigt(f);
  const eigener = rows.find((row) => istEigenerSatz(row.taxRate, satzDatum(f)));
  if (!eigener || !brauchtBestaetigung(f, eigener)) return null;
  const ungueltig = satzFeldFehler(eigener.taxRate);
  const meldung = ungueltig ?? (averageTaxRateApplies ? undefined : fehler);
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input
          type="checkbox"
          name="averageTaxRateApplies"
          checked={averageTaxRateApplies && !ungueltig}
          disabled={Boolean(ungueltig)}
          aria-describedby={meldung ? "durchschnittssatz-fehler durchschnittssatz-hinweis" : "durchschnittssatz-hinweis"}
          aria-invalid={meldung ? true : undefined}
          onChange={(e) => touch(setBestaetigterSatz)(e.target.checked ? eigener.taxRate : null)}
        />
        {durchschnittssatzLabel(eigener.taxRate)}
      </label>
      {/* Über 25 % der Grund der Sperre, sonst der Hinweis „Vor dem Buchen“ vom letzten Speichern, solange das Kästchen leer ist */}
      {meldung && (
        <span id="durchschnittssatz-fehler" className="field-error">
          {meldung}
        </span>
      )}
      <span id="durchschnittssatz-hinweis" className="field-hint">
        Ohne Haken bucht Haben den Beleg nicht. Ausländische Umsatzsteuer, etwa 20 % aus Österreich, ist keine Vorsteuer: dort 0 % wählen und die Steuer im
        Aufwand lassen.
      </span>
    </div>
  );
}

/** Eine Betragszeile: Satz, Netto, Steuer, Brutto und Entfernen */
function AmountRow({ f, row, index }: { f: DocumentFormState; row: AmountState; index: number }) {
  const { reverseCharge, rows, setRows, setDirty, vorsteuerBeleg, currencyCode, foreign, error, updateRow } = f;
  return (
    <div className={reverseCharge ? "amount-row" : "amount-row with-gross"}>
      {/* Eigener Satz nur in Euro, ohne § 13b oder Erwerb und höchstens einer je Beleg (#696); sonst bleibt es bei den
          Vorgaben. Das Feld verweist auf die Bestätigung § 24 weiter unten */}
      <SteuersatzFeld
        label="Satz"
        value={row.taxRate}
        datum={satzDatum(f)}
        onChange={(taxRate) => updateRow(row.key, { taxRate })}
        error={error(`satz-${row.key}`)}
        ohneNull={Boolean(reverseCharge)}
        eigenerSatz={!reverseCharge && !foreign && !rows.some((r) => r.key !== row.key && istEigenerSatz(r.taxRate, satzDatum(f)))}
        describedBy={brauchtBestaetigung(f, row) ? "durchschnittssatz-hinweis" : undefined}
      />
      <Field label={foreign ? `Netto ${currencyCode}` : "Netto"} error={error(`netto-${row.key}`)}>
        {(control) => (
          <input
            {...control}
            className="amount"
            inputMode="decimal"
            value={row.net}
            placeholder="0,00"
            onChange={(e) => updateRow(row.key, { net: e.target.value })}
          />
        )}
      </Field>
      <Field
        label={
          <>
            {steuerSpalte(reverseCharge, vorsteuerBeleg, [row])}
            {foreign ? ` ${currencyCode}` : ""}
            {reverseCharge ? " (automatisch)" : ""}
          </>
        }
        describedBy={reverseCharge ? "self-assessed-tax-hint" : undefined}
        error={error(`steuer-${row.key}`)}
      >
        {(control) => (
          <input
            {...control}
            className="amount"
            inputMode="decimal"
            value={row.tax}
            placeholder="0,00"
            readOnly={Boolean(reverseCharge)}
            onChange={(e) => updateRow(row.key, { tax: e.target.value, taxTouched: true })}
          />
        )}
      </Field>
      {/* Brutto laut Beleg (#917): Eingabe rechnet Netto und Vorsteuer vor; bei § 13b gezahlt wird netto, also kein Brutto */}
      {!reverseCharge && (
        <Field label={foreign ? `Brutto ${currencyCode}` : "Brutto"} error={error(`brutto-${row.key}`)}>
          {(control) => (
            <input
              {...control}
              className="amount"
              inputMode="decimal"
              value={row.gross}
              placeholder="0,00"
              onChange={(e) => updateRow(row.key, { gross: e.target.value })}
            />
          )}
        </Field>
      )}
      {rows.length > 1 ? (
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-danger"
          aria-label={`Zeile ${index + 1} entfernen`}
          onClick={() => {
            setRows((prev) => prev.filter((r) => r.key !== row.key));
            setDirty(true);
          }}
        >
          <Icon name="close" size={16} />
        </button>
      ) : (
        // Die einzige Zeile lässt sich nicht entfernen; die leere Zelle hält die Spalte des Knopfs, sonst rückt Netto auf
        // schmalen Fenstern neben den Satz (.amount-row > .btn-icon in styles.css)
        <span className="btn-icon" aria-hidden="true" />
      )}
    </div>
  );
}
