import { type MouseEvent, type ReactNode, type UIEvent, useLayoutEffect, useRef, useState } from "react";
import { type ListeEreignis, type ListeZustand, listeSchritt, type Zeile } from "../lib/optionsliste.ts";
import { Icon, type IconName } from "./Icon.tsx";

/** Ein Eintrag der Liste */
export interface OptionsEintrag {
  key: string;
  label: string;
  /** Zweite Zeile, die zum Namen gehört, etwa Nummer und Ort eines Kontakts */
  meta?: ReactNode;
  /** Satz unter der Bezeichnung, vorgelesen als Beschreibung (aria-describedby), nicht als Name */
  beschreibung?: ReactNode;
  gewaehlt?: boolean;
  /**
   * Gesperrt mit Grund: Der Eintrag bleibt sichtbar und ansteuerbar, der Grund wird vorgelesen. Nur Text, kein Link: Der
   * Fokus bleibt am Feld und Tab schließt die Liste, die Tastatur erreichte einen Link nie
   */
  gesperrt?: ReactNode;
  className?: string;
}

/** Aktion der Fußzeile, etwa „Neuen Kunden anlegen“: keine Option, aber per Pfeiltaste erreichbar und mit Enter auszulösen */
export interface OptionsAktion {
  key: string;
  label: string;
  /** Pflicht: Das Symbol unterscheidet die Aktion sichtbar von einem Eintrag, etwa `plus` fürs Anlegen */
  icon: IconName;
  run: () => void;
}

/**
 * Hat sich die Maus wirklich bewegt? Safari meldet ein mousemove auch, wenn die Liste unter dem ruhenden Zeiger rollt,
 * etwa per Pfeiltaste; das zählte sonst als Überfahren, der aktive Eintrag spränge zur Zeile unter dem Zeiger.
 */
export const mausBewegt = (event: { movementX: number; movementY: number }) => event.movementX !== 0 || event.movementY !== 0;

/** id der Fußzeile; `aria-controls` des steuernden Felds nennt sie neben der Liste */
export const aktionenId = (listId: string) => `${listId}-aktionen`;

/** Die Zeilen für `listeSchritt`: erst die Optionen, dann die Aktionen der Fußzeile */
export const zeilenMitAktionen = (eintraege: readonly OptionsEintrag[], aktionen: readonly OptionsAktion[]): Zeile[] => [
  ...zeilenVon(eintraege),
  ...aktionen.map((aktion) => ({ key: aktion.key, label: aktion.label, gesperrt: false, aktion: true as const })),
];

/** Einträge unter einer Überschrift; ohne `titel` stehen sie ohne Gruppe in der Liste */
export interface OptionsGruppe {
  key: string;
  titel?: string;
  eintraege: OptionsEintrag[];
}

/** Was eine eigene Darstellung über den Eintrag erfährt */
export interface OptionsInhalt {
  aktiv: boolean;
}

/** id einer Zeile der Liste, für aria-activedescendant */
export const optionId = (listId: string, zeile: number) => `${listId}-${zeile}`;

/** Alle Einträge in der Reihenfolge der Liste; Pfeiltasten und `aktiv` zählen über die Gruppen hinweg */
export const alleEintraege = (gruppen: readonly OptionsGruppe[]) => gruppen.flatMap((gruppe) => gruppe.eintraege);

/** Die Einträge, wie die Logik in `lib/optionsliste.ts` sie braucht */
export const zeilenVon = (eintraege: readonly OptionsEintrag[]): Zeile[] =>
  eintraege.map((eintrag) => ({ key: eintrag.key, label: eintrag.label, gesperrt: Boolean(eintrag.gesperrt) }));

/**
 * Zustand einer Liste, die ein Knopf oder ein Feld steuert: offen, aktiver Eintrag, Probe und Übernahme
 * (`listeSchritt`). `onProbe` bekommt den Eintrag, auf dem Pfeiltasten oder Maus stehen, und null, wenn wieder der
 * gewählte Wert gilt: nach der Wahl, mit Esc und wenn die Liste ohne Wahl schließt. `bleibtOffen` lässt die Liste nach
 * der Wahl offen, etwa um mehrere Farben nacheinander anzusehen. `onAktion` bekommt die ausgelöste Aktion der Fußzeile.
 */
