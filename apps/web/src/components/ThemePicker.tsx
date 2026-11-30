import { type FocusEvent, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { farbschemaText, type Spalte } from "../lib/farbschema.ts";
import { DEFAULT_MODE, DEFAULT_THEME, type ModeId, readMode, readTheme, subscribeTheme, type ThemeId } from "../lib/theme.ts";
import { useKlickDaneben } from "./Auswahl.tsx";
import { useFarbschemaSpalten, useFarbschemaTasten, useSchwebeLage } from "./FarbschemaSteuerung.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { mausBewegt, type OptionsEintrag, OptionsZeile, optionId } from "./Optionsliste.tsx";

const MODUS_SYMBOL: Record<ModeId, IconName> = { system: "monitor", hell: "sun", dunkel: "moon" };

/**
 * Farbe und Modus unten in der Navigation, ein Feld mit einer Liste in zwei Spalten: links die Farbe, rechts der Modus,
 * je Spalte ein Haken am Gewählten. Auf dem Server gilt Wald mit „System“.
 *
 * Muster: der Knopf ist eine Select-Only Combobox (wie `Auswahl`), die zwei Listen steuert (`aria-controls` nennt beide);
 * jede Spalte ist eine eigene `listbox` mit Überschrift und genau einem gewählten Eintrag. Zwei Listen statt einer mit
 * zwei Gruppen, weil eine Liste mit Einfachauswahl nur einen gewählten Eintrag kennt; `menuitemradio` passte zu den
 * Haken, aber ein Menü löst Befehle aus und nimmt den Fokus, die Auswahl zeigt einen Wert. Der Fokus bleibt am Knopf,
 * `aria-activedescendant` zeigt auf die Zeile in der aktiven Spalte.
 *
 * Tasten wie in `Auswahl`, dazu Pfeil links und rechts für die Spalte. Die Liste bleibt nach der Wahl offen; Pfeiltasten
 * und Maus zeigen die Zeile zur Probe, Esc schließt und zeigt wieder die gespeicherte Wahl. Am Handy steht die Liste in
 * voller Breite unter dem Knopf, bis das Blatt von unten aus der Optionsliste kommt.
 */
export function ThemePicker() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => DEFAULT_THEME);
  const mode = useSyncExternalStore(subscribeTheme, readMode, () => DEFAULT_MODE);
  const id = useId();
  const ids = { label: `${id}-label`, farbe: `${id}-farbe`, modus: `${id}-modus` };
  const huelle = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  // Wer zuletzt bewegt hat, wie in `Auswahl`: Tastatur zeigt am aktiven Eintrag den Fokusring, die Maus nur die Tönung
  const [tastatur, setTastatur] = useState(false);
  const { farben, modi, gewaehlt, listen, offen, spalte, schliessen, wechsle, alsMaus } = useFarbschemaSpalten(theme, mode);

  useKlickDaneben(huelle, offen, schliessen);
  const onKeyDown = useFarbschemaTasten({ listen, offen, spalte, gewaehlt, spalten: [farben, modi], wechsle, schliessen });
  const lage = useSchwebeLage(huelle, liste, offen);

  const spalteProps = (s: Spalte) => ({
    aktiv: s === spalte ? listen[s].aktiv : -1,
    onUeberfahren: (zeile: number) => alsMaus(() => (s === spalte && listen[s].offen ? listen[s].schritt({ typ: "bewegen", zeile }) : wechsle(s, zeile))),
    onWaehle: (zeile: number) => {
      if (s !== spalte || !listen[s].offen) wechsle(s, zeile);
      listen[s].schritt({ typ: "waehlen", zeile });
    },
  });
  const aktiveId = offen && listen[spalte].aktiv >= 0 ? optionId(spalte === 0 ? ids.farbe : ids.modus, listen[spalte].aktiv) : undefined;
  // Rollt die Liste (niedriges Fenster), bleibt die aktive Zeile ganz im Bild, wie in `Auswahl` (Befund Codex)
  useEffect(() => {
    if (aktiveId) document.getElementById(aktiveId)?.closest(".combobox-option")?.scrollIntoView({ block: "nearest" });
  }, [aktiveId]);

  return (
    <div
      ref={huelle}
      className="nav-theme"
      // Nur echte Bewegung: Safari meldet beim Rollen der Liste unter dem ruhenden Zeiger ein mousemove (mausBewegt)
      onMouseMove={(event) => {
        if (tastatur && mausBewegt(event)) setTastatur(false);
      }}
    >
      {/* Kein <label>: Es reichte den Klick an den Knopf weiter und öffnete die Liste; wie bei <select> fokussiert es nur */}
      <span id={ids.label} className="nav-theme-label" onClick={() => huelle.current?.querySelector("button")?.focus()}>
        Darstellung
      </span>
      <FarbschemaKnopf
        labelId={ids.label}
        controls={offen ? `${ids.farbe} ${ids.modus}` : undefined}
        aktiveId={aktiveId}
        offen={offen}
        theme={theme}
        mode={mode}
        onTaste={(event) => {
          onKeyDown(event);
          // Nur Tasten, die die Liste verarbeitet, gelten als Tastatur; Umschalt allein beendet sonst keine Probe der Maus
          if (event.defaultPrevented) setTastatur(true);
        }}
        onKlick={() => {
          setTastatur(false);
          if (offen) schliessen();
          else listen[0].schritt({ typ: "oeffnen", zeile: Math.max(gewaehlt[0], 0) });
        }}
        onWeg={(event) => {
          if (huelle.current?.contains(event.relatedTarget as Node | null)) return;
          if (offen) schliessen();
        }}
      />
      {offen && (
        // Ein Klick in die Liste nimmt dem Knopf nicht den Fokus, sonst schlösse sie vor dem Klick
        <div
          ref={liste}
          className={tastatur ? "farbschema-liste nav-ton optionsliste-mit-haken optionsliste-tastatur" : "farbschema-liste nav-ton optionsliste-mit-haken"}
          style={lage}
          onMouseDown={(event) => event.preventDefault()}
          // Verlässt die Maus die Liste, endet ihre Probe: Was dann zu sehen ist, ist die Wahl. Hat zuletzt die Tastatur
          // bewegt, bleibt deren Zeile, sonst übernähme Enter eine andere
          onMouseLeave={() => {
            if (!tastatur && listen[spalte].offen) listen[spalte].schritt({ typ: "bewegen", zeile: Math.max(gewaehlt[spalte], 0) });
          }}
        >
          <FarbschemaSpalte id={ids.farbe} titel="Farbe" eintraege={farben} inhalt={farbInhalt} {...spalteProps(0)} />
          <FarbschemaSpalte id={ids.modus} titel="Modus" eintraege={modi} inhalt={modusInhalt} {...spalteProps(1)} />
        </div>
      )}
    </div>
  );
}

