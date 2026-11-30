import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { defaultRow, listKey, type SearchResult } from "../lib/combobox.ts";
import { FeldEnde, feldEndeStil } from "./FeldEnde.tsx";
import {
  aktionenId,
  mausBewegt,
  type OptionsAktion,
  type OptionsEintrag,
  type OptionsGruppe,
  type OptionsInhalt,
  Optionsliste,
  optionId,
} from "./Optionsliste.tsx";

export interface ComboboxOption {
  key: string;
  label: string;
  /** Zweite Zeile, etwa Nummer und Ort */
  meta?: string;
  selected?: boolean;
}

/**
 * Eingabefeld mit Trefferliste nach dem WAI-ARIA-Muster „Editable Combobox With List Autocomplete“
 * (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/): Der Fokus bleibt im Feld, aria-activedescendant zeigt den
 * Eintrag. Pfeile bewegen, Enter übernimmt, Escape schließt.
 *
 * Aktionen wie „Neuen Kunden anlegen“ stehen in der Fußzeile, nicht unter den Treffern: Pfeil runter vom letzten Treffer
 * (oder Pfeil hoch vom ersten) erreicht sie, Enter oder Klick lösen sie aus, Tab nie. Pos1, Ende und Bild auf/ab bleiben
 * beim Feld und bewegen die Einfügemarke.
 *
 * Ein Klick zeigt die Liste. Zwei Arten: Ohne freeText ist es eine Auswahl, der erste Treffer einer Suche ist aktiv. Mit freeText
 * bleibt der getippte Text gültig; ein Eintrag zählt nur, wenn er gewählt wird. Tab übernimmt nur mit commitOnTab: wo die
 * Auswahl ein Feld füllt, nicht wo sie etwas auslöst wie eine neue Position.
 *
 * Gesucht wird nur bei offener Liste (search), denn der Editor rendert bei jedem Tastendruck alle Positionen neu.
 */