export function useOptionsliste({
  zeilen,
  gewaehlt,
  bleibtOffen = false,
  onWaehle,
  onProbe,
  onAktion,
}: {
  zeilen: readonly Zeile[];
  /** Index des gewählten Eintrags, -1 ohne */
  gewaehlt: number;
  bleibtOffen?: boolean;
  onWaehle: (key: string) => void;
  onProbe?: ((key: string | null) => void) | undefined;
  onAktion?: ((key: string) => void) | undefined;
}) {
  const [zustand, setZustand] = useState<ListeZustand>({ offen: false, aktiv: -1 });
  // Mehrere Schritte in einem Ereignis (öffnen, dann springen) sehen so den Stand des vorigen
  const aktuell = useRef(zustand);
  function schritt(ereignis: ListeEreignis) {
    const ergebnis = listeSchritt(aktuell.current, ereignis, { zeilen, gewaehlt, bleibtOffen });
    aktuell.current = ergebnis.zustand;
    setZustand(ergebnis.zustand);
    if (ergebnis.gewaehlt !== undefined) onWaehle(ergebnis.gewaehlt);
    if (ergebnis.probe !== undefined) onProbe?.(ergebnis.probe);
    if (ergebnis.ausgeloest !== undefined) onAktion?.(ergebnis.ausgeloest);
  }
  return { ...zustand, schritt };
}

/**
 * Die aufgeklappte Liste, die Combobox und Auswahl teilen: Einträge in Gruppen mit Überschrift, Haken am gewählten,
 * gesperrte mit Grund, Hinweise und eine Fußzeile mit Aktionen. Der Fokus bleibt im steuernden Feld oder Knopf, das
 * `aria-activedescendant` auf `optionId(id, aktiv)` setzt; ein Klick in die Liste nimmt ihm den Fokus nicht.
 *
 * `inhalt` zeichnet den Namen eines Eintrags selbst, Höhe, Hervorhebung, Haken, Beschreibung und Grund bleiben hier; gibt
 * es `undefined` zurück, gilt die Vorgabe (Bezeichnung und `meta`). Die Aktionen stehen in der Fußzeile, einer eigenen
 * Gruppe „Aktionen“ unter der Liste, keine Optionen: Enter nach einer Suche übernimmt so immer einen Treffer und legt nie
 * etwas an. Sie zählen als Zeilen nach den Optionen (`optionId(id, optionen + k)`), Pfeiltasten erreichen sie.
 *
 * Mit `stueck` zeichnet die Liste ihre Optionen stückweise: erst so viele, dann je ein Stück mehr, wenn sie ans Ende
 * gerollt wird, und immer bis zur aktiven. Jede Option nennt dann ihre Stelle in der Gruppe (`aria-posinset`,
 * `aria-setsize`), damit ein Screenreader die ganze Zahl ansagt, nicht nur die gezeichnete.
 */
