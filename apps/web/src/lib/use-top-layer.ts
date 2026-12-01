import { useId, useLayoutEffect, useRef } from "react";
import { alignsEnd, fallbackPosition } from "./option-list-position.ts";

/** Die Liste legt sich per CSS an das Feld (Anchor Positioning mit Ausweichen, styles.css); fehlt das, misst `fallbackPosition` */
const anchorPositioning = () => typeof CSS !== "undefined" && CSS.supports("anchor-name: --a") && CSS.supports("position-try-fallbacks: flip-block");

/**
 * Die offene Liste als Popover in der obersten Ebene (`popover="manual"`): Kein rollender Vorfahr schneidet sie ab, auch
 * nicht das Formular eines Dialogs, und sie liegt über dem Dialog selbst. Im DOM bleibt sie, wo sie ist, im Feld: Klick
 * daneben, Blur und `aria-controls` sehen sie dort, Schrift und Farben erbt sie vom Feld. Das Feld ist ihr Elternelement;
 * sein Steuerelement (`role="combobox"`) bekommt einen eigenen `anchor-name`. Ohne Anchor Positioning legt die Messung sie
 * am Fenster an das Feld, neu beim Rollen und wenn sich das Fenster ändert.
 *
 * Ist das Feld ganz aus dem Bild gerollt, auch nur aus dem rollenden Formular eines Dialogs, ist die Liste unsichtbar, bis
 * es zurückkommt; sonst stünde sie ohne Feld über Titel oder Knopfzeile. Das misst ein IntersectionObserver, der das
 * Abschneiden durch rollende Vorfahren mitrechnet. `position-visibility: anchors-visible` leistet das im Top-Layer nicht
 * (Chrome 159 lässt die Liste stehen).
 */
export function useTopLayer() {
  const ref = useRef<HTMLDivElement>(null);
  const anchor = `--option-list-${useId().replace(/[^\w-]/g, "")}`;
  useLayoutEffect(() => {
    const popup = ref.current;
    const field = popup?.parentElement;
    if (!popup || !field) return;
    const control = field.querySelector<HTMLElement>(':scope > [role="combobox"]') ?? field;
    const anchored = anchorPositioning();
    if (anchored) {
      control.style.setProperty("anchor-name", anchor);
      popup.style.setProperty("position-anchor", anchor);
    }
    // React zeichnet Effekte im Entwicklungsmodus zweimal; ein zweites showPopover() würfe
    if (!popup.matches(":popover-open")) popup.showPopover();
    const inView = new IntersectionObserver(([entry]) => {
      popup.style.visibility = entry?.isIntersecting === false ? "hidden" : "";
    });
    inView.observe(control);
    const measure = () => (anchored ? alignAnchored(popup, field) : placeFallback(popup, field));
    // Rollt die Liste selbst, bleibt die Lage; nur Rollen um sie herum verschiebt das Feld. Mit Anchor Positioning folgt
    // die Liste von selbst, nur die Seite wird beim Ändern des Fensters neu bestimmt
    const onScroll = (event: Event) => {
      if (!popup.contains(event.target as Node)) measure();
    };
    measure();
    if (!anchored) window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", measure);
    return () => {
      inView.disconnect();
      control.style.removeProperty("anchor-name");
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", measure);
    };
  }, [anchor]);
  return ref;
}

/** Mit Anchor Positioning: nur die Seite (`alignsEnd`), oben oder unten wählt das CSS */
function alignAnchored(popup: HTMLElement, field: HTMLElement) {
  delete popup.dataset.align;
  if (alignsEnd(field.getBoundingClientRect(), popup.offsetWidth, document.documentElement.clientWidth)) popup.dataset.align = "end";
}

/** Ohne Anchor Positioning: Lage am Fenster aus `fallbackPosition`, direkt am Element, ohne neues Rendern */
function placeFallback(popup: HTMLElement, field: HTMLElement) {
  // Die Obergrenze aus dem CSS (etwa 70dvh) ändert sich mit dem Fenster, beim Drehen des Handys: ohne die gemessene Höhe
  // am Element lesen, gleich danach steht die neue dort, ohne dass der Browser dazwischen zeichnet
  popup.style.maxHeight = "";
  const maxAllowed = Number.parseFloat(getComputedStyle(popup).maxHeight) || Number.POSITIVE_INFINITY;
  const rect = field.getBoundingClientRect();
  popup.style.width = `${rect.width}px`;
  // Die Liste rollt in sich; ihr ganzer Inhalt ist die Summe der Teile (Liste, Hinweise, Fußzeile) und der Rahmen
  const height = [...popup.children].reduce((sum, child) => sum + child.scrollHeight, popup.offsetHeight - popup.clientHeight);
  const next = fallbackPosition({
    field: rect,
    viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
    height,
    maxAllowed,
    width: popup.offsetWidth,
  });
  Object.assign(popup.style, {
    top: next.top === null ? "auto" : `${next.top}px`,
    bottom: next.bottom === null ? "auto" : `${next.bottom}px`,
    left: `${next.left}px`,
    maxHeight: `${next.maxHeight}px`,
  });
}
