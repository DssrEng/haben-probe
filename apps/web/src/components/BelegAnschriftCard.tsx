import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import type { FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import { saveBelegAnschriftSettings } from "../server/functions/company.ts";
import type { loadCompany } from "../server/modules/stammdaten/index.ts";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

type Firma = Awaited<ReturnType<typeof loadCompany>>;

/** Eigene Anschrift für Rechnung, Angebot, Auftragsbestätigung, Lieferschein und Mahnung (#923); leer = Firmenanschrift */
export function BelegAnschriftCard({ company }: { company: Firma }) {
  const router = useRouter();
  const save = useServerFn(saveBelegAnschriftSettings);
  const { busy, notice, run } = useAction();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    void run(async () => {
      await save({
        data: { belegAdresszusatz: text("belegAdresszusatz"), belegStrasse: text("belegStrasse"), belegPlz: text("belegPlz"), belegOrt: text("belegOrt") },
      });
      await router.invalidate();
    }, "Anschrift auf Belegen gespeichert.");
  }

  return (
    <form className="card" onSubmit={onSubmit} aria-labelledby="beleg-anschrift-heading" aria-describedby="beleg-anschrift-hint">
      <h2 id="beleg-anschrift-heading">Anschrift auf Belegen</h2>
      <p id="beleg-anschrift-hint" className="small muted" style={{ margin: 0 }}>
        Steht auf Rechnung, Angebot, Auftragsbestätigung, Lieferschein und Mahnung, etwa eine Geschäftsanschrift mit c/o. Leer gelassen steht dort die Anschrift
        aus den Firmendaten. ELSTER, Lohn und Bescheinigungen nehmen immer die Anschrift aus den Firmendaten.
      </p>
      <Field label="Adresszusatz" hint="Etwa c/o; steht zwischen Name und Straße.">
        {(control) => (
          <input {...control} name="belegAdresszusatz" defaultValue={company.belegAdresszusatz} maxLength={100} autoComplete="section-beleg address-line2" />
        )}
      </Field>
      <Field label="Straße und Hausnummer">
        {(control) => <input {...control} name="belegStrasse" defaultValue={company.belegStrasse} maxLength={200} autoComplete="section-beleg address-line1" />}
      </Field>
      <div className="form-row cols-place">
        <Field label="PLZ">
          {(control) => <input {...control} name="belegPlz" defaultValue={company.belegPlz} inputMode="numeric" autoComplete="section-beleg postal-code" />}
        </Field>
        <Field label="Ort">
          {(control) => <input {...control} name="belegOrt" defaultValue={company.belegOrt} maxLength={100} autoComplete="section-beleg address-level2" />}
        </Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          Anschrift speichern
        </button>
      </div>
      <NoticeBanner notice={notice} />
    </form>
  );
}
