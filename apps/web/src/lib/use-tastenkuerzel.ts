import { useEffect, useRef } from "react";
import { INPUT_SELECTOR, isDialogOpen } from "../components/ConfirmDialog.tsx";
import { type KuerzelGruppe, meldeKuerzelAn, treffer } from "./tastenkuerzel.ts";

/** Was eine Taste auslöst. `false` heißt: hier nichts zu tun (kein nächster Umsatz), die Taste behält ihre übliche Wirkung. */
export type KuerzelAktion = (event: KeyboardEvent) => unknown;

/** Je Kürzel der Gruppe eine Aktion; Kürzel mit `selbst` wertet das Bauteil aus */
export type KuerzelAktionen<G extends KuerzelGruppe> = {
  [Name in keyof G["kuerzel"] as G["kuerzel"][Name] extends { selbst: true } ? never : Name]: KuerzelAktion;
};

interface Optionen {
  /** Nur dann wirken die Kürzel und stehen in der Übersicht, etwa nicht bei einem gesperrten Beleg */
  aktiv?: boolean;
  /** Vor allen Bauteilen der Seite auswerten (Suche) */
  capture?: boolean;
}

/**
 * Der eine Weg zu einem Tastenkürzel (DESIGN.md, Tastenkürzel): hängt die Aktionen an die Tasten der Gruppe aus
 * `lib/tastenkuerzel.ts` und meldet die Gruppe bei der Übersicht an, solange das Bauteil auf der Seite steht. So zeigt
 * die Übersicht genau das, was hier wirkt. Eingabefelder, offene Dialoge und Menüs prüft `treffer`.
 */
export function useTastenkuerzel<G extends KuerzelGruppe>(gruppe: G, aktionen: KuerzelAktionen<G>, { aktiv = true, capture = false }: Optionen = {}): void {
  const aktuell = useRef<Record<string, KuerzelAktion | undefined>>(aktionen);
  useEffect(() => {
    aktuell.current = aktionen;
  });

  useEffect(() => {
    if (!aktiv) return;
    const abmelden = meldeKuerzelAn(gruppe);
    function onKey(event: KeyboardEvent) {
      // defaultPrevented: Ein Bauteil hat die Taste schon verbraucht, etwa Esc ein Menü geschlossen
      if (event.defaultPrevented) return;
      const ziel = event.target instanceof Element ? event.target : null;
      const name = treffer(gruppe, event, {
        imFeld: !!ziel?.closest(INPUT_SELECTOR),
        imDialog: isDialogOpen(),
        imMenue: !!ziel?.closest('[role="menu"]'),
      });
      if (name && aktuell.current[name]?.(event) !== false) event.preventDefault();
    }
    window.addEventListener("keydown", onKey, capture);
    return () => {
      window.removeEventListener("keydown", onKey, capture);
      abmelden();
    };
  }, [gruppe, aktiv, capture]);
}
