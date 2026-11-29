import { formatDate } from "../../lib/format.ts";
import { Ablauf } from "../Ablauf.tsx";

export const ABSCHLUSS_SCHRITTE = ["Offene Punkte klären", "Steuern", "Abschließen", "E-Bilanz senden", "Hinterlegen"] as const;

/** Was die Abschluss-Seite einer GmbH oder UG schon weiß, soweit der Ablauf es braucht */
export interface AbschlussLage {
  year: number;
  closed: boolean;
  /** Offene Punkte, die den Abschluss sperren */
  fehler: number;
  /** Hebesatz und Vorträge gespeichert; eine Rückstellung, die noch zu buchen ist */
  steuern: { gespeichert: boolean; rueckstellungOffen: boolean };
  ebilanzGesendet: boolean;
  /** Letzter Tag der Hinterlegung, JJJJ-MM-TT */
  frist: string;
  fristAbgelaufen: boolean;
}

export interface AbschlussStand {
  schritt: 1 | 2 | 3 | 4 | 5;
  /** Nur, wenn ein Schritt vor dem aktuellen nachzuholen ist */
  erledigt?: boolean[];
  /** Was als Nächstes zu tun ist, der Anker des Abschnitts dazu und beim Hinterlegen die Frist */
  naechster: { text: string; ziel: string; frist?: string };
}

/**
 * Wo der Jahresabschluss steht (#2115): erst die offenen Punkte, die den Abschluss sperren, dann Hebesatz und Vorträge samt
 * Rückstellungen, dann abschließen, die E-Bilanz senden und hinterlegen. Ob hinterlegt ist, weiß Haben nicht; der letzte
 * Schritt bleibt deshalb offen, sobald die E-Bilanz gesendet ist. Hebesatz und Vorträge lassen sich nach dem Abschluss noch
 * speichern (#2119); fehlen sie dann, ist „Steuern“ wieder der aktuelle Schritt, „Abschließen“ bleibt erledigt.
 */
export function abschlussStand(lage: AbschlussLage): AbschlussStand {
  const angaben = { text: "Hebesatz und Verlustvorträge speichern", ziel: "steuern-heading" };
  if (lage.closed) {
    if (!lage.steuern.gespeichert) return { schritt: 2, erledigt: [true, false, true, lage.ebilanzGesendet, false], naechster: angaben };
    if (!lage.ebilanzGesendet) return { schritt: 4, naechster: { text: "E-Bilanz an das Finanzamt senden", ziel: "ebilanz-heading" } };
    return {
      schritt: 5,
      naechster: {
        text: "Bilanz beim Unternehmensregister hinterlegen",
        ziel: "hinterlegung-heading",
        frist: lage.fristAbgelaufen ? `die Frist lief am ${formatDate(lage.frist)} ab` : `bis ${formatDate(lage.frist)}`,
      },
    };
  }
  if (lage.fehler > 0) {
    return { schritt: 1, naechster: { text: lage.fehler === 1 ? "Offenen Punkt klären" : `${lage.fehler} offene Punkte klären`, ziel: "issues-heading" } };
  }
  if (!lage.steuern.gespeichert) return { schritt: 2, naechster: angaben };
  if (lage.steuern.rueckstellungOffen) return { schritt: 2, naechster: { text: "Steuerrückstellungen buchen", ziel: "steuern-heading" } };
  return { schritt: 3, naechster: { text: `${lage.year} abschließen, sobald die Steuerberatung den Abschluss freigegeben hat`, ziel: "close-heading" } };
}

/** Leiste der fünf Schritte über dem Jahresabschluss, darunter der nächste Schritt mit Link zum Abschnitt */
export function AbschlussAblauf({ lage }: { lage: AbschlussLage }) {
  const { schritt, erledigt, naechster } = abschlussStand(lage);
  return (
    <Ablauf
      label="Ablauf des Jahresabschlusses"
      schritte={ABSCHLUSS_SCHRITTE}
      schritt={schritt}
      erledigt={erledigt}
      satz={
        <>
          Nächster Schritt: <a href={`#${naechster.ziel}`}>{naechster.text}</a>
          {naechster.frist && `, ${naechster.frist}`}
        </>
      }
    />
  );
}
