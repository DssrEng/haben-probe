import { type ChangeEvent, type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { mausBewegt, optionId } from "../components/Optionsliste.tsx";
import { blattFeldTaste, type ComboboxCreate, type ComboboxOption, defaultRow, listKey, type SearchResult } from "./combobox.ts";

/**
 * Zustand der Trefferliste: offen, getippt, aktive Zeile, Übernahme und Tasten (`listKey`). Im Blatt am Handy (`blatt`)
 * öffnet es sofort, damit das Suchfeld den Fokus noch im Tipp bekommt, und Tab schließt es.
 */
export function useComboboxListe<T>({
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
  onBlur,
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
  onBlur: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  /** Pfeile oder Tippen haben den aktiven Treffer bestimmt: Fokusring; nach Klick oder Maus nur die Tönung */
  const [tastatur, setTastatur] = useState(false);
  /** Seit dem Öffnen der Liste getippt */
  const [typed, setTyped] = useState(false);

  const { hits, total } = open ? search() : { hits: [] as T[], total: 0 };
  const options = hits.map(describe);
  const createRow = open && create ? create : null;
  const createIndex = createRow ? options.length : -1;
  const rows = options.length + (createRow ? 1 : 0);
  const selectedRow = options.findIndex((option) => option.selected);
  const firstRow = defaultRow({ freeText, typed, text: value, selectedRow, rows });
  const zeile = useAktiveZeile(firstRow, rows);
  const active = zeile.aktiv;
  // Bei freier Eingabe ohne Zeilen (noch kein Artikel im Katalog) gibt es nichts zu zeigen, außer im Blatt das Suchfeld
  const popup = open && (blatt || rows > 0 || !freeText);
  const expanded = open && rows > 0;
  const rowId = (row: number) => optionId(listId, row);

  const textVorher = useTextVorher({ blatt, freeText, value, onInput, onBlur });

  function close() {
    textVorher.vergessen();
    setOpen(false);
    zeile.zuruecksetzen();
    setTyped(false);
  }

  /** Ausdrücklich abbrechen (Esc, Tipp daneben, Wischen, „Schließen“); Tab und Enter ohne Treffer schließen nur (`close`) */
  function abbrechen() {
    textVorher.wiederherstellen();
    close();
  }

  const merken = () => {
    if (!open) textVorher.merken();
  };

  function commit(row: number) {
    close();
    if (row === createIndex) createRow?.run();
    else onPick(hits[row]!);
  }

  /** Im Blatt rendert das Öffnen sofort, damit das Suchfeld den Fokus noch im Tipp bekommt: Nur dann öffnet iOS die Tastatur */
  function oeffnen() {
    merken();
    if (!blatt) return setOpen(true);
    flushSync(() => setOpen(true));
  }

  function tippen(event: ChangeEvent<HTMLInputElement>) {
    merken();
    onInput(event.target.value);
    zeile.zuruecksetzen();
    setTyped(true);
    setTastatur(true);
    setOpen(true);
  }

  /** Taste im Feld, wenn es am Handy nur das Blatt öffnet */
  function onBlattFeldTaste(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const taste = blattFeldTaste(event.key, { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey });
    if (!taste) return afterKey?.(event);
    event.preventDefault();
    merken();
    // Die Tastatur hat geöffnet: Der aktive Treffer trägt den Ring, sonst übernähme Enter eine Zeile ohne Markierung
    setTastatur(true);
    if (taste.zeichen !== undefined) {
      onInput(freeText ? value + taste.zeichen : taste.zeichen);
      setTyped(true);
    }
    oeffnen();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    setTastatur(true);
    // Tab übernimmt nur, was Tastatur oder Vorgabe zeigten, nie eine Zeile, über der nur die Maus stand
    const step = listKey(event.key, event.altKey, { open, active: event.key === "Tab" ? zeile.perTab : active, rows, createIndex, commitOnTab });
    // Im Blatt führt Tab hinaus: Es schließt, und der Fokus geht vom Feld aus weiter
    if (blatt && event.key === "Tab" && step?.action !== "commit") {
      close();
      return;
    }
    if (step?.prevent) event.preventDefault();
    if (step?.stop) event.stopPropagation();
    if (step?.action === "open") {
      merken();
      setOpen(true);
    } else if (step?.action === "close") {
      if (event.key === "Escape") abbrechen();
      else close();
    } else if (step?.action === "commit") commit(step.row);
    else if (step?.action === "move") {
      zeile.perTaste(step.row);
      document.getElementById(rowId(step.row))?.scrollIntoView({ block: "nearest" });
    }
    if (!blatt && !event.defaultPrevented) afterKey?.(event);
  }

  const maus = useMausImFeld(setTastatur);
  const aktionen = { close, abbrechen, commit, oeffnen, tippen, onKeyDown, onBlattFeldTaste };
  return { ...maus, ...aktionen, ueberfahren: zeile.perMaus, tastatur, open, typed, options, total, createRow, active, popup, expanded };
}

/**
 * Text des Felds beim Öffnen der Liste, auch am Desktop: Wird das Fenster bei offener Liste schmal, bricht das Blatt auf
 * denselben Text ab. Wiederhergestellt wird nur im Blatt und ohne freien Text: Dort steht das Feld ohne Tastatur da und
 * zeigte sonst die halbe Suche statt des Werts; freier Text ist selbst der Wert. Tab und Enter ohne Treffer stellen nichts
 * her, das Verlassen des Felds wertet den Text aus wie am Desktop, ein geleertes Feld etwa entfernt den Kontakt.
 */
function useTextVorher({
  blatt,
  freeText,
  value,
  onInput,
  onBlur,
}: {
  blatt: boolean;
  freeText: boolean;
  value: string;
  onInput: (text: string) => void;
  onBlur: (() => void) | undefined;
}) {
  const vorher = useRef<string | null>(null);
  /** Den vorigen Text hat `wiederherstellen` eben gesetzt */
  const wiederhergestellt = useRef(false);

  // Erst nach dem Rendern mit dem vorigen Text: Die Komponente darum hält ihn sonst als Suche (Kontakt, Land, Kategorie),
  // und das nächste Öffnen zeigte nur den Treffer zum Text im Feld. onBlur räumt sie auf wie beim Verlassen des Felds
  useEffect(() => {
    if (!wiederhergestellt.current) return;
    wiederhergestellt.current = false;
    onBlur?.();
  });

  return {
    merken() {
      vorher.current ??= value;
    },
    vergessen() {
      vorher.current = null;
    },
    wiederherstellen() {
      if (!blatt || freeText || vorher.current === null) return;
      if (vorher.current !== value) onInput(vorher.current);
      // Auch bei gleichem Text: Wer geleert und denselben Namen neu getippt hat, hat noch eine Suche, die onBlur aufräumt
      wiederhergestellt.current = true;
    },
  };
}

/**
 * Maus im Feld der Combobox: Sie nimmt dem aktiven Treffer den Fokusring (`setTastatur(false)`) und merkt, ob ein Klick
 * aus dem Feld selbst kam; ein Klick auf das Label wird als Klick aufs Feld weitergereicht und soll nur fokussieren
 */
function useMausImFeld(setTastatur: (tastatur: boolean) => void) {
  const imFeld = useRef(false);
  return {
    // Safari meldet mousemove auch, wenn die Liste unter dem ruhenden Zeiger rollt (mausBewegt)
    vonMaus: (event: MouseEvent) => mausBewegt(event) && setTastatur(false),
    imFeldGedrueckt() {
      imFeld.current = true;
      setTastatur(false);
    },
    /** Kam der Klick aus dem Feld? Setzt die Marke zurück */
    klickAusFeld() {
      const war = imFeld.current;
      imFeld.current = false;
      return war;
    },
  };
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
