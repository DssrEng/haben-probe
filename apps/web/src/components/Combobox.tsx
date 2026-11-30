import { type ChangeEvent, type KeyboardEvent, type ReactNode, type RefObject, useId, useRef } from "react";
import type { ComboboxCreate, ComboboxOption, SearchResult } from "../lib/combobox.ts";
import { useComboboxList } from "../lib/use-combobox-list.ts";
import { useLabelClick } from "../lib/use-label-click.ts";
import { Icon } from "./Icon.tsx";
import { FieldEnd, fieldEndStyle } from "./FieldEnd.tsx";
import { fieldNameOf, OptionSheet, useSheet } from "./OptionSheet.tsx";
import { type OptionItem, OptionList, optionId } from "./OptionList.tsx";

export type { ComboboxCreate, ComboboxOption } from "../lib/combobox.ts";

/** Schlüssel der Zeile zum Anlegen in der Optionsliste */
const CREATE_KEY = "\u0000create";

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
 * Am Handy (`useSheet`) ist das Feld nur der Auslöser: Ein Tipp öffnet ein Blatt mit dem Suchfeld oben und den Treffern
 * darunter (`OptionSheet`); das Suchfeld ist dann die Combobox, das Feld bleibt ohne Tastatur (`inputMode="none"`).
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
  icons = [],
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
  /** Symbolknöpfe im Feld vor dem Pfeil (`FieldIcon`) */
  icons?: ReactNode[];
}) {
  const listId = useId();
  const sheetId = useId();
  const sheet = useSheet();
  const field = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fromLabelClick = useLabelClick(id);
  const list = useComboboxList({ listId, sheet, value, onInput, search, describe, onPick, create, freeText, commitOnTab, afterKey, onBlur });
  const { open, active, expanded, keyboard } = list;

  const fieldName = open ? fieldNameOf(id, label) : "";
  const activeId = expanded && active >= 0 ? optionId(listId, active) : undefined;
  const hitList = list.popup && (
    <ComboboxPopup
      {...{ listId, active, keyboard, freeText }}
      options={list.options}
      createRow={list.createRow}
      total={list.total}
      commit={list.commit}
      checkmark={sheet}
    />
  );

  return (
    <div className={`combobox${className ? ` ${className}` : ""}`} style={fieldEndStyle(icons)}>
      <input
        id={id}
        role="combobox"
        aria-label={label}
        ref={field}
        aria-autocomplete={sheet ? undefined : "list"}
        aria-haspopup={sheet ? "dialog" : undefined}
        aria-expanded={sheet ? open : expanded}
        aria-controls={sheet ? (open ? sheetId : undefined) : expanded ? listId : undefined}
        aria-activedescendant={sheet ? undefined : activeId}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        autoComplete="off"
        // Am Handy tippt man im Blatt; das Feld öffnet keine Tastatur. inputMode statt readOnly, sonst sagte der Screenreader
        // „schreibgeschützt“; Zeichen leitet onSheetFieldKey ins Blatt
        inputMode={sheet ? "none" : undefined}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        onChange={list.onType}
        onKeyDown={sheet ? list.onSheetFieldKey : list.onKeyDown}
        onMouseDown={list.pressedInField}
        onClick={(event) => {
          const fromField = list.clickFromField();
          const fromLabel = fromLabelClick.current;
          fromLabelClick.current = false;
          // Am Desktop öffnet nur ein Klick ins Feld, sonst tippt man. Im Blatt öffnet jeder Klick außer dem aufs Label, auch
          // die Standardaktion eines Screenreaders (TalkBack) ohne Maustaste: Das Feld öffnet keine Tastatur zum Tippen
          if (open || (sheet ? fromLabel : !fromField)) return;
          list.openList();
          // Im Klick, nicht beim Fokus: Sonst setzt der Browser die Einfügemarke gleich wieder und die Markierung ist weg.
          // Freier Text bleibt unmarkiert, ein Klick dort heißt meist: an dieser Stelle weiterschreiben
          if (!freeText && !sheet) event.currentTarget.select();
        }}
        onBlur={() => {
          // Der Fokus geht ins Blatt; wirklich verlassen wird das Feld erst danach
          if (sheet && open) return;
          list.close();
          onBlur?.();
        }}
      />
      <FieldEnd icons={icons} />
      {sheet && hitList ? (
        <ComboboxSheet
          id={sheetId}
          {...{ fieldName, searchRef, field, value, placeholder, activeId }}
          onKeyDown={list.onKeyDown}
          listId={expanded ? listId : undefined}
          selectOnFocus={!freeText && !list.typed}
          onChange={list.onType}
          onClose={list.cancel}
        >
          {hitList}
        </ComboboxSheet>
      ) : (
        hitList
      )}
    </div>
  );
}

