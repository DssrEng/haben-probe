import { useLayoutEffect, useRef, useState } from "react";
import { horizontalShift, verticalPlacement } from "./popover-position.ts";

/** Position des Popovers am Feld: nach oben oder unten, wie hoch, wie weit nach links verschoben */
export type Position = { above: boolean; maxHeight: number; left: number };

/**
 * Sichtbarer Bereich: das Fenster ohne Seitenkopf und Aktionsleiste (`scroll-padding` an `html`, styles.css), enger, wo ein
 * Vorfahr rollt und die Liste abschneidet, etwa die Spalte Gestaltung der Vorschau. Dialoge mit eigener Position: #2222
 */
function visibleArea(field: HTMLElement) {
  const html = getComputedStyle(document.documentElement);
  const free = { top: Number.parseFloat(html.scrollPaddingTop) || 0, bottom: window.innerHeight - (Number.parseFloat(html.scrollPaddingBottom) || 0) };
  for (let ancestor = field.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
    const edge = /auto|scroll/.test(getComputedStyle(ancestor).overflowY) ? ancestor.getBoundingClientRect() : null;
    if (edge) Object.assign(free, { top: Math.max(free.top, edge.top), bottom: Math.min(free.bottom, edge.bottom) });
  }
  return free;
}

function measurePosition(popup: HTMLElement, field: HTMLElement): Position {
  // Die Obergrenze aus dem CSS (etwa 70dvh) ändert sich mit dem Fenster, beim Drehen des Handys: ohne die gemessene Höhe
  // am Element lesen, gleich danach steht sie wieder dort, ohne dass der Browser dazwischen zeichnet
  const measured = popup.style.maxHeight;
  popup.style.maxHeight = "";
  const maxAllowed = Number.parseFloat(getComputedStyle(popup).maxHeight) || Number.POSITIVE_INFINITY;
  popup.style.maxHeight = measured;
  const rect = field.getBoundingClientRect();
  return {
    ...verticalPlacement({ fieldTop: rect.top, fieldBottom: rect.bottom, free: visibleArea(field), content: popup.scrollHeight, maxAllowed }),
    // offsetWidth ist die Breite ohne die Verschiebung von eben; clientWidth von html ohne Scrollleiste
    left: horizontalShift({ fieldLeft: rect.left, fieldRight: rect.right, width: popup.offsetWidth, viewport: document.documentElement.clientWidth }),
  };
}

const samePosition = (a: Position | null, b: Position) => a?.above === b.above && a.maxHeight === b.maxHeight && a.left === b.left;

/**
 * Die Position des offenen Popovers einer Optionsliste, gemessen am Elternelement (dem Feld), vor dem ersten Bild und neu,
 * wenn die Seite rollt, das Fenster die Größe oder die Liste ihre Breite ändert. `active` ist false im Blatt am Handy: Dort
 * misst nichts.
 */
export function usePopoverPosition(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<Position | null>(null);
  useLayoutEffect(() => {
    const popup = ref.current;
    const field = popup?.parentElement;
    if (!active || !popup || !field) return;
    const measure = () => {
      const next = measurePosition(popup, field);
      setPosition((prev) => (samePosition(prev, next) ? prev : next));
    };
    measure();
    // Höchstens einmal je Bild messen: Rollen meldet viele Ereignisse, jede Messung erzwingt Layout
    let frame = 0;
    const later = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
    };
    // Rollt die Liste selbst, bleibt die Position; nur Rollen um sie herum verschiebt das Feld
    const onScroll = (event: Event) => {
      if (!popup.contains(event.target as Node)) later();
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", later);
    // Wird die offene Liste breiter, etwa mit längeren Treffern, rückt sie neu ein; die eigene Höhe zählt nicht
    let width = popup.offsetWidth;
    const resizeObserver = new ResizeObserver(() => {
      if (popup.offsetWidth === width) return;
      width = popup.offsetWidth;
      later();
    });
    resizeObserver.observe(popup);
    return () => {
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", later);
    };
  }, [active]);
  return { ref, position };
}
