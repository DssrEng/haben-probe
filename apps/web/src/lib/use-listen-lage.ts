import { useLayoutEffect, useRef, useState } from "react";
import { senkrecht, waagerecht } from "./optionsliste-lage.ts";

/** Lage des Popovers am Feld: nach oben oder unten, wie hoch, wie weit nach links verschoben */
export type Lage = { oben: boolean; maxHeight: number; links: number };

/**
 * Sichtbarer Bereich: das Fenster ohne Seitenkopf und Aktionsleiste (`scroll-padding` an `html`, styles.css), enger, wo ein
 * Vorfahr rollt und die Liste abschneidet, etwa die Spalte Gestaltung der Vorschau. Dialoge mit eigener Lage: #2222
 */
function sichtbarerBereich(feld: HTMLElement) {
  const html = getComputedStyle(document.documentElement);
  const frei = { oben: Number.parseFloat(html.scrollPaddingTop) || 0, unten: window.innerHeight - (Number.parseFloat(html.scrollPaddingBottom) || 0) };
  for (let vorfahr = feld.parentElement; vorfahr && vorfahr !== document.body; vorfahr = vorfahr.parentElement) {
    const kante = /auto|scroll/.test(getComputedStyle(vorfahr).overflowY) ? vorfahr.getBoundingClientRect() : null;
    if (kante) Object.assign(frei, { oben: Math.max(frei.oben, kante.top), unten: Math.min(frei.unten, kante.bottom) });
  }
  return frei;
}

function messeLage(popup: HTMLElement, feld: HTMLElement): Lage {
  // Die Obergrenze aus dem CSS (etwa 70dvh) ändert sich mit dem Fenster, beim Drehen des Handys: ohne die gemessene Höhe
  // am Element lesen, gleich danach steht sie wieder dort, ohne dass der Browser dazwischen zeichnet
  const gemessen = popup.style.maxHeight;
  popup.style.maxHeight = "";
  const hoechstens = Number.parseFloat(getComputedStyle(popup).maxHeight) || Number.POSITIVE_INFINITY;
  popup.style.maxHeight = gemessen;
  const rand = feld.getBoundingClientRect();
  return {
    ...senkrecht({ feldOben: rand.top, feldUnten: rand.bottom, frei: sichtbarerBereich(feld), inhalt: popup.scrollHeight, hoechstens }),
    // offsetWidth ist die Breite ohne die Verschiebung von eben; clientWidth von html ohne Scrollleiste
    links: waagerecht({ feldLinks: rand.left, feldRechts: rand.right, breite: popup.offsetWidth, fenster: document.documentElement.clientWidth }),
  };
}

const gleich = (a: Lage | null, b: Lage) => a?.oben === b.oben && a.maxHeight === b.maxHeight && a.links === b.links;

/**
 * Die Lage des offenen Popovers einer Optionsliste, gemessen am Elternelement (dem Feld), vor dem ersten Bild und neu,
 * wenn die Seite rollt, das Fenster die Größe oder die Liste ihre Breite ändert. `aktiv` ist false im Blatt am Handy: Dort
 * misst nichts.
 */
export function useListenLage(aktiv: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [lage, setLage] = useState<Lage | null>(null);
  useLayoutEffect(() => {
    const popup = ref.current;
    const feld = popup?.parentElement;
    if (!aktiv || !popup || !feld) return;
    const messen = () => {
      const naechste = messeLage(popup, feld);
      setLage((bisher) => (gleich(bisher, naechste) ? bisher : naechste));
    };
    messen();
    // Höchstens einmal je Bild messen: Rollen meldet viele Ereignisse, jede Messung erzwingt Layout
    let bild = 0;
    const spaeter = () => {
      if (!bild)
        bild = requestAnimationFrame(() => {
          bild = 0;
          messen();
        });
    };
    // Rollt die Liste selbst, bleibt die Lage; nur Rollen um sie herum verschiebt das Feld
    const beimRollen = (event: Event) => {
      if (!popup.contains(event.target as Node)) spaeter();
    };
    window.addEventListener("scroll", beimRollen, { capture: true, passive: true });
    window.addEventListener("resize", spaeter);
    // Wird die offene Liste breiter, etwa mit längeren Treffern, rückt sie neu ein; die eigene Höhe zählt nicht
    let breite = popup.offsetWidth;
    const groesse = new ResizeObserver(() => {
      if (popup.offsetWidth === breite) return;
      breite = popup.offsetWidth;
      spaeter();
    });
    groesse.observe(popup);
    return () => {
      groesse.disconnect();
      cancelAnimationFrame(bild);
      window.removeEventListener("scroll", beimRollen, { capture: true });
      window.removeEventListener("resize", spaeter);
    };
  }, [aktiv]);
  return { ref, lage };
}