/** Der Knopf des Felds: Select-Only Combobox, die beide Listen steuert; sein Text ist die Wahl („Wald · System“) */
function FarbschemaKnopf({
  labelId,
  controls,
  aktiveId,
  offen,
  theme,
  mode,
  onTaste,
  onKlick,
  onWeg,
}: {
  labelId: string;
  controls: string | undefined;
  aktiveId: string | undefined;
  offen: boolean;
  theme: ThemeId;
  mode: ModeId;
  onTaste: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onKlick: () => void;
  onWeg: (event: FocusEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      role="combobox"
      aria-labelledby={labelId}
      aria-haspopup="listbox"
      aria-expanded={offen}
      aria-controls={controls}
      aria-activedescendant={aktiveId}
      className="nav-theme-knopf"
      onKeyDown={onTaste}
      // Die Leertaste wählt schon beim Drücken; löste ein Browser beim Loslassen noch einen Klick aus, ginge die Liste
      // gleich wieder zu
      onKeyUp={(event) => {
        if (event.key === " ") event.preventDefault();
      }}
      onClick={(event) => {
        // Safari fokussiert Knöpfe beim Klick nicht; ohne Fokus erreichten Tasten und Blur die offene Liste nicht
        event.currentTarget.focus();
        onKlick();
      }}
      onBlur={onWeg}
    >
      <span className="farbschema-muster" data-farbe={theme} aria-hidden="true" />
      <span className="nav-theme-wert">{farbschemaText(theme, mode)}</span>
      <Icon name="chevrons" size={14} />
    </button>
  );
}

const farbInhalt = (eintrag: OptionsEintrag) => (
  <span className="farbschema-eintrag">
    <span className="farbschema-muster" data-farbe={eintrag.key} aria-hidden="true" />
    {eintrag.label}
  </span>
);

const modusInhalt = (eintrag: OptionsEintrag) => (
  <span className="farbschema-eintrag">
    <Icon name={MODUS_SYMBOL[eintrag.key as ModeId]} size={16} />
    {eintrag.label}
  </span>
);

/** Eine Spalte: Überschrift und ihre Liste, die nach der Überschrift heißt, mit den Zeilen der Optionsliste */
function FarbschemaSpalte({
  id,
  titel,
  eintraege,
  inhalt,
  aktiv,
  onWaehle,
  onUeberfahren,
}: {
  id: string;
  titel: string;
  eintraege: OptionsEintrag[];
  inhalt: (eintrag: OptionsEintrag) => ReactNode;
  aktiv: number;
  onWaehle: (zeile: number) => void;
  onUeberfahren: (zeile: number) => void;
}) {
  return (
    <div className="farbschema-spalte">
      <div id={`${id}-titel`} className="optionsliste-titel">
        {titel}
      </div>
      {/* Die Zeilen aus dem Kern (OptionsZeile); den Rahmen der Optionsliste braucht die Spalte nicht */}
      <div id={id} role="listbox" aria-labelledby={`${id}-titel`}>
        {eintraege.map((eintrag, zeile) => (
          <OptionsZeile
            key={eintrag.key}
            rowId={optionId(id, zeile)}
            eintrag={eintrag}
            aktiv={zeile === aktiv}
            haken
            inhalt={inhalt}
            onWaehle={() => onWaehle(zeile)}
            onUeberfahren={zeile !== aktiv ? () => onUeberfahren(zeile) : undefined}
          />
        ))}
      </div>
    </div>
  );
}
