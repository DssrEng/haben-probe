import { type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { blattFeldTaste, defaultRow, listKey, type SearchResult } from "../lib/combobox.ts";
import { Icon } from "./Icon.tsx";
import { FeldEnde, feldEndeStil } from "./FeldEnde.tsx";
import { feldnameVon, OptionsBlatt, useBlatt } from "./OptionsBlatt.tsx";
import { type OptionsEintrag, Optionsliste, optionId } from "./Optionsliste.tsx";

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
 *
 * Am Handy (`useBlatt`) ist das Feld nur der Auslöser: Ein Tipp öffnet ein Blatt mit dem Suchfeld oben und den Treffern
 * darunter (`OptionsBlatt`); das Suchfeld ist dann die Combobox, das Feld bleibt ohne Tastatur (`inputMode="none"`).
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
  const blattId = useId();
  const blatt = useBlatt();
  const feld = useRef<HTMLInputElement>(null);
  const suche = useRef<HTMLInputElement>(null);
  /** Der Klick kam aus dem Feld selbst; ein Klick auf das Label wird als Klick aufs Feld weitergereicht und soll nur fokussieren */
  const pressedInField = useRef(false);
  const { open, typed, options, total, createRow, active, popup, expanded, close, abbrechen, commit, oeffnen, tippen, onKeyDown, onBlattFeldTaste } =
    useComboboxListe({
      listId,
      blatt,
      value,
      onInput,
      search,
      describe,
      onPick,
      create,
      freeText,
      commitOnTab,
      afterKey,
    });

  const feldname = open ? feldnameVon(id, label) : "";
  const aktivId = expanded && active >= 0 ? optionId(listId, active) : undefined;
  const liste = popup && (
    <ComboboxPopup listId={listId} options={options} createRow={createRow} active={active} total={total} commit={commit} haken={blatt} freeText={freeText} />
  );

  return (
    <div className={`combobox${className ? ` ${className}` : ""}`} style={feldEndeStil(symbole)}>
      <input
        id={id}
        role="combobox"
        aria-label={label}
        ref={feld}
        aria-autocomplete={blatt ? undefined : "list"}
        aria-haspopup={blatt ? "dialog" : undefined}
        aria-expanded={blatt ? open : expanded}
        aria-controls={blatt ? (open ? blattId : undefined) : expanded ? listId : undefined}
        aria-activedescendant={blatt ? undefined : aktivId}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        autoComplete="off"
        // Am Handy tippt man im Blatt; das Feld öffnet keine Tastatur. inputMode statt readOnly, sonst sagte der Screenreader
        // „schreibgeschützt“; Zeichen leitet onBlattFeldTaste ins Blatt
        inputMode={blatt ? "none" : undefined}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        onChange={tippen}
        onKeyDown={blatt ? onBlattFeldTaste : onKeyDown}
        onMouseDown={() => {
          pressedInField.current = true;
        }}
        onClick={(event) => {
          const pressed = pressedInField.current;
          pressedInField.current = false;
          if (open || !pressed) return;
          oeffnen();
          // Im Klick, nicht beim Fokus: Sonst setzt der Browser die Einfügemarke gleich wieder und die Markierung ist weg.
          // Freier Text bleibt unmarkiert, ein Klick dort heißt meist: an dieser Stelle weiterschreiben
          if (!freeText && !blatt) event.currentTarget.select();
        }}
        onBlur={() => {
          // Der Fokus geht ins Blatt; wirklich verlassen wird das Feld erst danach
          if (blatt && open) return;
          close();
          onBlur?.();
        }}
      />
      <FeldEnde symbole={symbole} />
      {blatt && liste ? (
        <OptionsBlatt
          id={blattId}
          titel={feldname}
          mitSuche
          startFokus={suche}
          zurueck={feld}
          onSchliessen={abbrechen}
          kopf={
            <BlattSuche
              ref={suche}
              feldname={feldname}
              listId={expanded ? listId : undefined}
              aktivId={aktivId}
              value={value}
              placeholder={placeholder}
              markieren={!freeText && !typed}
              onChange={tippen}
              onKeyDown={onKeyDown}
            />
          }
        >
          {liste}
        </OptionsBlatt>
      ) : (
        liste
      )}
    </div>
  );
}

/**
 * Zustand der Trefferliste: offen, getippt, aktive Zeile, Übernahme und Tasten (`listKey`). Im Blatt am Handy (`blatt`)
 * öffnet es sofort, damit das Suchfeld den Fokus noch im Tipp bekommt, und Tab schließt es.
 */
