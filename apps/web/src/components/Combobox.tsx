import { type ChangeEvent, type KeyboardEvent, type ReactNode, type RefObject, useId, useRef } from "react";
import type { ComboboxCreate, ComboboxOption, SearchResult } from "../lib/combobox.ts";
import { useComboboxListe } from "../lib/use-combobox-liste.ts";
import { useLabelKlick } from "../lib/use-label-klick.ts";
import { Icon } from "./Icon.tsx";
import { FeldEnde, feldEndeStil } from "./FeldEnde.tsx";
import { feldnameVon, OptionsBlatt, useBlatt } from "./OptionsBlatt.tsx";
import { type OptionsEintrag, Optionsliste, optionId } from "./Optionsliste.tsx";

export type { ComboboxCreate, ComboboxOption } from "../lib/combobox.ts";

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
  const vomLabel = useLabelKlick(id);
  const liste = useComboboxListe({ listId, blatt, value, onInput, search, describe, onPick, create, freeText, commitOnTab, afterKey, onBlur });
  const { open, active, expanded, tastatur } = liste;

  const feldname = open ? feldnameVon(id, label) : "";
  const aktivId = expanded && active >= 0 ? optionId(listId, active) : undefined;
  const treffer = liste.popup && (
    <ComboboxPopup
      {...{ listId, active, tastatur, freeText }}
      options={liste.options}
      createRow={liste.createRow}
      total={liste.total}
      commit={liste.commit}
      onUeberfahren={liste.ueberfahren}
      haken={blatt}
    />
  );

  return (
    <div className={`combobox${className ? ` ${className}` : ""}`} style={feldEndeStil(symbole)} onMouseMove={tastatur ? liste.vonMaus : undefined}>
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
        onChange={liste.tippen}
        onKeyDown={blatt ? liste.onBlattFeldTaste : liste.onKeyDown}
        onMouseDown={liste.imFeldGedrueckt}
        onClick={(event) => {
          const ausFeld = liste.klickAusFeld();
          const ausLabel = vomLabel.current;
          vomLabel.current = false;
          // Am Desktop öffnet nur ein Klick ins Feld, sonst tippt man. Im Blatt öffnet jeder Klick außer dem aufs Label, auch
          // die Standardaktion eines Screenreaders (TalkBack) ohne Maustaste: Das Feld öffnet keine Tastatur zum Tippen
          if (open || (blatt ? ausLabel : !ausFeld)) return;
          liste.oeffnen();
          // Im Klick, nicht beim Fokus: Sonst setzt der Browser die Einfügemarke gleich wieder und die Markierung ist weg.
          // Freier Text bleibt unmarkiert, ein Klick dort heißt meist: an dieser Stelle weiterschreiben
          if (!freeText && !blatt) event.currentTarget.select();
        }}
        onBlur={() => {
          // Der Fokus geht ins Blatt; wirklich verlassen wird das Feld erst danach
          if (blatt && open) return;
          liste.close();
          onBlur?.();
        }}
      />
      <FeldEnde symbole={symbole} />
      {blatt && treffer ? (
        <ComboboxBlatt
          id={blattId}
          {...{ feldname, suche, feld, value, placeholder, aktivId }}
          onKeyDown={liste.onKeyDown}
          listId={expanded ? listId : undefined}
          markieren={!freeText && !liste.typed}
          onChange={liste.tippen}
          onSchliessen={liste.abbrechen}
        >
          {treffer}
        </ComboboxBlatt>
      ) : (
        treffer
      )}
    </div>
  );
}

/** Das Blatt der Combobox am Handy: oben das Suchfeld, das dort die Combobox ist; das Feld auf der Seite öffnet es nur */
function ComboboxBlatt({
  id,
  feldname,
  suche,
  feld,
  listId,
  aktivId,
  value,
  placeholder,
  markieren,
  onChange,
  onKeyDown,
  onSchliessen,
  children,
}: {
  id: string;
  feldname: string;
  suche: RefObject<HTMLInputElement | null>;
  feld: RefObject<HTMLInputElement | null>;
  /** id der Liste, solange sie Zeilen hat */
  listId: string | undefined;
  aktivId: string | undefined;
  value: string;
  placeholder: string | undefined;
  /** Ein gewählter Eintrag steht markiert, damit Tippen ihn ersetzt, wie beim Klick ins Feld am Desktop; sonst weiter am Ende */
  markieren: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onSchliessen: () => void;
  children: ReactNode;
}) {
  const kopf = (
    <input
      ref={suche}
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
  return (
    <OptionsBlatt id={id} titel={feldname} mitSuche kopf={kopf} startFokus={suche} zurueck={feld} onSchliessen={onSchliessen}>
      {children}
    </OptionsBlatt>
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
  onUeberfahren,
  haken,
  freeText,
  tastatur,
}: {
  listId: string;
  /** Die gezeigten Treffer, höchstens total */
  options: ComboboxOption[];
  createRow: ComboboxCreate | null;
  active: number;
  total: number;
  commit: (row: number) => void;
  /** Die Maus überfährt einen Treffer: Er wird der aktive wie in der Auswahl, damit nur eine Zeile markiert ist und Enter sie übernimmt */
  onUeberfahren: (row: number) => void;
  /** Im Blatt trägt der gewählte Eintrag einen Haken */
  haken: boolean;
  /** Bei freiem Text ist eine leere Liste kein Fehlschlag: Im Blatt steht dann nur das Suchfeld */
  freeText: boolean;
  /** Die Tastatur hat den aktiven Treffer angesteuert (Pfeile, Tippen): Fokusring; nach Klick oder Maus nur die Tönung */
  tastatur: boolean;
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
      tastatur={tastatur}
      onWaehle={commit}
      onUeberfahren={onUeberfahren}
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