export function Combobox<T>({
  id,
  label,
  value,
  onInput,
  search,
  describe,
  onPick,
  aktionen = [],
  inhalt,
  keineTreffer = "Keine Treffer",
  stueck,
  freeText = false,
  commitOnTab = false,
  placeholder,
  disabled = false,
  required = false,
  "aria-describedby": describedBy,
  "aria-invalid": invalid = false,
  className = "",
  onBlur,
  onKeyDown: afterKey,
  symbole = [],
}: {
  id?: string;
  /** Zugänglicher Name, wenn kein <label htmlFor> zum Feld gehört */
  label?: string;
  value: string;
  onInput: (text: string) => void;
  search: () => SearchResult<T>;
  describe: (item: T) => ComboboxOption;
  onPick: (item: T) => void;
  /** Aktionen in der Fußzeile, etwa etwas Neues anlegen */
  aktionen?: readonly OptionsAktion[];
  /** Name eines Treffers selbst zeichnen (Optionsliste), etwa mit hervorgehobenem Suchtext */
  inhalt?: (eintrag: OptionsEintrag, zustand: OptionsInhalt) => ReactNode | undefined;
  /** Steht statt der Treffer, wenn keiner passt; null: kein Satz, etwa wenn nichts gesucht ist und die Fußzeile genügt */
  keineTreffer?: string | null;
  /** Zeilen je Stück, wenn die Liste lang sein kann (Optionsliste) */
  stueck?: number;
  freeText?: boolean;
  commitOnTab?: boolean;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: boolean | undefined;
  className?: string;
  onBlur?: () => void;
  /** Taste, die die Liste nicht selbst verbraucht hat, etwa Enter bei geschlossener Liste, bevor es das Formular abschickt */
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** Symbolknöpfe im Feld vor dem Pfeil (`FeldSymbol`) */
  symbole?: ReactNode[];
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  /** Seit dem Öffnen der Liste getippt */
  const [typed, setTyped] = useState(false);
  const [tastatur, setTastatur] = useState(false);
  const klick = useKlickImFeld(open, freeText, setOpen, setTastatur);

  const stand = listenStand({ open, search, describe, aktionen, freeText, typed, value });
  const { result, hits, total, options, sichtbareAktionen, rows, selectedRow, popup, expanded } = stand;
  const zeile = useAktiveZeile(stand.vorgabe, rows);
  const active = zeile.aktiv;
  // Auch die Startzeile beim Öffnen, etwa der gewählte Kontakt weit unten in A bis Z
  useAktiveZeileSichtbar(listId, open && zeile.perTab >= 0 ? zeile.perTab : null);

  function close() {
    setOpen(false);
    zeile.zuruecksetzen();
    setTyped(false);
  }

  function commit(row: number) {
    close();
    if (row >= options.length) sichtbareAktionen[row - options.length]?.run();
    else onPick(hits[row]!);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    setTastatur(true);
    const step = listKey(event.key, event.altKey, { open, active: event.key === "Tab" ? zeile.perTab : active, rows, aktionAb: options.length, commitOnTab });
    if (step?.prevent) event.preventDefault();
    if (step?.stop) event.stopPropagation();
    if (step?.action === "open") setOpen(true);
    else if (step?.action === "close") close();
    else if (step?.action === "commit") commit(step.row);
    else if (step?.action === "move") zeile.perTaste(step.row);
    if (!event.defaultPrevented) afterKey?.(event);
  }

  return (
    <div
      className={`combobox${className ? ` ${className}` : ""}`}
      style={feldEndeStil(symbole)}
      onMouseMove={tastatur ? (event) => mausBewegt(event) && setTastatur(false) : undefined}
    >
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? [options.length > 0 && listId, sichtbareAktionen.length > 0 && aktionenId(listId)].filter(Boolean).join(" ") : undefined}
        aria-activedescendant={expanded && active >= 0 ? optionId(listId, active) : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        onChange={(event) => {
          const text = event.target.value;
          onInput(text);
          zeile.zuruecksetzen();
          setTyped(true);
          setTastatur(true);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        {...klick}
        onBlur={() => {
          close();
          onBlur?.();
        }}
      />
      <FeldEnde symbole={symbole} />
      {popup && (
        <ComboboxPopup
          listId={listId}
          options={options}
          selectedRow={selectedRow}
          gruppen={result.gruppen}
          aktionen={sichtbareAktionen}
          active={active}
          total={total}
          tastatur={tastatur}
          commit={commit}
          inhalt={inhalt}
          // Bei freier Eingabe gilt der getippte Text auch ohne Treffer; die Aktion reicht dann als Angebot
          keineTreffer={freeText && sichtbareAktionen.length > 0 ? null : keineTreffer}
          stueck={stueck}
          gesucht={typed}
          onUeberfahren={zeile.perMaus}
        />
      )}
    </div>
  );
}

/**
 * Der aktive Treffer: per Pfeil gewählt, sonst die Vorgabe; überfährt die Maus eine Zeile, gilt sie für Anzeige und Enter.
 * Tab verlässt das Feld und übernimmt nur, was Tastatur oder Vorgabe zeigten, nie eine Zeile, über der nur die Maus stand.
 * Ins Bild gerollt wird nur, was die Tastatur zeigt; die Maus steht schon auf ihrer Zeile.
 */
function useAktiveZeile(vorgabe: number, rows: number) {
  const [taste, setTaste] = useState<number | null>(null);
  const [maus, setMaus] = useState<number | null>(null);
  return {
    aktiv: Math.min(maus ?? taste ?? vorgabe, rows - 1),
    perTab: Math.min(taste ?? vorgabe, rows - 1),
    perTaste: (row: number) => {
      setTaste(row);
      setMaus(null);
    },
    perMaus: setMaus,
    zuruecksetzen: () => {
      setTaste(null);
      setMaus(null);
    },
  };
}

/** Was die offene Liste zeigt und welche Zeile ohne Pfeil und Maus aktiv ist; geschlossen ohne Suche */
function listenStand<T>({
  open,
  search,
  describe,
  aktionen,
  freeText,
  typed,
  value,
}: {
  open: boolean;
  search: () => SearchResult<T>;
  describe: (item: T) => ComboboxOption;
  aktionen: readonly OptionsAktion[];
  freeText: boolean;
  typed: boolean;
  value: string;
}) {
  const result: SearchResult<T> = open ? search() : { hits: [], total: 0 };
  const options = result.hits.map(describe);
  const sichtbareAktionen = open ? aktionen : [];
  const rows = options.length + sichtbareAktionen.length;
  const selectedRow = options.findIndex((option) => option.selected);
  const firstRow = defaultRow({ freeText, typed, text: value, selectedRow, rows: options.length });
  return {
    result,
    hits: result.hits,
    total: result.total,
    options,
    sichtbareAktionen,
    rows,
    selectedRow,
    /** Aktiv ohne Pfeil und Maus */
    vorgabe: firstRow,
    // Bei freier Eingabe ohne Zeilen (noch kein Artikel im Katalog) gibt es nichts zu zeigen
    popup: open && (rows > 0 || !freeText),
    expanded: open && rows > 0,
  };
}

/**
 * Ein Klick ins Feld öffnet die Liste. Ein Klick auf das Label wird als Klick aufs Feld weitergereicht und soll nur
 * fokussieren, deshalb zählt nur ein Klick, dessen Druck im Feld begann.
 */
function useKlickImFeld(open: boolean, freeText: boolean, setOpen: (offen: boolean) => void, setTastatur: (tastatur: boolean) => void) {
  const pressedInField = useRef(false);
  return {
    onMouseDown: () => {
      pressedInField.current = true;
      // Nach einem Klick zeigt die aktive Zeile nur die Tönung, keinen Fokusring
      setTastatur(false);
    },
    onClick: (event: MouseEvent<HTMLInputElement>) => {
      const pressed = pressedInField.current;
      pressedInField.current = false;
      if (open || !pressed) return;
      setOpen(true);
      // Im Klick, nicht beim Fokus: Sonst setzt der Browser die Einfügemarke gleich wieder und die Markierung ist weg.
      // Freier Text bleibt unmarkiert, ein Klick dort heißt meist: an dieser Stelle weiterschreiben
      if (!freeText) event.currentTarget.select();
    },
  };
}

/** Die mit den Pfeilen gewählte Zeile in den sichtbaren Teil der Liste rollen; nach dem Zeichnen, denn eine Zeile weiter unten zeichnet die Liste erst, wenn sie aktiv ist */
function useAktiveZeileSichtbar(listId: string, zeile: number | null) {
  useEffect(() => {
    if (zeile !== null) document.getElementById(optionId(listId, zeile))?.scrollIntoView({ block: "nearest" });
  }, [listId, zeile]);
}

/** Die aufgeklappte Liste: Treffer, wo gewünscht unter Überschriften, Hinweise, die Ansage der Trefferzahl und die Aktionen */
function ComboboxPopup({
  listId,
  options,
  selectedRow,
  gruppen,
  aktionen,
  active,
  total,
  tastatur,
  commit,
  inhalt,
  keineTreffer,
  stueck,
  gesucht,
  onUeberfahren,
}: {
  listId: string;
  /** Die gezeigten Treffer, höchstens total, außer ein Treffer steht in zwei Gruppen */
  options: ComboboxOption[];
  /** Der gewählte Eintrag; steht er zweimal da (zuletzt verwendet und A bis Z), gilt der erste */
  selectedRow: number;
  gruppen: SearchResult<unknown>["gruppen"];
  aktionen: readonly OptionsAktion[];
  active: number;
  total: number;
  /** Die Tastatur hat den aktiven Treffer angesteuert (Pfeile, Tippen): Fokusring; nach Klick oder Maus nur die Tönung */
  tastatur: boolean;
  commit: (row: number) => void;
  inhalt: ((eintrag: OptionsEintrag, zustand: OptionsInhalt) => ReactNode | undefined) | undefined;
  /** null: ohne Treffer kein Satz */
  keineTreffer: string | null;
  stueck: number | undefined;
  /** Seit dem Öffnen getippt; erst dann sagt der Screenreader die Zahl der Treffer an */
  gesucht: boolean;
  /** Die Maus überfährt einen Treffer: Er wird der aktive wie in der Auswahl, damit nur eine Zeile markiert ist und Enter sie übernimmt */
  onUeberfahren: (row: number) => void;
}) {
  const eintraege: OptionsEintrag[] = options.map((option, row) => ({
    key: option.key,
    label: option.label,
    meta: option.meta,
    gewaehlt: row === selectedRow,
  }));
  return (
    <Optionsliste
      id={listId}
      label="Treffer"
      gruppen={inGruppen(eintraege, gruppen)}
      aktiv={active}
      tastatur={tastatur}
      onWaehle={commit}
      onUeberfahren={onUeberfahren}
      inhalt={inhalt}
      leer={keineTreffer && <p className="combobox-note">{keineTreffer}</p>}
      aktionen={aktionen}
      stueck={stueck}
      hinweise={
        <>
          {total > options.length && (
            <p className="combobox-note">
              {anzahl(options.length)} von {anzahl(total)} Treffern. Weiter tippen grenzt die Liste ein.
            </p>
          )}
          <span role="status" className="visually-hidden">
            {gesucht && `${anzahl(total)} Treffer`}
          </span>
        </>
      }
    />
  );
}

/** Zahl mit Tausenderpunkt: „1.200 Treffer“ */
const anzahl = (zahl: number) => zahl.toLocaleString("de-DE");

/** Die Treffer unter den Überschriften aus der Suche; ohne Überschriften eine Gruppe ohne Titel */
function inGruppen(eintraege: OptionsEintrag[], gruppen: SearchResult<unknown>["gruppen"]): OptionsGruppe[] {
  if (!gruppen || gruppen.length === 0) return [{ key: "treffer", eintraege }];
  let ab = 0;
  return gruppen.map((gruppe, index) => {
    const teil = eintraege.slice(ab, ab + gruppe.anzahl);
    ab += gruppe.anzahl;
    return { key: `g${index}`, titel: gruppe.titel, eintraege: teil };
  });
}
