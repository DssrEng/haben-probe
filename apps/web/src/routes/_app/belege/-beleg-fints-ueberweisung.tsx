import { formatEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useId, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { Field } from "../../../components/Field.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { type Offen, type Schritt, SchrittForm } from "../../../components/FintsSchritt.tsx";
import { errorMessage, formatDateTime } from "../../../lib/format.ts";
import { releaseFintsTransfer, startFintsTransfer } from "../../../server/functions/fints.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

type Fints = NonNullable<Detail["fintsUeberweisung"]>;
type Sperre = NonNullable<Fints["sperre"]>;
type Meldung = { tone: "ok" | "danger"; text: string };

/** Was die Überweisung gerade sperrt, für die Person: erst die Folge, dann was zu tun ist */
function sperrText(s: Sperre): string {
  const was = `Überweisung über ${formatEuro(s.amount)} vom ${formatDateTime(s.am)}`;
  if (s.status === "ausgefuehrt") return `Die Bank hat die ${was} ausgeführt. Bezahlt ist der Beleg, sobald der Bankabgleich die Abbuchung zuordnet.`;
  const unklar = `Ob die Bank die ${was} ausgeführt hat, ist unklar.`;
  const pruefen = "Sieh im Online-Banking nach, bevor du noch einmal überweist.";
  if (s.status === "unklar") return `${unklar} ${s.meldung ?? ""} ${pruefen}`.replace(/\s+/g, " ");
  // gesendet oder bestaetigt als letzte Zeile: Haben hat keine Antwort mehr bekommen, etwa nach einem Neustart
  return `${unklar} Haben hat keine Antwort der Bank mehr bekommen. ${pruefen}`;
}

/**
 * Überweisen über FinTS am Beleg (#2722), im Bereich „Zum Überweisen“ unter dem GiroCode: Konto wählen, Rückfrage mit
 * den Angaben, dann die Schritte der Bank (Empfänger, TAN). Nach einer Überweisung, deren Abbuchung aussteht oder deren
 * Ausgang unklar ist, steht statt des Knopfs der Hinweis, und der Inhaber gibt den Beleg erst nach einem Blick ins Konto frei.
 */
export function BelegFintsUeberweisung({
  documentId,
  fints,
  angaben,
}: {
  documentId: string;
  fints: Fints;
  angaben: { name: string; iban: string; amount: number; remittance: string; skonto: boolean };
}) {
  const router = useRouter();
  const starten = useServerFn(startFintsTransfer);
  const freigeben = useServerFn(releaseFintsTransfer);
  const hinweisId = useId();
  const [konto, setKonto] = useState(fints.konten[0]!.bankAccountId);
  const [fragen, setFragen] = useState<"ueberweisen" | "freigeben" | null>(null);
  const [offen, setOffen] = useState<Offen | null>(null);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Meldung | null>(null);
  const gewaehlt = fints.konten.find((k) => k.bankAccountId === konto) ?? fints.konten[0]!;

  async function ergebnis(s: Schritt) {
    if (s.art !== "fertig") {
      setOffen(s);
      return;
    }
    await router.invalidate({ sync: true });
    setOffen(null);
    setMeldung({ tone: s.ok ? "ok" : "danger", text: s.meldung });
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMeldung(null);
    try {
      await work();
    } catch (e) {
      setMeldung({ tone: "danger", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const ueberweisen = () => run(async () => ergebnis(await starten({ data: { documentId, bankAccountId: konto, skonto: angaben.skonto } })));
  const wiederFreigeben = () =>
    run(async () => {
      await freigeben({ data: documentId });
      await router.invalidate({ sync: true });
    });

  return (
    <div className="stack" style={{ gap: 12 }}>
      {offen ? (
        <SchrittForm key={offen.vorgang} schritt={offen} onSchritt={ergebnis} onAbbrechen={() => void router.invalidate().then(() => setOffen(null))} />
      ) : fints.sperre ? (
        <div className="banner" role="status">
          <Icon name="alert" />
          <p style={{ margin: 0 }}>{sperrText(fints.sperre)}</p>
          <div className="actions">
            <button type="button" className="btn btn-sm" onClick={() => setFragen("freigeben")} disabled={busy}>
              Wieder zum Überweisen freigeben
            </button>
          </div>
        </div>
      ) : (
        <>
          {fints.konten.length > 1 && (
            <Field label="Von Konto">
              {(control) => (
                <select {...control} value={konto} onChange={(e) => setKonto(e.target.value)}>
                  {fints.konten.map((k) => (
                    <option key={k.bankAccountId} value={k.bankAccountId}>
                      {k.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <div>
            <button type="button" className="btn btn-primary" onClick={() => setFragen("ueberweisen")} disabled={busy} aria-describedby={hinweisId}>
              {busy ? "Warte auf die Bank …" : "Über die Bank überweisen"}
            </button>
            <p id={hinweisId} className="field-hint">
              Haben gibt die Überweisung über FinTS an deine Bank, du gibst sie mit TAN frei.
            </p>
          </div>
        </>
      )}
      {/* Steht danach die Sperre da, sagt sie dasselbe; die Meldung nur ohne sie (abgelehnt, abgebrochen, Fehler) */}
      {meldung && !fints.sperre && (
        <div className={`banner banner-${meldung.tone}`} role={meldung.tone === "danger" ? "alert" : "status"}>
          {meldung.text}
        </div>
      )}
      <ConfirmDialog
        open={fragen === "ueberweisen"}
        title={`${formatEuro(angaben.amount)} an ${angaben.name} überweisen?`}
        confirmLabel="Überweisen"
        facts={[
          { label: "Empfänger", value: angaben.name },
          { label: "IBAN", value: angaben.iban.replace(/(.{4})/g, "$1 ").trim() },
          { label: "Betrag", value: formatEuro(angaben.amount), strong: true },
          { label: "Verwendungszweck", value: angaben.remittance },
          { label: "Von Konto", value: gewaehlt.name },
        ]}
        onConfirm={() => void ueberweisen()}
        onClose={() => setFragen(null)}
      >
        <p>Die Bank prüft den Empfänger und fragt nach der TAN. Ist die Überweisung ausgeführt, lässt sie sich nicht zurückholen.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={fragen === "freigeben"}
        title="Beleg wieder zum Überweisen freigeben?"
        confirmLabel="Freigeben"
        onConfirm={() => void wiederFreigeben()}
        onClose={() => setFragen(null)}
      >
        <p>Hat die Bank die erste Überweisung doch ausgeführt, zahlst du doppelt. Gib den Beleg nur frei, wenn du im Online-Banking nachgesehen hast.</p>
      </ConfirmDialog>
    </div>
  );
}
