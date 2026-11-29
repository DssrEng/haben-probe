import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { farbschemaText, type Spalte, spaltenTaste, sprungInSpalten } from "../lib/farbschema.ts";
import { auswahlTaste, type Getippt, tipptNoch, weiterTippen } from "../lib/optionsliste.ts";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  geraetDunkel,
  MODES,
  type ModeId,
  readMode,
  readTheme,
  saveMode,
  saveTheme,
  subscribeGeraet,
  subscribeTheme,
  THEMES,
  type ThemeId,
  zeigeProbe,
} from "../lib/theme.ts";
import { useKlickDaneben } from "./Auswahl.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { type OptionsEintrag, OptionsZeile, optionId, useOptionsliste, zeilenVon } from "./Optionsliste.tsx";

/** Zeigt die Probe beider Spalten; ohne Probe wieder die gespeicherte Wahl */
function probeZeigen({ theme, mode }: { theme: ThemeId | null; mode: ModeId | null }) {
  zeigeProbe(theme === null && mode === null ? null : { theme: theme ?? readTheme(), mode: mode ?? readMode() });
}

/** So lange ruht die Maus auf einer Zeile, bevor die Probe sie zeigt */
const MAUS_VERWEILEN_MS = 150;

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
  const dunkel = useSyncExternalStore(subscribeGeraet, geraetDunkel, () => false);
  const id = useId();
  const ids = { label: `${id}-label`, farbe: `${id}-farbe`, modus: `${id}-modus` };
  const huelle = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLDivElement>(null);

  const farben: OptionsEintrag[] = THEMES.map((t) => ({ key: t.id, label: t.label, gewaehlt: t.id === theme }));
  const modi: OptionsEintrag[] = MODES.map((m) => ({
    key: m.id,
    label: m.label,
    gewaehlt: m.id === mode,
    ...(m.id === "system" ? { beschreibung: dunkel ? "Gerät gerade dunkel" : "Gerät gerade hell" } : {}),
  }));
  const gewaehlt = [farben.findIndex((e) => e.gewaehlt), modi.findIndex((e) => e.gewaehlt)] as const;

  const { proben, alsMaus } = useProbe();

  const farbe = useOptionsliste({
    zeilen: zeilenVon(farben),
    gewaehlt: gewaehlt[0],
    bleibtOffen: true,
    onWaehle: (key) => key !== theme && saveTheme(key as ThemeId),
    onProbe: (key) => proben({ theme: key as ThemeId | null }),
  });
  const modus = useOptionsliste({
    zeilen: zeilenVon(modi),
    gewaehlt: gewaehlt[1],
    bleibtOffen: true,
    onWaehle: (key) => key !== mode && saveMode(key as ModeId),
    onProbe: (key) => proben({ mode: key as ModeId | null }),
  });
  const listen = [farbe, modus] as const;
  // Offen ist die Liste, solange eine Spalte offen ist; die offene ist die aktive
  const offen = farbe.offen || modus.offen;
  const spalte: Spalte = modus.offen ? 1 : 0;

  function schliessen() {
    farbe.schritt({ typ: "abbrechen" });
    modus.schritt({ typ: "abbrechen" });
  }

  /** In die andere Spalte, auf `zeile` oder den gewählten Eintrag dort */
  function wechsle(ziel: Spalte, zeile?: number) {
    listen[ziel === 0 ? 1 : 0].schritt({ typ: "abbrechen" });
    const nach = listen[ziel];
    if (nach.offen) {
      if (zeile !== undefined) nach.schritt({ typ: "bewegen", zeile });
    } else nach.schritt({ typ: "oeffnen", zeile: zeile ?? Math.max(gewaehlt[ziel], 0) });
  }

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

  return (
    <div ref={huelle} className="nav-theme">
      {/* Kein <label>: Es reichte den Klick an den Knopf weiter und öffnete die Liste; wie bei <select> fokussiert es nur */}
      <span id={ids.label} className="nav-theme-label" onClick={() => huelle.current?.querySelector("button")?.focus()}>
        Darstellung
      </span>
      <button
        type="button"
        role="combobox"
        aria-labelledby={ids.label}
        aria-haspopup="listbox"
        aria-expanded={offen}
        aria-controls={offen ? `${ids.farbe} ${ids.modus}` : undefined}
        aria-activedescendant={aktiveId}
        className="nav-theme-knopf"
        onKeyDown={onKeyDown}
        onClick={(event) => {
          // Safari fokussiert Knöpfe beim Klick nicht; ohne Fokus erreichten Tasten und Blur die offene Liste nicht
          event.currentTarget.focus();
          if (offen) schliessen();
          else farbe.schritt({ typ: "oeffnen", zeile: Math.max(gewaehlt[0], 0) });
        }}
        onBlur={(event) => {
          if (huelle.current?.contains(event.relatedTarget as Node | null)) return;
          if (offen) schliessen();
        }}
      >
        <span className="farbschema-muster" data-farbe={theme} aria-hidden="true" />
        <span className="nav-theme-wert">{farbschemaText(theme, mode)}</span>
        <Icon name="chevrons" size={14} />
      </button>
      {offen && (
        // Ein Klick in die Liste nimmt dem Knopf nicht den Fokus, sonst schlösse sie vor dem Klick
        <div
          ref={liste}
          className="farbschema-liste nav-ton optionsliste-mit-haken"
          style={lage}
          onMouseDown={(event) => event.preventDefault()}
          // Verlässt die Maus die Liste, endet ihre Probe: Was dann zu sehen ist, ist die Wahl
          onMouseLeave={() => {
            if (listen[spalte].offen) listen[spalte].schritt({ typ: "bewegen", zeile: Math.max(gewaehlt[spalte], 0) });
          }}
        >
          <FarbschemaSpalte id={ids.farbe} titel="Farbe" eintraege={farben} inhalt={farbInhalt} {...spalteProps(0)} />
          <FarbschemaSpalte id={ids.modus} titel="Modus" eintraege={modi} inhalt={modusInhalt} {...spalteProps(1)} />
        </div>
      )}
    </div>
  );
}

