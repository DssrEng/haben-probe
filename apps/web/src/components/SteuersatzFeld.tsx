import { EIGENER_SATZ_LABEL, istEigenerSatz, istTabellensatz, type BasisPoints } from "@haben/core";
import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { satzBeimVerlassen, satzFeldFehler, type SatzZeile, satzText, satzVorgaben, satzZeilen } from "../lib/steuersatz-feld.ts";
import { Combobox } from "./Combobox.tsx";
import { Field } from "./Field.tsx";
import { Tag } from "./Status.tsx";

/**
 * Steuersatz am Eingangsbeleg (#696), in den Beträgen und in der Aufteilung: eine `Combobox` mit den Vorgaben 19, 7 und
 * 0 % und freiem Text für einen eigenen Satz bis 25 %, etwa 7,8 % eines Land- oder Forstwirts (§ 24 UStG). Der Pfeil
 * steht immer im Feld. Beim Tippen stehen die passenden Vorgaben vorn („1“ → zuerst 19 %), der getippte Satz als letzte
 * Zeile. Pfeiltasten bewegen, Enter und Tab übernehmen die aktive Zeile, Esc stellt den Wert wieder her. Verlassen
 * übernimmt nur Eindeutiges, sonst springt das Feld auf den vorigen Satz zurück. Ein eigener Satz bleibt unter dem Feld
 * als Merkmal sichtbar.
 */
export function SteuersatzFeld({
  label,
  value,
  datum,
  onChange,
  error,
  ohneNull = false,
  eigenerSatz = true,
  weitere = [],
  disabled = false,
  describedBy,
  className,
  style,
}: {
  label: ReactNode;
  value: BasisPoints;
  /** Tag der Leistung (satzDatum): Nach ihm richten sich die Vorgaben, etwa 16 % und 5 % im 2. Halbjahr 2020 */
  datum: string;
  onChange: (rate: BasisPoints) => void;
  /** Fehler aus der Prüfung des Formulars, etwa ein doppelter Satz */
  error?: string | null | undefined;
  /** § 13b: nur 19 % und 7 % */
  ohneNull?: boolean;
  /** Freier Text für einen eigenen Satz; bei § 13b nicht */
  eigenerSatz?: boolean;
  /** Eigene Sätze, die der Beleg schon hat (Aufteilung) */
  weitere?: readonly BasisPoints[];
  disabled?: boolean;
  /** Hinweis außerhalb des Felds, etwa die Bestätigung § 24 */
  describedBy?: string | undefined;
  className?: string;
  style?: CSSProperties;
}) {
  const vorgaben = satzVorgaben({ datum, ohneNull, weitere: [...weitere, ...(istEigenerSatz(value, datum, ohneNull) ? [value] : [])] });
  const [text, setText] = useState(() => satzText(value));
  // Blur folgt auf Tab gleich nach der Wahl; er liest den Text, bevor React neu gezeichnet hat
  const aktuellerText = useRef(text);
  // Zuletzt gewählter Satz: Ein Blur gleich danach (Tab) findet ihn im Feld, auch bevor der neue Wert von außen ankommt
  const zuletztGewaehlt = useRef<BasisPoints | null>(null);
  const getippt = text !== satzText(value);

  // Ein neuer Wert von außen (Auslesung, anderer Beleg) ersetzt, was im Feld steht
  useEffect(() => {
    aktuellerText.current = satzText(value);
    setText(satzText(value));
  }, [value]);

  function zeige(next: string) {
    aktuellerText.current = next;
    setText(next);
  }

  function waehle(rate: BasisPoints) {
    zuletztGewaehlt.current = rate;
    zeige(satzText(rate));
    if (rate !== value) onChange(rate);
  }

  function verlassen() {
    if (zuletztGewaehlt.current !== null && aktuellerText.current === satzText(zuletztGewaehlt.current)) return;
    const ergebnis = satzBeimVerlassen(aktuellerText.current, vorgaben, value, eigenerSatz);
    if ("satz" in ergebnis) waehle(ergebnis.satz);
    else zeige(satzText(value));
  }

  // Esc vor der Liste: Der Wert gilt wieder, die Liste schließt danach selbst
  function onKeyDownCapture(event: KeyboardEvent) {
    if (event.key === "Escape" && getippt) zeige(satzText(value));
  }

  // Über 25 % bleibt der Satz rot stehen, ohne Merkmal (satzBeimVerlassen)
  const ungueltig = satzFeldFehler(value);
  const eigener = istEigenerSatz(value, datum, ohneNull) && !getippt && !ungueltig;
  // Ein Satz der Tabelle, der zum Tag der Leistung nicht galt (16 % nach 2020, 19 % im 2. Halbjahr 2020): Er bleibt stehen,
  // gilt als eigener Satz und sagt, warum
  const ausserZeit = eigener && istTabellensatz(value);
  return (
    <Field
      label={label}
      error={ungueltig ?? error ?? undefined}
      hint={
        eigener ? (
          <>
            <Tag>{EIGENER_SATZ_LABEL}</Tag>
            {ausserZeit && <span className="steuersatz-zeit"> Gilt nicht am Tag der Leistung.</span>}
          </>
        ) : undefined
      }
      describedBy={describedBy}
      className={["steuersatz-feld", className].filter(Boolean).join(" ")}
      style={style}
    >
      {(control) => (
        <div onKeyDownCapture={onKeyDownCapture}>
          <Combobox<SatzZeile>
            {...control}
            value={text}
            disabled={disabled}
            commitOnTab
            inputMode="decimal"
            onInput={(next) => {
              zuletztGewaehlt.current = null;
              zeige(next);
            }}
            search={() => {
              const hits = satzZeilen(aktuellerText.current, vorgaben, aktuellerText.current !== satzText(value), eigenerSatz);
              return { hits, total: hits.length };
            }}
            describe={(zeile) => ({
              key: `${zeile.rate}${zeile.neu ? "-neu" : ""}`,
              label: satzText(zeile.rate),
              meta: zeile.meta,
              selected: !zeile.neu && zeile.rate === value,
            })}
            onPick={(zeile) => waehle(zeile.rate)}
            onBlur={verlassen}
            // Enter bei geschlossener Liste: erst übernehmen oder zurückspringen, nicht mit dem Getippten speichern oder buchen
            onKeyDown={(event) => {
              if (event.key !== "Enter" || aktuellerText.current === satzText(value)) return;
              event.preventDefault();
              event.stopPropagation();
              verlassen();
            }}
          />
        </div>
      )}
    </Field>
  );
}