export function Optionsliste({
  id,
  label,
  labelledBy,
  gruppen,
  aktiv,
  onWaehle,
  onUeberfahren,
  inhalt,
  haken = false,
  tastatur = false,
  leer,
  hinweise,
  aktionen = [],
  stueck,
  className,
}: {
  /** id der Liste; die Zeilen heißen `optionId(id, zeile)` */
  id: string;
  /** Name der Liste, wenn `labelledBy` fehlt */
  label?: string;
  labelledBy?: string;
  gruppen: readonly OptionsGruppe[];
  aktiv: number;
  onWaehle: (zeile: number) => void;
  /** Die Maus bewegt sich über eine Zeile; ohne zeigt nur :hover die Zeile */
  onUeberfahren?: (zeile: number) => void;
  inhalt?: (eintrag: OptionsEintrag, zustand: OptionsInhalt) => ReactNode | undefined;
  /** Haken am gewählten Eintrag */
  haken?: boolean;
  /** Steht statt der Liste, wenn sie leer ist */
  leer?: ReactNode;
  /** Unter der Liste, etwa „50 von 120 Treffern“ */
  hinweise?: ReactNode;
  aktionen?: readonly OptionsAktion[];
  /** Die Tastatur hat den aktiven Eintrag angesteuert: Er trägt dann den Fokusring, mit der Maus nur die Tönung */
  tastatur?: boolean;
  /** Zeilen je Stück; ohne zeichnet die Liste alle auf einmal */
  stueck?: number;
  className?: string;
}) {
  const anzahl = alleEintraege(gruppen).length;
  const [bis, setBis] = useState(stueck ?? Number.POSITIVE_INFINITY);
  // Pfeiltasten und Pos1/Ende springen über das Gezeichnete hinaus: bis zur aktiven Option mitzeichnen
  const sichtbar = Math.max(bis, aktiv < anzahl ? aktiv + 1 : 0);
  const weiterRollen = (event: UIEvent<HTMLElement>) => {
    const liste = event.currentTarget;
    if (stueck && sichtbar < anzahl && liste.scrollTop + liste.clientHeight >= liste.scrollHeight - 200) setBis(sichtbar + stueck);
  };
  let zeile = 0;
  const zeichne = (eintrag: OptionsEintrag, stelle: number, gruppe: readonly OptionsEintrag[]) => {
    const index = zeile++;
    if (index >= sichtbar) return null;
    return (
      <OptionsZeile
        key={eintrag.key}
        rowId={optionId(id, index)}
        eintrag={eintrag}
        stelle={stueck ? { posinset: stelle + 1, setsize: gruppe.length } : undefined}
        aktiv={index === aktiv}
        haken={haken}
        inhalt={inhalt}
        onWaehle={() => onWaehle(index)}
        onUeberfahren={onUeberfahren && index !== aktiv ? () => onUeberfahren(index) : undefined}
      />
    );
  };
  const leerListe = gruppen.every((gruppe) => gruppe.eintraege.length === 0);
  const { ref, lage } = useLage();
  return (
    // Ein Klick in die Liste nimmt dem Feld nicht den Fokus, sonst schlösse sie vor dem Klick
    <div
      ref={ref}
      className={["combobox-popup", lage?.oben && "oben", haken && "optionsliste-mit-haken", tastatur && "optionsliste-tastatur", className]
        .filter(Boolean)
        .join(" ")}
      style={lage ? { maxHeight: lage.maxHeight } : undefined}
      onMouseDown={(event) => event.preventDefault()}
    >
      {leerListe ? (
        leer
      ) : (
        <div id={id} role="listbox" aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} onScroll={stueck ? weiterRollen : undefined}>
          {gruppen.map((gruppe) => {
            // Eine Gruppe, von der noch nichts gezeichnet ist, fehlt samt Überschrift
            if (zeile >= sichtbar) {
              zeile += gruppe.eintraege.length;
              return null;
            }
            return gruppe.titel ? (
              <div key={gruppe.key} role="group" aria-labelledby={`${id}-${gruppe.key}`} className="optionsliste-gruppe">
                <div id={`${id}-${gruppe.key}`} role="presentation" className="optionsliste-titel">
                  {gruppe.titel}
                </div>
                {gruppe.eintraege.map(zeichne)}
              </div>
            ) : (
              gruppe.eintraege.map(zeichne)
            );
          })}
        </div>
      )}
      {hinweise}
      <Aktionsleiste id={id} aktionen={aktionen} erste={anzahl} aktiv={aktiv} onWaehle={onWaehle} onUeberfahren={onUeberfahren} />
    </div>
  );
}

/**
 * Eine Zeile der Liste. Ohne Beschreibung und Grund ist sie selbst die Option, ihr Text der Name (so in der Combobox).
 * Mit Beschreibung oder Grund ist die Option nur die Bezeichnung; Beschreibung und Grund stehen daneben in der Zeile
 * (`role="none"`) und gehören per aria-describedby dazu. So ist der sichtbare Text der Option ihr ganzer Name (WCAG
 * 2.5.3, axe label-content-name-mismatch), und nichts aus Beschreibung oder Grund steckt in der Option (axe nested-interactive).
 */