function useComboboxListe<T>({
  listId,
  blatt,
  value,
  onInput,
  search,
  describe,
  onPick,
  create,
  freeText,
  commitOnTab,
  afterKey,
}: {
  listId: string;
  blatt: boolean;
  value: string;
  onInput: (text: string) => void;
  search: () => SearchResult<T>;
  describe: (item: T) => ComboboxOption;
  onPick: (item: T) => void;
  create: ComboboxCreate | null | undefined;
  freeText: boolean;
  commitOnTab: boolean;
  afterKey: ((event: KeyboardEvent<HTMLInputElement>) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  /** Mit den Pfeilen gewählte Zeile; null = die Vorgabe. Die Maus zeigt ihre Zeile nur per :hover, sonst rendert jede Zeile das Feld neu */
  const [moved, setMoved] = useState<number | null>(null);
  /** Seit dem Öffnen der Liste getippt */
  const [typed, setTyped] = useState(false);

  const { hits, total } = open ? search() : { hits: [] as T[], total: 0 };
  const options = hits.map(describe);
  const createRow = open && create ? create : null;
  const createIndex = createRow ? options.length : -1;
  const rows = options.length + (createRow ? 1 : 0);
  const selectedRow = options.findIndex((option) => option.selected);
  const firstRow = defaultRow({ freeText, typed, text: value, selectedRow, rows });
  const active = Math.min(moved ?? firstRow, rows - 1);
  // Bei freier Eingabe ohne Zeilen (noch kein Artikel im Katalog) gibt es nichts zu zeigen, außer im Blatt das Suchfeld
  const popup = open && (blatt || rows > 0 || !freeText);
  const expanded = open && rows > 0;
  const rowId = (row: number) => optionId(listId, row);

  /** Text des Felds beim Öffnen des Blatts; Schließen ohne Wahl stellt ihn wieder her */
  const textVorher = useRef<string | null>(null);

  function close() {
    textVorher.current = null;
    setOpen(false);
    setMoved(null);
    setTyped(false);
  }

  /**
   * Schließen ohne Wahl. Im Blatt steht das Feld ohne Tastatur da und zeigte sonst die halbe Suche statt des Werts; freier
   * Text bleibt stehen, er ist der Wert
   */
  function abbrechen() {
    if (blatt && !freeText && textVorher.current !== null && textVorher.current !== value) onInput(textVorher.current);
    close();
  }

  function commit(row: number) {
    close();
    if (row === createIndex) createRow?.run();
    else onPick(hits[row]!);
  }

  /** Im Blatt rendert das Öffnen sofort, damit das Suchfeld den Fokus noch im Tipp bekommt: Nur dann öffnet iOS die Tastatur */
  function oeffnen() {
    if (!blatt) return setOpen(true);
    textVorher.current ??= value;
    flushSync(() => setOpen(true));
  }

  function tippen(event: ChangeEvent<HTMLInputElement>) {
    onInput(event.target.value);
    setMoved(null);
    setTyped(true);
    setOpen(true);
  }

  /** Taste im Feld, wenn es am Handy nur das Blatt öffnet */
  function onBlattFeldTaste(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const taste = blattFeldTaste(event.key, { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey });
    if (!taste) return afterKey?.(event);
    event.preventDefault();
    textVorher.current = value;
    if (taste.zeichen !== undefined) {
      onInput(freeText ? value + taste.zeichen : taste.zeichen);
      setTyped(true);
    }
    oeffnen();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const step = listKey(event.key, event.altKey, { open, active, rows, createIndex, commitOnTab });
    // Im Blatt führt Tab hinaus: Es schließt, und der Fokus geht vom Feld aus weiter
    if (blatt && event.key === "Tab" && step?.action !== "commit") {
      abbrechen();
      return;
    }
    if (step?.prevent) event.preventDefault();
    if (step?.stop) event.stopPropagation();
    if (step?.action === "open") setOpen(true);
    else if (step?.action === "close") abbrechen();
    else if (step?.action === "commit") commit(step.row);
    else if (step?.action === "move") {
      setMoved(step.row);
      document.getElementById(rowId(step.row))?.scrollIntoView({ block: "nearest" });
    }
    if (!blatt && !event.defaultPrevented) afterKey?.(event);
  }

  return { open, typed, options, total, createRow, active, popup, expanded, close, abbrechen, commit, oeffnen, tippen, onKeyDown, onBlattFeldTaste };
}

/** Das Suchfeld oben im Blatt: am Handy die eigentliche Combobox, das Feld auf der Seite öffnet nur das Blatt */
function BlattSuche({
  ref,
  feldname,
  listId,
  aktivId,
  value,
  placeholder,
  markieren,
  onChange,
  onKeyDown,
}: {
  ref: Ref<HTMLInputElement>;
  feldname: string;
  /** id der Liste, solange sie Zeilen hat */
  listId: string | undefined;
  aktivId: string | undefined;
  value: string;
  placeholder: string | undefined;
  /** Ein gewählter Eintrag steht markiert, damit Tippen ihn ersetzt, wie beim Klick ins Feld am Desktop; sonst weiter am Ende */
  markieren: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <input
      ref={ref}
      type="text"
      inputMode="search"
      role="combobox"
      className="optionsblatt-suche"
      aria-label={`${feldname} suchen`}
      aria-autocomplete="list"
      aria-expanded={listId !== undefined}
      aria-controls={listId}
      aria-activedescendant={aktivId}
      autoComplete="off"
      enterKeyHint="done"
      value={value}
      placeholder={placeholder ?? "Suchen"}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const suchfeld = event.currentTarget;
        if (markieren) suchfeld.select();
        else suchfeld.setSelectionRange(suchfeld.value.length, suchfeld.value.length);
      }}
    />
  );
}

/** Die aufgeklappte Liste: Treffer, die Zeile zum Anlegen, Hinweise und die Ansage der Trefferzahl */
function ComboboxPopup({
  listId,
  options,
  createRow,
  active,
  total,
  commit,
  haken,
  freeText,
}: {
  listId: string;
  /** Die gezeigten Treffer, höchstens total */
  options: ComboboxOption[];
  createRow: ComboboxCreate | null;
  active: number;
  total: number;
  commit: (row: number) => void;
  /** Im Blatt trägt der gewählte Eintrag einen Haken */
  haken: boolean;
  /** Bei freiem Text ist eine leere Liste kein Fehlschlag: Im Blatt steht dann nur das Suchfeld */
  freeText: boolean;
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
      // Die Zeilen der Combobox steuert nur die Tastatur an; die Maus zeigt :hover
      tastatur
      onWaehle={commit}
      haken={haken}
      inhalt={(eintrag) =>
        eintrag.key === CREATE_KEY ? (
          <>
            <Icon name="plus" size={16} />
            <span>{eintrag.label}</span>
          </>
        ) : undefined
      }
      leer={freeText ? null : <p className="combobox-note">Keine Treffer</p>}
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
