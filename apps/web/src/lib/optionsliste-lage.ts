/**
 * Wo die aufgeklappte Liste (`components/Optionsliste.tsx`) steht, ohne DOM: am Desktop als Popover am Feld, am Handy als
 * Blatt von unten über der Bildschirmtastatur. Die Komponente misst, diese Funktionen rechnen.
 */

/** Unter diese Höhe wird das Popover nicht gekürzt, auch wenn es dann über den Rand reicht */
export const MIN_HOEHE = 160;

/** Abstand des Popovers zum Feld und zum Rand des Fensters */
export const LUECKE = 4;
export const RAND = 8;

export interface Senkrecht {
  /** Nach oben aufklappen */
  oben: boolean;
  maxHeight: number;
}

/**
 * Unter das Feld, solange dort Platz ist, sonst nach oben, wenn dort mehr ist; die Höhe endet am Rand des sichtbaren
 * Bereichs. `frei` ist der Bereich zwischen Seitenkopf und Aktionsleiste, enger am Rand eines rollenden Vorfahren.
 */
export function senkrecht({
  feldOben,
  feldUnten,
  frei,
  inhalt,
  hoechstens,
}: {
  feldOben: number;
  feldUnten: number;
  frei: { oben: number; unten: number };
  /** Höhe des ganzen Inhalts (scrollHeight) */
  inhalt: number;
  /** Obergrenze aus dem CSS */
  hoechstens: number;
}): Senkrecht {
  const unten = frei.unten - feldUnten - LUECKE;
  const oben = feldOben - frei.oben - LUECKE;
  const nachOben = Math.min(inhalt, hoechstens) > unten && oben > unten;
  return { oben: nachOben, maxHeight: Math.min(hoechstens, Math.max(Math.floor(nachOben ? oben : unten), MIN_HOEHE)) };
}

/**
 * Wie weit das Popover waagerecht vom linken Rand des Felds abrückt (px, negativ nach links). Es beginnt bündig links
 * am Feld; passt es rechts nicht ins Fenster, endet es bündig rechts am Feld, ist es breiter als das Feld, ragt es also
 * nach links. Passt es auch so nicht, rückt es an den linken Rand des Fensters.
 */
export function waagerecht({ feldLinks, feldRechts, breite, fenster }: { feldLinks: number; feldRechts: number; breite: number; fenster: number }): number {
  if (feldLinks + breite <= fenster - RAND) return 0;
  if (feldRechts - breite >= RAND) return feldRechts - breite - feldLinks;
  return Math.min(0, RAND - feldLinks);
}

export interface BlattRand {
  /** Abstand des Blatts vom unteren Rand des Layouts: so hoch wie die Bildschirmtastatur */
  unten: number;
  /** Sichtbare Höhe über der Tastatur */
  hoehe: number;
}

/**
 * Das Blatt endet über der Bildschirmtastatur. Safari am iPhone und Chrome unter Android legen sie über die Seite, das
 * Layout behält seine Höhe; was frei bleibt, nennt `visualViewport` (Höhe und Versatz nach oben, wenn der Browser die
 * Ansicht verschoben hat). Ohne Tastatur ist der Abstand 0.
 */
export function blattRand({ fensterHoehe, sichtHoehe, sichtOben }: { fensterHoehe: number; sichtHoehe: number; sichtOben: number }): BlattRand {
  return { unten: Math.max(0, Math.round(fensterHoehe - sichtHoehe - sichtOben)), hoehe: Math.round(sichtHoehe) };
}
