import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getBankverbindungAuswahl } from "../server/functions/bankverbindungen.ts";
import { getContactDetail } from "../server/functions/contacts.ts";
import { ContactForm } from "./ContactForm.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

type Geladen =
  | { contact: Awaited<ReturnType<typeof getContactDetail>>["contact"]; bankverbindungen: Awaited<ReturnType<typeof getBankverbindungAuswahl>> }
  | { fehler: string };

/**
 * Den in einem Formular gewählten Kontakt bearbeiten, ohne das Formular zu verlassen (Stift in der Kontaktauswahl). Der
 * Dialog öffnet erst, wenn der Kontakt geladen ist, damit der Fokus wie bei jedem Dialog im ersten Feld steht. Nach dem
 * Speichern lädt die Seite ihre Daten neu (ContactForm); die Eingaben des Formulars darunter bleiben stehen. Was der
 * Kontakt beim Wählen vorbelegt hat (Format, Sprache, Skonto), bleibt, wie es ist.
 */
export function KontaktBearbeitenDialog({ contactId, onClose }: { contactId: string | null; onClose: () => void }) {
  const laden = useServerFn(getContactDetail);
  const ladenKonten = useServerFn(getBankverbindungAuswahl);
  const [geladen, setGeladen] = useState<Geladen | null>(null);

  useEffect(() => {
    setGeladen(null);
    if (!contactId) return;
    let aktuell = true;
    Promise.all([laden({ data: contactId }), ladenKonten()]).then(
      ([detail, bankverbindungen]) => aktuell && setGeladen({ contact: detail.contact, bankverbindungen }),
      () => aktuell && setGeladen({ fehler: "Der Kontakt ließ sich nicht laden. Lade die Seite neu und versuche es noch einmal." }),
    );
    return () => {
      aktuell = false;
    };
  }, [contactId, laden, ladenKonten]);

  return (
    <FormDialog open={contactId !== null && geladen !== null} title="Kontakt bearbeiten" onClose={onClose}>
      {geladen && "fehler" in geladen ? (
        <div className="form-dialog-meldung">
          <NoticeBanner notice={{ tone: "danger", text: geladen.fehler }} />
          <div className="actions">
            <button type="button" className="btn" onClick={onClose}>
              Schließen
            </button>
          </div>
        </div>
      ) : (
        geladen && <ContactForm contact={geladen.contact} bankverbindungen={geladen.bankverbindungen} onUpdated={onClose} onCancel={onClose} />
      )}
    </FormDialog>
  );
}