/**
 * Probe je Spalte: aktiv ist immer nur eine, die andere zeigt dabei ihren gespeicherten Wert. Die Maus probt erst nach
 * kurzem Verweilen (`alsMaus`): Wer nur über Zeilen streift, soll die Seite nicht flackern sehen. Pfeiltasten proben sofort.
 */
function useProbe() {
  const probe = useRef<{ theme: ThemeId | null; mode: ModeId | null }>({ theme: null, mode: null });
  const vonMaus = useRef(false);
  const mausTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const proben = (teil: Partial<typeof probe.current>) => {
    probe.current = { ...probe.current, ...teil };
    clearTimeout(mausTimer.current);
    if (vonMaus.current && Object.values(teil).some((wert) => wert !== null))
      mausTimer.current = setTimeout(() => probeZeigen(probe.current), MAUS_VERWEILEN_MS);
    else probeZeigen(probe.current);
  };
  // Wechselt das Gerät zwischen hell und dunkel, zeigt das Skript im <head> die gespeicherte Wahl; eine Probe gilt weiter
  useEffect(
    () =>
      subscribeGeraet(() => {
        if (probe.current.theme !== null || probe.current.mode !== null) probeZeigen(probe.current);
      }),
    [],
  );
  // Verschwindet das Feld mit offener Liste (Navigation zu), bleibt keine Probe stehen
  useEffect(
    () => () => {
      clearTimeout(mausTimer.current);
      if (probe.current.theme !== null || probe.current.mode !== null) zeigeProbe(null);
    },
    [],
  );

  /** Was `schritt` in `aktion` an Probe meldet, kommt von der Maus */
  const alsMaus = (aktion: () => void) => {
    vonMaus.current = true;
    try {
      aktion();
    } finally {
      vonMaus.current = false;
    }
  };
  return { proben, alsMaus };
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

/** Tasten auf dem Knopf: Pfeil links und rechts wechseln die Spalte, alles andere wie in `Auswahl` in der aktiven Spalte */
function useFarbschemaTasten({
  listen,
  offen,
  spalte,
  gewaehlt,
  spalten,
  wechsle,
  schliessen,
}: {
  listen: readonly [ReturnType<typeof useOptionsliste>, ReturnType<typeof useOptionsliste>];
  offen: boolean;
  spalte: Spalte;
  gewaehlt: readonly [number, number];
  spalten: readonly [OptionsEintrag[], OptionsEintrag[]];
  wechsle: (ziel: Spalte, zeile?: number) => void;
  schliessen: () => void;
}) {
  const getippt = useRef<Getippt>({ text: "", zeit: 0 });

  function springe(zeichen: string) {
    getippt.current = weiterTippen(getippt.current, zeichen, Date.now());
    const aktiv = offen ? { spalte, zeile: listen[spalte].aktiv } : { spalte: 0 as const, zeile: gewaehlt[0] };
    const ziel = sprungInSpalten([spalten[0].map((e) => e.label), spalten[1].map((e) => e.label)], aktiv, getippt.current.text);
    if (!ziel) return;
    if (!offen) listen[ziel.spalte].schritt({ typ: "oeffnen", zeile: ziel.zeile });
    else if (ziel.spalte !== spalte) wechsle(ziel.spalte, ziel.zeile);
    else listen[spalte].schritt({ typ: "bewegen", zeile: ziel.zeile });
  }

  return function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing) return;
    const mod = { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey };
    const ziel = spaltenTaste(event.key, mod, offen);
    if (ziel !== null) {
      event.preventDefault();
      getippt.current = { text: "", zeit: 0 };
      if (ziel !== spalte) wechsle(ziel);
      return;
    }
    const liste = listen[spalte];
    const taste = auswahlTaste(event.key, mod, {
      offen,
      aktiv: liste.aktiv,
      anzahl: spalten[spalte].length,
      gewaehlt: gewaehlt[spalte],
      tippt: tipptNoch(getippt.current, Date.now()),
    });
    if (!taste) return;
    if (taste.prevent) event.preventDefault();
    if (taste.stop) event.stopPropagation();
    if (taste.aktion !== "tippen") getippt.current = { text: "", zeit: 0 };
    switch (taste.aktion) {
      case "oeffnen":
      case "bewegen":
        return liste.schritt({ typ: taste.aktion, zeile: taste.zeile });
      case "waehlen":
        return liste.schritt({ typ: "waehlen", zeile: liste.aktiv, schliessen: taste.schliessen });
      case "abbrechen":
        return schliessen();
      case "tippen":
        return springe(taste.zeichen);
    }
  };
}

