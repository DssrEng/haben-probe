import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { z } from "zod/mini";

/**
 * `?neu=1` aus einer Aktion der Schnellsuche (#1052, `lib/aktionen.ts`): Die Seite öffnet ihr Formular oder setzt den
 * Fokus auf ihren Knopf, einmal je Aufruf, auch wenn sie schon offen war. Danach nimmt sie `neu` aus der Adresse, damit
 * Neuladen oder Zurück das Formular nicht noch einmal öffnet. Den Dateidialog öffnet nur ein Klick, nie eine Navigation.
 */
export function useNeuAusAdresse(oeffnen: () => void) {
  const neu = useLocation({ select: (location) => (location.search as { neu?: unknown }).neu === 1 });
  const navigate = useNavigate();
  const aktuell = useRef(oeffnen);
  useEffect(() => {
    aktuell.current = oeffnen;
  });
  useEffect(() => {
    if (!neu) return;
    aktuell.current();
    void navigate({ to: ".", search: (prev: Record<string, unknown>) => ({ ...prev, neu: undefined }), replace: true } as never);
  }, [neu, navigate]);
}

/** Suchparameter `neu` für `validateSearch` der Seiten, die ihn annehmen; `neu=1` liest der Router als Zahl */
export const neuParam = z.optional(z.literal(1));
