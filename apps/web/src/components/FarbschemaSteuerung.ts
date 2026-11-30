import { type CSSProperties, type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Probe, probeSteuerung, type Spalte, spaltenTaste, sprungInSpalten } from "../lib/farbschema.ts";
import { auswahlTaste, type Getippt, tipptNoch, weiterTippen } from "../lib/optionsliste.ts";
import { geraetDunkel, MODES, type ModeId, readMode, readTheme, saveMode, saveTheme, subscribeGeraet, THEMES, type ThemeId, zeigeProbe } from "../lib/theme.ts";
import { type OptionsEintrag, useOptionsliste, zeilenVon } from "./Optionsliste.tsx";

/** Steuerung der Farbschema-Auswahl (ThemePicker.tsx): Spalten, Probe, Tasten und Lage der Liste */

/**
 * Zustand beider Spalten: Einträge, je eine Optionsliste (`useOptionsliste`) mit Probe, welche Spalte aktiv ist, Wechsel
 * und Schließen. Offen ist die Liste, solange eine Spalte offen ist; die offene ist die aktive.
 */
export function useFarbschemaSpalten(theme: ThemeId, mode: ModeId) {
  const dunkel = useSyncExternalStore(subscribeGeraet, geraetDunkel, () => false);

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

  return { farben, modi, gewaehlt, listen, offen, spalte, schliessen, wechsle, alsMaus };
}

/** Zeigt die Probe beider Spalten; ohne Probe wieder die gespeicherte Wahl */
function probeZeigen(probe: Probe | null) {
  zeigeProbe(probe && { theme: probe.theme ?? readTheme(), mode: probe.mode ?? readMode() });
}

/**
 * Probe je Spalte (`probeSteuerung`): aktiv ist immer nur eine, die andere zeigt dabei ihren gespeicherten Wert. Was
 * `schritt` in `alsMaus` an Probe meldet, kommt von der Maus und wartet aufs Verweilen. Nach einem Wechsel des Geräts
 * oder in einem anderen Tab zeigt das Skript im <head> die gespeicherte Wahl; die sichtbare Probe kommt danach zurück.
 */
function useProbe() {
  const steuerung = useRef<ReturnType<typeof probeSteuerung> | null>(null);
  steuerung.current ??= probeSteuerung(probeZeigen);
  const vonMaus = useRef(false);
  useEffect(() => {
    const erneut = () => steuerung.current?.erneut();
    const aufhoeren = subscribeGeraet(erneut);
    window.addEventListener("storage", erneut);
    return () => {
      aufhoeren();
      window.removeEventListener("storage", erneut);
      // Verschwindet das Feld mit offener Liste (Navigation zu), bleibt keine Probe stehen
      steuerung.current?.beenden();
    };
  }, []);
  const proben = (teil: Partial<Probe>) => steuerung.current?.proben(teil, vonMaus.current);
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

/** Tasten auf dem Knopf: Pfeil links und rechts wechseln die Spalte, alles andere wie in `Auswahl` in der aktiven Spalte */
export function useFarbschemaTasten({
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
export function useSchwebeLage(huelle: RefObject<HTMLDivElement | null>, liste: RefObject<HTMLDivElement | null>, offen: boolean): CSSProperties | undefined {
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
