import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";

/**
 * Endbereich im Feld von Combobox und Auswahl: Symbolknöpfe vor dem Pfeil, der immer ganz rechts steht. `feldEndeStil`
 * gehört an die Hülle des Felds und reserviert rechts Platz je Symbol (`--feld-symbole`, styles.css), damit weder Wert
 * noch Platzhalter darunter laufen; beide enden mit Auslassungszeichen. Die Zahl steht als Text, sonst hängt React „px“ an
 * und `calc` in styles.css wird ungültig.
 */
export const feldEndeStil = (symbole: readonly ReactNode[]): CSSProperties | undefined =>
  symbole.length > 0 ? ({ "--feld-symbole": String(symbole.length) } as CSSProperties) : undefined;

export function FeldEnde({ symbole }: { symbole: readonly ReactNode[] }) {
  if (symbole.length === 0) return null;
  return <div className="feld-ende">{symbole}</div>;
}

/**
 * Ein Symbolknopf im Endbereich, etwa „Kontakt bearbeiten“; Klickfläche 24px, auf Touchgeräten 44px. Der Name steht in
 * `label`. `onClick` bekommt den Klick, etwa um nach einem Dialog den Fokus an den Knopf zurückzugeben.
 */
export function FeldSymbol({
  label,
  icon,
  onClick,
  disabled = false,
  busy = false,
}: {
  label: string;
  icon: IconName;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Die Aktion lädt noch, etwa den Kontakt für den Dialog: angesagt, ein weiterer Klick tut nichts */
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      className="feld-symbol"
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={(event) => {
        if (!busy) onClick(event);
      }}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}
