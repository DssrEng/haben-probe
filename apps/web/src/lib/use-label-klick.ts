import { useEffect, useRef } from "react";

/**
 * Ein Klick auf das Label von Field (id `<id>-label`) wird als Klick auf das Feld weitergereicht; er soll nur fokussieren
 * wie bei `<select>`. Markiert wird der Klick auf das Label, nicht der Druck auf das Feld: So öffnet auch ein Klick ohne
 * Maustaste, etwa die Standardaktion eines Screenreaders, die Liste (Auswahl, Combobox im Blatt). Wer die Marke liest,
 * setzt sie zurück.
 */
export function useLabelKlick(id: string | undefined) {
  const vomLabel = useRef(false);
  useEffect(() => {
    const feldLabel = id ? document.getElementById(`${id}-label`) : null;
    if (!feldLabel) return;
    const merken = () => {
      vomLabel.current = true;
    };
    feldLabel.addEventListener("click", merken);
    return () => feldLabel.removeEventListener("click", merken);
  }, [id]);
  return vomLabel;
}
