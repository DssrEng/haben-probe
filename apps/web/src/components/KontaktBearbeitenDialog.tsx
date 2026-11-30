import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { getBankverbindungAuswahl } from "../server/functions/bankverbindungen.ts";
import { getContactDetail } from "../server/functions/contacts.ts";
import { ContactForm, type SavedContact } from "./ContactForm.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

type Geladen =
  | { contact: Awaited<ReturnType<typeof getContactDetail>>["contact"]; bankverbindungen: Awaited<ReturnType<typeof getBankverbindungAuswahl>> }
  | { fehler: string };

/**
 * Den in einem Formular gewählten Kontakt bearbeiten, ohne das Formular zu verlassen (Stift in der Kontaktauswahl). Der
 * Dialog öffnet erst, wenn der Kontakt geladen ist, damit der Fokus wie bei jedem Dialog im ersten Feld steht. Nach dem
 * Speichern lädt die Seite ihre Daten neu; die Eingaben des Formulars darunter bleiben stehen. Hält das Formular seine
 * Kontakte selbst (Fremdrechnung), übernimmt es den gespeicherten über `onGespeichert`. Was der
 * Kontakt beim Wählen vorbelegt hat (Format, Sprache, Skonto), bleibt, wie es ist.
 */
export function KontaktBearbeitenDialog({
  contactId,
  onClose,
  onLaedt,
  onGespeichert,
}: {
  contactId: string | null;
  onClose: () => void;
  /** Der Kontakt ist gespeichert, mit den Eingaben des Formulars */
  onGespeichert?: ((saved: SavedContact) => void) | undefined;
  /** Läuft das Laden noch (true), oder ist der Dialog offen oder zu (false); der Stift zeigt es an */
  onLaedt?: (laedt: boolean) => void;
}) {
  const router = useRouter();
  const laden = useServerFn(getContactDetail);
  const ladenKonten = useServerFn(getBankverbindungAuswahl);
  const [geladen, setGeladen] = useState<Geladen | null>(null);
  /** Zählt die Versuche; „Noch einmal versuchen“ lädt neu, ohne die Seite und den Entwurf darunter neu zu laden */
  const [versuch, setVersuch] = useState(0);
  const laedtMelden = useRef(onLaedt);
  laedtMelden.current = onLaedt;

  // biome-ignore lint/correctness/useExhaustiveDependencies: versuch löst das erneute Laden aus, ohne im Effekt gelesen zu werden
  useEffect(() => {
    setGeladen(null);
    laedtMelden.current?.(contactId !== null);
    if (!contactId) return;
    let aktuell = true;
    const fertig = (ergebnis: Geladen) => {
      if (!aktuell) return;
      setGeladen(ergebnis);
      laedtMelden.current?.(false);
    };
    Promise.all([laden({ data: contactId }), ladenKonten()]).then(
      ([detail, bankverbindungen]) => fertig({ contact: detail.contact, bankverbindungen }),
      () => fertig({ fehler: "Der Kontakt ließ sich nicht laden. Versuche es noch einmal; deine Eingaben im Formular bleiben stehen." }),
    );
    return () => {
      aktuell = false;
    };
  }, [contactId, laden, ladenKonten, versuch]);

  return (
    <FormDialog open={contactId !== null && geladen !== null} title="Kontakt bearbeiten" onClose={onClose}>
      {geladen && "fehler" in geladen ? (
        <div className="form-dialog-meldung">
          <NoticeBanner notice={{ tone: "danger", text: geladen.fehler }} />
          <div className="actions">
            <button type="button" className="btn" onClick={onClose}>
              Schließen
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setVersuch((n) => n + 1)}>
              Noch einmal versuchen
            </button>
          </div>
        </div>
      ) : (
        geladen && (
          <ContactForm
            contact={geladen.contact}
            bankverbindungen={geladen.bankverbindungen}
            onSaved={(saved) => {
              onGespeichert?.(saved);
              void router.invalidate();
              onClose();
            }}
            onCancel={onClose}
          />
        )
      )}
    </FormDialog>
  );
}