/** Das Blatt der Combobox am Handy: oben das Suchfeld, das dort die Combobox ist; das Feld auf der Seite öffnet es nur */
function ComboboxSheet({
  id,
  fieldName,
  searchRef,
  field,
  listId,
  activeId,
  value,
  placeholder,
  selectOnFocus,
  onChange,
  onKeyDown,
  onClose,
  children,
}: {
  id: string;
  fieldName: string;
  searchRef: RefObject<HTMLInputElement | null>;
  field: RefObject<HTMLInputElement | null>;
  /** id der Liste, solange sie Zeilen hat */
  listId: string | undefined;
  activeId: string | undefined;
  value: string;
  placeholder: string | undefined;
  /** Ein gewählter Eintrag steht markiert, damit Tippen ihn ersetzt, wie beim Klick ins Feld am Desktop; sonst weiter am Ende */
  selectOnFocus: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const header = (
    <input
      ref={searchRef}
      type="text"
      inputMode="search"
      role="combobox"
      className="option-sheet-search"
      aria-label={`${fieldName} suchen`}
      aria-autocomplete="list"
      aria-expanded={listId !== undefined}
      aria-controls={listId}
      aria-activedescendant={activeId}
      autoComplete="off"
      enterKeyHint="done"
      value={value}
      placeholder={placeholder ?? "Suchen"}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const searchField = event.currentTarget;
        if (selectOnFocus) searchField.select();
        else searchField.setSelectionRange(searchField.value.length, searchField.value.length);
      }}
    />
  );
  return (
    <OptionSheet id={id} title={fieldName} withSearch header={header} initialFocus={searchRef} returnFocus={field} onClose={onClose}>
      {children}
    </OptionSheet>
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
  checkmark,
  freeText,
  keyboard,
}: {
  listId: string;
  /** Die gezeigten Treffer, höchstens total */
  options: ComboboxOption[];
  createRow: ComboboxCreate | null;
  active: number;
  total: number;
  commit: (row: number) => void;
  /** Im Blatt trägt der gewählte Eintrag einen Haken */
  checkmark: boolean;
  /** Bei freiem Text ist eine leere Liste kein Fehlschlag: Im Blatt steht dann nur das Suchfeld */
  freeText: boolean;
  /** Die Tastatur hat den aktiven Treffer angesteuert (Pfeile, Tippen): Fokusring; nach einem Druck ins Feld, bis zur nächsten Taste, ohne */
  keyboard: boolean;
}) {
  const items: OptionItem[] = options.map((option) => ({ key: option.key, label: option.label, meta: option.meta, selected: option.selected }));
  // Die Zeile zum Anlegen ist hier eine Option am Ende der Treffer, ihr Schlüssel kann keinem Treffer gleichen
  if (createRow) items.push({ key: CREATE_KEY, label: createRow.label, className: "combobox-create" });
  return (
    <OptionList
      id={listId}
      label="Treffer"
      groups={[{ key: "hits", items }]}
      active={active}
      // Die Zeilen der Combobox steuert nur die Tastatur an; die Maus zeigt :hover
      keyboard={keyboard}
      onSelect={commit}
      checkmark={checkmark}
      renderLabel={(item) =>
        item.key === CREATE_KEY ? (
          <>
            <Icon name="plus" size={16} />
            <span>{item.label}</span>
          </>
        ) : undefined
      }
      empty={freeText ? null : <p className="combobox-note">Keine Treffer</p>}
      notes={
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