function OptionsZeile({
  rowId,
  eintrag,
  stelle,
  aktiv,
  haken,
  inhalt,
  onWaehle,
  onUeberfahren,
}: {
  rowId: string;
  eintrag: OptionsEintrag;
  /** Stelle in der Gruppe, wenn die Liste nur einen Teil zeichnet */
  stelle: { posinset: number; setsize: number } | undefined;
  aktiv: boolean;
  haken: boolean;
  inhalt: ((eintrag: OptionsEintrag, zustand: OptionsInhalt) => ReactNode | undefined) | undefined;
  onWaehle: () => void;
  onUeberfahren: (() => void) | undefined;
}) {
  const ids = { beschreibung: `${rowId}-beschreibung`, grund: `${rowId}-grund` };
  const getrennt = eintrag.beschreibung != null || eintrag.gesperrt != null;
  const eigenes = inhalt?.(eintrag, { aktiv });
  const name =
    eigenes !== undefined ? (
      eigenes
    ) : (
      <>
        <span>{eintrag.label}</span>
        {eintrag.meta != null && <span className="combobox-meta">{eintrag.meta}</span>}
      </>
    );
  const option = {
    id: rowId,
    role: "option",
    tabIndex: -1,
    // APG: aria-selected trägt der Eintrag, auf dem man steht; den übernommenen Wert zeigen Haken und Fettdruck (gewaehlt)
    "aria-selected": aktiv,
    "aria-disabled": eintrag.gesperrt != null ? true : undefined,
    "aria-posinset": stelle?.posinset,
    "aria-setsize": stelle?.setsize,
    "aria-describedby": [eintrag.beschreibung != null && ids.beschreibung, eintrag.gesperrt != null && ids.grund].filter(Boolean).join(" ") || undefined,
  } as const;
  const zeile = {
    className: ["combobox-option", aktiv && "active", eintrag.gewaehlt && "gewaehlt", eintrag.gesperrt != null && "gesperrt", eintrag.className]
      .filter(Boolean)
      .join(" "),
    onClick: onWaehle,
    onMouseMove: onUeberfahren && ((event: MouseEvent) => mausBewegt(event) && onUeberfahren()),
  };
  const markiert = haken && eintrag.gewaehlt && (
    <span className="optionsliste-haken">
      <Icon name="check" size={16} />
    </span>
  );
  if (!getrennt) {
    return (
      <div {...option} {...zeile}>
        {name}
        {markiert}
      </div>
    );
  }
  return (
    <div role="none" {...zeile}>
      <div {...option} className="optionsliste-name">
        {name}
      </div>
      {eintrag.beschreibung != null && (
        <span id={ids.beschreibung} className="optionsliste-beschreibung">
          {eintrag.beschreibung}
        </span>
      )}
      {eintrag.gesperrt != null && (
        // Eigene Zeile mit Symbol davor, damit der graue Grund nicht wie ein Teil der Beschreibung wirkt
        <span id={ids.grund} className="optionsliste-grund">
          <span className="optionsliste-grund-symbol">
            <Icon name="info" size={14} />
          </span>
          <span>
            {/* Der Screenreader liest den Grund so als Hinweis, nicht nahtlos hinter der Beschreibung; ein aria-label am
                Symbol käme nicht in jedem Browser in die Beschreibung aus aria-describedby */}
            <span className="visually-hidden">Hinweis: </span>
            {eintrag.gesperrt}
          </span>
        </span>
      )}
      {markiert}
    </div>
  );
}

/** Unter diese Höhe wird die Liste nicht gekürzt, auch wenn sie dann über den Rand reicht */
const MIN_HOEHE = 160;

type Lage = { oben: boolean; maxHeight: number };

/**
 * Sichtbarer Bereich: das Fenster ohne Seitenkopf und Aktionsleiste (`scroll-padding` an `html`, styles.css), enger, wo ein
 * Vorfahr rollt und die Liste abschneidet, etwa die Spalte Gestaltung der Vorschau. Dialoge mit eigener Lage: #2222
 */
function sichtbarerBereich(feld: HTMLElement) {
  const html = getComputedStyle(document.documentElement);
  const bereich = { top: Number.parseFloat(html.scrollPaddingTop) || 0, bottom: window.innerHeight - (Number.parseFloat(html.scrollPaddingBottom) || 0) };
  for (let vorfahr = feld.parentElement; vorfahr && vorfahr !== document.body; vorfahr = vorfahr.parentElement) {
    const kante = /auto|scroll/.test(getComputedStyle(vorfahr).overflowY) ? vorfahr.getBoundingClientRect() : null;
    if (kante) Object.assign(bereich, { top: Math.max(bereich.top, kante.top), bottom: Math.min(bereich.bottom, kante.bottom) });
  }
  return bereich;
}

