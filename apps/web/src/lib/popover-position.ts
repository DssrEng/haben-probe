/**
 * Wo die aufgeklappte Liste (`components/OptionList.tsx`) steht, ohne DOM: am Desktop als Popover am Feld, am Handy als
 * Blatt von unten über der Bildschirmtastatur. Die Komponente misst, diese Funktionen rechnen.
 */

/** Unter diese Höhe wird das Popover nicht gekürzt, auch wenn es dann über den Rand reicht */
export const MIN_HEIGHT = 160;

/** Abstand des Popovers zum Feld und zum Rand des Fensters */
export const GAP = 4;
export const MARGIN = 8;

export interface VerticalPlacement {
  /** Nach oben aufklappen */
  above: boolean;
  maxHeight: number;
}

/**
 * Unter das Feld, solange dort Platz ist, sonst nach oben, wenn dort mehr ist; die Höhe endet am Rand des sichtbaren
 * Bereichs. `free` ist der Bereich zwischen Seitenkopf und Aktionsleiste, enger am Rand eines rollenden Vorfahren.
 */
export function verticalPlacement({
  fieldTop,
  fieldBottom,
  free,
  content,
  maxAllowed,
}: {
  fieldTop: number;
  fieldBottom: number;
  free: { top: number; bottom: number };
  /** Höhe des ganzen Inhalts (scrollHeight) */
  content: number;
  /** Obergrenze aus dem CSS */
  maxAllowed: number;
}): VerticalPlacement {
  const below = free.bottom - fieldBottom - GAP;
  const above = fieldTop - free.top - GAP;
  const upward = Math.min(content, maxAllowed) > below && above > below;
  return { above: upward, maxHeight: Math.min(maxAllowed, Math.max(Math.floor(upward ? above : below), MIN_HEIGHT)) };
}

/**
 * Wie weit das Popover horizontal vom linken Rand des Felds abrückt (px, negativ nach links). Es beginnt bündig links
 * am Feld; passt es rechts nicht ins Fenster, endet es bündig rechts am Feld, ist es breiter als das Feld, ragt es also
 * nach links. Passt es auch so nicht, rückt es an den linken Rand des Fensters.
 */
export function horizontalShift({
  fieldLeft,
  fieldRight,
  width,
  viewport,
}: {
  fieldLeft: number;
  fieldRight: number;
  width: number;
  viewport: number;
}): number {
  if (fieldLeft + width <= viewport - MARGIN) return 0;
  if (fieldRight - width >= MARGIN) return fieldRight - width - fieldLeft;
  return Math.min(0, MARGIN - fieldLeft);
}

export interface SheetInset {
  /** Abstand des Blatts vom unteren Rand des Layouts: so hoch wie die Bildschirmtastatur */
  bottom: number;
  /** Sichtbare Höhe über der Tastatur */
  height: number;
}

/**
 * Das Blatt endet über der Bildschirmtastatur. Safari am iPhone und Chrome unter Android legen sie über die Seite, das
 * Layout behält seine Höhe; was frei bleibt, nennt `visualViewport` (Höhe und Versatz nach oben, wenn der Browser die
 * Ansicht verschoben hat). Ohne Tastatur ist der Abstand 0.
 */
export function sheetInset({ windowHeight, visibleHeight, visibleTop }: { windowHeight: number; visibleHeight: number; visibleTop: number }): SheetInset {
  return { bottom: Math.max(0, Math.round(windowHeight - visibleHeight - visibleTop)), height: Math.round(visibleHeight) };
}
