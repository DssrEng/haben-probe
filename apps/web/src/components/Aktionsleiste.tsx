import type { MouseEvent } from "react";
import { Icon } from "./Icon.tsx";
import type { OptionsAktion } from "./Optionsliste.tsx";

/**
 * Die Fußzeile der Optionsliste mit den Aktionen, etwa „Neuen Kunden anlegen“; die Zeilen zählen nach den Optionen weiter.
 * Die ids kommen von der Optionsliste (`aktionenId`, `optionId`), damit `aria-controls` und `aria-activedescendant` passen.
 */
export function Aktionsleiste({
  gruppeId,
  zeileId,
  aktionen,
  erste,
  aktiv,
  onWaehle,
  onUeberfahren,
}: {
  gruppeId: string;
  zeileId: (zeile: number) => string;
  aktionen: readonly OptionsAktion[];
  erste: number;
  aktiv: number;
  onWaehle: (zeile: number) => void;
  /** Die Maus bewegt sich über eine Aktion; prüft selbst, ob sie sich wirklich bewegt hat (`mausBewegt`) */
  onUeberfahren: ((zeile: number, event: MouseEvent) => void) | undefined;
}) {
  if (aktionen.length === 0) return null;
  return (
    <div id={gruppeId} role="group" aria-label="Aktionen" className="optionsliste-fuss">
      {aktionen.map((aktion, k) => {
        const index = erste + k;
        return (
          // Den Fokus behält das Feld (aria-activedescendant); per Maus bleibt es ein Knopf
          <button
            key={aktion.key}
            id={zeileId(index)}
            type="button"
            tabIndex={-1}
            className={index === aktiv ? "combobox-option optionsliste-aktion active" : "combobox-option optionsliste-aktion"}
            onClick={() => onWaehle(index)}
            onMouseMove={onUeberfahren && index !== aktiv ? (event) => onUeberfahren(index, event) : undefined}
          >
            <Icon name={aktion.icon} size={16} />
            <span>{aktion.label}</span>
          </button>
        );
      })}
    </div>
  );
}