/**
 * Wo die Liste steht: am Desktop rechts neben der Navigation (oder neben dem Menü der eingeklappten Leiste), unten
 * bündig mit dem Knopf und `position: fixed`, weil die Navigation rollt und überstehenden Inhalt abschneidet. Das Feld
 * zeichnet seinen Ring offen nach innen (styles.css), damit seine sichtbare Unterkante die der Liste ist. Am Handy (bis
 * 860px, styles.css) steht sie im Fluss unter dem Knopf; dann `undefined`.
 */
function useSchwebeLage(huelle: RefObject<HTMLDivElement | null>, liste: RefObject<HTMLDivElement | null>, offen: boolean): CSSProperties | undefined {
  const [lage, setLage] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!offen) return;
    const messen = () => {
      const knopf = huelle.current?.querySelector("button");
      const rand = huelle.current?.closest(".nav-flyout, .nav");
      if (!knopf || !rand || window.matchMedia("(max-width: 860px)").matches) return setLage(undefined);
      const unten = knopf.getBoundingClientRect().bottom;
      const naechste = {
        left: Math.round(rand.getBoundingClientRect().right + 4),
        bottom: Math.max(8, Math.round(window.innerHeight - unten)),
        // Oben endet die Liste am Fensterrand, auch wenn der Knopf hoch steht (Menü der eingeklappten Leiste)
        maxHeight: Math.max(160, Math.round(unten - 8)),
      };
      setLage((bisher) => (bisher?.left === naechste.left && bisher.bottom === naechste.bottom && bisher.maxHeight === naechste.maxHeight ? bisher : naechste));
    };
    messen();
    // Im Fluss unter dem Knopf, am Handy: die Liste ins Bild holen, der Fokus bleibt am Knopf
    if (window.matchMedia("(max-width: 860px)").matches) liste.current?.scrollIntoView({ block: "nearest" });
    const beimRollen = (event: Event) => {
      if (!liste.current?.contains(event.target as Node)) messen();
    };
    window.addEventListener("scroll", beimRollen, { capture: true, passive: true });
    window.addEventListener("resize", messen);
    return () => {
      window.removeEventListener("scroll", beimRollen, { capture: true });
      window.removeEventListener("resize", messen);
    };
  }, [offen, huelle, liste]);
  return lage;
}
