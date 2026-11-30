import { createContext, type ReactNode, type RefObject, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { blattRand } from "../lib/optionsliste-lage.ts";
import { useSwipeToClose } from "../lib/use-swipe-to-close.ts";
import { SheetGrip } from "./SheetGrip.tsx";

/** Bis zu dieser Breite ist die aufgeklappte Liste ein Blatt von unten, wie der ConfirmDialog (styles.css) */
export const BLATT_MEDIA = "(max-width: 640px)";

const abonnieren = (melden: () => void) => {
  const media = window.matchMedia(BLATT_MEDIA);
  media.addEventListener("change", melden);
  return () => media.removeEventListener("change", melden);
};

/** Ob Auswahl und Combobox ihre Liste als Blatt zeigen; auf dem Server und vor dem Laden nie */
export function useBlatt(): boolean {
  return useSyncExternalStore(
    abonnieren,
    () => window.matchMedia(BLATT_MEDIA).matches,
    () => false,
  );
}

/** Steht eine Optionsliste in einem Blatt, misst sie keine Lage am Feld */
export const ImBlatt = createContext(false);

/**
 * Name des Felds für Titel und Liste: `label`, sonst der Text des `<label>` aus `Field` (id `<id>-label`). Nur im Browser
 * und nur bei offener Liste aufrufen, denn er liest das Dokument.
 */
export function feldnameVon(id: string | undefined, label: string | undefined): string {
  return label ?? (id ? (document.getElementById(`${id}-label`)?.textContent ?? "") : "");
}

/**
 * Die Liste am Handy: ein modaler `<dialog>` von unten mit Griff, dem Feldnamen als Titel, darunter `kopf` (das Suchfeld
 * der Combobox) und die `Optionsliste` als `children`; ihre Aktionen stehen unten fest, nur die Einträge rollen. Eigener
 * Inhalt (Farbschema: Modus und Farbe) steht in `.optionsblatt-inhalt`, ein Knopf wie „Fertig“ in `fuss`; ohne `fuss`
 * steht dort „Schließen“ für Screenreader, sichtbar nur mit Fokus. Das Blatt
 * endet über der Bildschirmtastatur (`visualViewport`), die Seite dahinter rollt nicht mit (styles.css).
 *
 * Schließt mit Tipp daneben, Esc, Wischen an Griff oder Titel und, wo der Browser sie an den Dialog gibt (Chrome unter
 * Android), mit der Zurück-Geste; dann ruft es `onSchliessen`. Steht im DOM im Feld, damit Klick daneben und Blur des
 * Felds es als Teil des Felds sehen; der Top Layer hebt es über die Seite. Beim Öffnen bekommt `startFokus` den Fokus,
 * beim Schließen `zurueck` (das Feld).
 */
export function OptionsBlatt({
  id,
  titel,
  name,
  kopf,
  mitSuche = false,
  startFokus,
  zurueck,
  onSchliessen,
  fuss,
  className,
  children,
}: {
  id: string;
  titel: string;
  /** Name des Dialogs; ohne „<titel> wählen“ */
  name?: string;
  kopf?: ReactNode;
  /** Mit Suchfeld bleibt das Blatt gleich hoch, während die Treffer wechseln */
  mitSuche?: boolean;
  startFokus: RefObject<HTMLElement | null>;
  zurueck: RefObject<HTMLElement | null>;
  onSchliessen: () => void;
  /** Unten fest, etwa „Fertig“ für eine Wahl, die offen bleibt (Farbschema) */
  fuss?: ReactNode;
  /** `nav-ton` für ein Blatt, das aus der Navigation aufgeht (Farbschema), wie `.nav-flyout`; sonst im Ton der Fläche */
  className?: string;
  /** Die Optionsliste, oder eigener Inhalt in `.optionsblatt-inhalt`, der rollt */
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const swipe = useSwipeToClose(dialog, onSchliessen, BLATT_MEDIA);

  useLayoutEffect(() => {
    const blatt = dialog.current;
    if (!blatt) return;
    // Breite der Scrollleiste, bevor die Sperre sie wegnimmt (styles.css, wie DocumentPreview)
    const html = document.documentElement;
    html.style.setProperty("--page-scrollbar", `${window.innerWidth - html.clientWidth}px`);
    blatt.showModal();
    startFokus.current?.focus({ preventScroll: true });
    const feld = zurueck.current;
    return () => {
      // React räumt auf, bevor es den Dialog entfernt: Solange er modal ist, ist das Feld inert und nähme keinen Fokus
      blatt.close();
      // Das Feld bekommt den Fokus zurück, ohne dass die Seite dorthin springt
      if (feld?.isConnected) feld.focus({ preventScroll: true });
    };
  }, [startFokus, zurueck]);

  useTastaturRand(dialog);

  return (
    <dialog
      ref={dialog}
      id={id}
      className={["optionsblatt", mitSuche && "mit-suche", className].filter(Boolean).join(" ")}
      // Nicht der Feldname allein: Sonst fände die Suche nach dem Feld (getByLabel) bei offenem Blatt Feld und Blatt, wie bei
      // der Liste („… Einträge“). Der Titel zeigt den Feldnamen
      aria-label={name ?? `${titel} wählen`}
      onCancel={(event) => {
        // Esc und die Zurück-Geste: Das Blatt schließt über den Zustand des Felds, nicht von selbst
        event.preventDefault();
        onSchliessen();
      }}
      onClick={(event) => {
        // Ein Tipp auf die abgedunkelte Fläche trifft den Dialog selbst, nie seinen Inhalt
        if (event.target === event.currentTarget) onSchliessen();
      }}
    >
      <div className="optionsblatt-kopf">
        <SheetGrip {...swipe} />
        <h2 {...swipe}>{titel}</h2>
        {kopf}
      </div>
      <ImBlatt.Provider value={true}>{children}</ImBlatt.Provider>
      {fuss != null ? (
        <div className="optionsblatt-fuss">{fuss}</div>
      ) : (
        // Abdunklung und Griff erreicht ein Screenreader nicht, und Safari kennt keine Zurück-Geste: Ohne diesen Knopf
        // verließe man das Blatt dort nur mit einer Wahl. Sichtbar nur mit Fokus, der Entwurf hat keinen Knopf
        <button type="button" className="btn optionsblatt-schliessen" onClick={onSchliessen}>
          Schließen
        </button>
      )}
    </dialog>
  );
}

/** Setzt `--blatt-unten` und `--blatt-hoehe` am Blatt, solange es offen ist, und misst neu, wenn die Tastatur kommt oder geht */
function useTastaturRand(dialog: RefObject<HTMLDialogElement | null>) {
  // Vor dem ersten Bild, sonst springt das Blatt, wenn die Tastatur schon offen ist
  useLayoutEffect(() => {
    const blatt = dialog.current;
    const sicht = window.visualViewport;
    if (!blatt || !sicht) return;
    const messen = () => {
      const rand = blattRand({ fensterHoehe: window.innerHeight, sichtHoehe: sicht.height, sichtOben: sicht.offsetTop });
      blatt.style.setProperty("--blatt-unten", `${rand.unten}px`);
      blatt.style.setProperty("--blatt-hoehe", `${rand.hoehe}px`);
    };
    messen();
    sicht.addEventListener("resize", messen);
    sicht.addEventListener("scroll", messen);
    return () => {
      sicht.removeEventListener("resize", messen);
      sicht.removeEventListener("scroll", messen);
    };
  }, [dialog]);
}
