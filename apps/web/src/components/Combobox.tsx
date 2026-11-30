import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { defaultRow, listKey, type SearchResult } from "../lib/combobox.ts";
import { Icon } from "./Icon.tsx";
import { FeldEnde, feldEndeStil } from "./FeldEnde.tsx";
import { mausBewegt, type OptionsEintrag, Optionsliste, optionId } from "./Optionsliste.tsx";

export interface ComboboxOption {
  key: string;
  label: string;
  /** Zweite Zeile, etwa Nummer und Ort */
  meta?: string;
  selected?: boolean;
}

/** Letzte Zeile der Liste: etwas Neues anlegen */
export interface ComboboxCreate {
  label: string;
  run: () => void;
}

/** Schlüssel der Zeile zum Anlegen in der Optionsliste */
const CREATE_KEY = "\u0000anlegen";

/**
 * Eingabefeld mit Trefferliste nach dem WAI-ARIA-Muster „Editable Combobox With List Autocomplete“
 * (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/): Der Fokus bleibt im Feld, aria-activedescendant zeigt den
 * Eintrag. Pfeile bewegen, Enter übernimmt, Escape schließt.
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
  create,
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
  create?: ComboboxCreate | null;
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
  /** Der Klick kam aus dem Feld selbst; ein Klick auf das Label wird als Klick aufs Feld weitergereicht und soll nur fokussieren */
  const pressedInField = useRef(false);
  const [tastatur, setTastatur] = useState(false);

  const { hits, total } = open ? search() : { hits: [] as T[], total: 0 };
  const options = hits.map(describe);
  const createRow = open && create ? create : null;
  const createIndex = createRow ? options.length : -1;
  const rows = options.length + (createRow ? 1 : 0);
  const selectedRow = options.findIndex((option) => option.selected);
  const firstRow = defaultRow({ freeText, typed, text: value, selectedRow, rows });
  const zeile = useAktiveZeile(firstRow, rows);
  const active = zeile.aktiv;
  // Bei freier Eingabe ohne Zeilen (noch kein Artikel im Katalog) gibt es nichts zu zeigen
  const popup = open && (rows > 0 || !freeText);
  const expanded = open && rows > 0;
  const rowId = (row: number) => optionId(listId, row);

  function close() {
    setOpen(false);
    zeile.zuruecksetzen();
    setTyped(false);
  }

  function commit(row: number) {
    close();
    if (row === createIndex) createRow?.run();
    else onPick(hits[row]!);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    setTastatur(true);
    const step = listKey(event.key, event.altKey, { open, active: event.key === "Tab" ? zeile.perTab : active, rows, createIndex, commitOnTab });
    if (step?.prevent) event.preventDefault();
    if (step?.stop) event.stopPropagation();
    if (step?.action === "open") setOpen(true);
    else if (step?.action === "close") close();
    else if (step?.action === "commit") commit(step.row);
    else if (step?.action === "move") {
      zeile.perTaste(step.row);
      document.getElementById(rowId(step.row))?.scrollIntoView({ block: "nearest" });
    }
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
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && active >= 0 ? rowId(active) : undefined}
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
        onMouseDown={() => {
          pressedInField.current = true;
          setTastatur(false);
        }}
        onClick={(event) => {
          const pressed = pressedInField.current;
          pressedInField.current = false;
          if (open || !pressed) return;
          setOpen(true);
          // Im Klick, nicht beim Fokus: Sonst setzt der Browser die Einfügemarke gleich wieder und die Markierung ist weg.
          // Freier Text bleibt unmarkiert, ein Klick dort heißt meist: an dieser Stelle weiterschreiben
          if (!freeText) event.currentTarget.select();
        }}
        onBlur={() => {
          close();
          onBlur?.();
        }}
      />
      <FeldEnde symbole={symbole} />
      {popup && <ComboboxPopup {...{ listId, options, createRow, active, total, tastatur, commit }} onUeberfahren={zeile.perMaus} />}
    </div>
  );
}

/**
 * Der aktive Treffer: per Pfeil gewählt, sonst die Vorgabe; überfährt die Maus eine Zeile, gilt sie für Anzeige und Enter.
 * Tab verlässt das Feld und übernimmt nur, was Tastatur oder Vorgabe zeigten, nie eine Zeile, über der nur die Maus stand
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

/** Die aufgeklappte Liste: Treffer, die Zeile zum Anlegen, Hinweise und die Ansage der Trefferzahl */
function ComboboxPopup({
  listId,
  options,
  createRow,
  active,
  total,
  tastatur,
  commit,
  onUeberfahren,
}: {
  listId: string;
  /** Die gezeigten Treffer, höchstens total */
  options: ComboboxOption[];
  createRow: ComboboxCreate | null;
  active: number;
  total: number;
  /** Die Tastatur hat den aktiven Treffer angesteuert (Pfeile, Tippen): Fokusring; nach Klick oder Maus nur die Tönung */
  tastatur: boolean;
  commit: (row: number) => void;
  /** Die Maus überfährt einen Treffer: Er wird der aktive wie in der Auswahl, damit nur eine Zeile markiert ist und Enter sie übernimmt */
  onUeberfahren: (row: number) => void;
}) {
  const eintraege: OptionsEintrag[] = options.map((option) => ({ key: option.key, label: option.label, meta: option.meta, gewaehlt: option.selected }));
  // Die Zeile zum Anlegen ist hier eine Option am Ende der Treffer, ihr Schlüssel kann keinem Treffer gleichen
  if (createRow) eintraege.push({ key: CREATE_KEY, label: createRow.label, className: "combobox-create" });
  return (
    <Optionsliste
      id={listId}
      label="Treffer"
      gruppen={[{ key: "treffer", eintraege }]}
      aktiv={active}
      tastatur={tastatur}
      onWaehle={commit}
      onUeberfahren={onUeberfahren}
      inhalt={(eintrag) =>
        eintrag.key === CREATE_KEY ? (
          <>
            <Icon name="plus" size={16} />
            <span>{eintrag.label}</span>
          </>
        ) : undefined
      }
      leer={<p className="combobox-note">Keine Treffer</p>}
      hinweise={
        <>
          {total > options.length && (
            <p className="combobox-note">
              {options.length} von {total} Treffern. Weiter tippen grenzt die Liste ein.
            </p>
          )}
          <span role="status" className="visually-hidden">
            {total === 1 ? "1 Treffer" : `${total} Treffer`}
          </span>
        </>
      }
    />
  );
}