/** Wohin die Liste aufklappt: unter das Feld, solange dort Platz ist, sonst nach oben, wenn dort mehr ist; die Höhe endet am Rand des sichtbaren Bereichs */
function messeLage(popup: HTMLElement, feld: HTMLElement, hoechstens: number): Lage {
  const bereich = sichtbarerBereich(feld);
  const rand = feld.getBoundingClientRect();
  const unten = bereich.bottom - rand.bottom - 4;
  const oben = rand.top - bereich.top - 4;
  const nachOben = Math.min(popup.scrollHeight, hoechstens) > unten && oben > unten;
  return { oben: nachOben, maxHeight: Math.min(hoechstens, Math.max(Math.floor(nachOben ? oben : unten), MIN_HOEHE)) };
}

/** Die Lage der offenen Liste, neu gemessen, wenn die Seite rollt oder das Fenster die Größe ändert */
function useLage() {
  const ref = useRef<HTMLDivElement>(null);
  const [lage, setLage] = useState<Lage | null>(null);
  useLayoutEffect(() => {
    const popup = ref.current;
    const feld = popup?.parentElement;
    if (!popup || !feld) return;
    const messen = () => {
      // Die Obergrenze aus dem CSS (etwa 70dvh) ändert sich mit dem Fenster, beim Drehen des Handys: ohne die gemessene
      // Höhe am Element lesen, gleich danach steht sie wieder dort, ohne dass der Browser dazwischen zeichnet
      const gemessen = popup.style.maxHeight;
      popup.style.maxHeight = "";
      const hoechstens = Number.parseFloat(getComputedStyle(popup).maxHeight) || Number.POSITIVE_INFINITY;
      popup.style.maxHeight = gemessen;
      const naechste = messeLage(popup, feld, hoechstens);
      setLage((bisher) => (bisher?.oben === naechste.oben && bisher.maxHeight === naechste.maxHeight ? bisher : naechste));
    };
    messen();
    // Rollt die Liste selbst, bleibt die Lage; nur Rollen um sie herum verschiebt das Feld
    const beimRollen = (event: Event) => {
      if (!popup.contains(event.target as Node)) messen();
    };
    window.addEventListener("scroll", beimRollen, { capture: true, passive: true });
    window.addEventListener("resize", messen);
    return () => {
      window.removeEventListener("scroll", beimRollen, { capture: true });
      window.removeEventListener("resize", messen);
    };
  }, []);
  return { ref, lage };
}

/** Die Fußzeile mit den Aktionen; die Zeilen zählen nach den Optionen weiter */
function Aktionsleiste({
  id,
  aktionen,
  erste,
  aktiv,
  onWaehle,
  onUeberfahren,
}: {
  id: string;
  aktionen: readonly OptionsAktion[];
  erste: number;
  aktiv: number;
  onWaehle: (zeile: number) => void;
  onUeberfahren: ((zeile: number) => void) | undefined;
}) {
  if (aktionen.length === 0) return null;
  return (
    <div id={aktionenId(id)} role="group" aria-label="Aktionen" className="optionsliste-fuss">
      {aktionen.map((aktion, k) => {
        const index = erste + k;
        return (
          // Den Fokus behält das Feld (aria-activedescendant); per Maus bleibt es ein Knopf
          <button
            key={aktion.key}
            id={optionId(id, index)}
            type="button"
            tabIndex={-1}
            className={index === aktiv ? "combobox-option optionsliste-aktion active" : "combobox-option optionsliste-aktion"}
            onClick={() => onWaehle(index)}
            onMouseMove={onUeberfahren && index !== aktiv ? (event) => mausBewegt(event) && onUeberfahren(index) : undefined}
          >
            <Icon name={aktion.icon} size={16} />
            <span>{aktion.label}</span>
          </button>
        );
      })}
    </div>
  );
}
