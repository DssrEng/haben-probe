import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "../lib/format.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { cancelFints, continueFints } from "../server/functions/fints.ts";
import { Field } from "./Field.tsx";
import { KontenWahl } from "./KontenWahl.tsx";

/*
 * Ein Schritt beim Verbinden, Abrufen oder Überweisen über FinTS (#654, #2722), zwischen zwei Anfragen an die Bank:
 * TAN-Verfahren oder -Medium wählen, TAN eingeben oder in der App freigeben, beim Verbinden die Konten wählen, beim
 * Überweisen über einen abweichenden Empfänger entscheiden.
 */

/** Was die Prüfung des Empfängers für die Person heißt, Klartext zuerst (DESIGN.md, Sprache) */
const EMPFAENGER: Record<"closeMatch" | "noMatch" | "notApplicable", string> = {
  noMatch: "Der Name passt nicht zur IBAN: Die Bank des Empfängers führt das Konto unter einem anderen Namen.",
  closeMatch: "Der Name passt nur ungefähr zur IBAN.",
  notApplicable: "Die Bank konnte den Namen nicht mit der IBAN abgleichen, etwa weil die Bank des Empfängers nicht teilnimmt.",
};

function Empfaenger({ schritt }: { schritt: Extract<Offen, { art: "empfaenger" }> }) {
  return (
    <>
      <div className="banner" role="alert">
        {EMPFAENGER[schritt.ergebnis]} Überweist du trotzdem, kann das Geld bei jemand anderem landen, und deine Bank haftet dann nicht dafür.
      </div>
      <dl className="facts">
        <dt>Empfänger</dt>
        <dd>{schritt.name}</dd>
        {schritt.vorschlag && (
          <>
            <dt>Name bei der Bank</dt>
            <dd>{schritt.vorschlag}</dd>
          </>
        )}
        <dt>IBAN</dt>
        <dd className="mono">{schritt.iban.replace(/(.{4})/g, "$1 ").trim()}</dd>
      </dl>
      {schritt.hinweise.map((h) => (
        <p key={h} className="small" style={{ margin: 0, whiteSpace: "pre-line" }}>
          {h}
        </p>
      ))}
    </>
  );
}

/** Antwort der Bank auf einen Auftrag über FinTS: fertig oder ein offener Schritt (#654) */
export type Schritt = Awaited<ReturnType<typeof continueFints>>;
export type Offen = Exclude<Schritt, { art: "fertig" }>;

/**
 * Gibt die Antwort der Bank an onSchritt, solange das Formular noch steht. Kommt sie erst, nachdem es zugeklappt ist, gilt
 * das Zuklappen wie „Abbrechen“: Ein offener Schritt wird bei der Bank verworfen, statt den an einer Zeile zu ersetzen,
 * und die Seite lädt neu (#1660)
 */
export function useAntwort(onSchritt: (s: Schritt) => Promise<void>) {
  const router = useRouter();
  const verwerfen = useServerFn(cancelFints);
  const zu = useRef(false);
  useEffect(() => {
    zu.current = false;
    return () => {
      zu.current = true;
    };
  }, []);
  return async (s: Schritt) => {
    if (!zu.current) return onSchritt(s);
    if (s.art !== "fertig") await verwerfen({ data: s.vorgang }).catch(() => undefined);
    await router.invalidate();
  };
}

/** Text des Knopfs, der den Schritt an die Bank gibt */
function knopfText(schritt: Offen): string {
  if (schritt.art === "empfaenger") return "Trotzdem überweisen";
  if (schritt.art !== "tan") return "Weiter";
  return schritt.entkoppelt ? "Freigegeben, weiter" : "TAN senden";
}

/** TAN-Verfahren oder, wenn es nur eins gibt und die Bank ein Medium verlangt, das TAN-Medium */
function VerfahrenWahl({
  schritt,
  medien,
  wahl,
  setWahl,
}: {
  schritt: Extract<Offen, { art: "verfahren" }>;
  medien: string[];
  wahl: string;
  setWahl: (wahl: string) => void;
}) {
  return (
    <Field
      label={medien.length > 0 ? "TAN-Medium" : "TAN-Verfahren"}
      hint="Wie du Aufträge bei deiner Bank freigibst; die Bank nennt nur, was für deinen Zugang geht."
    >
      {(control) => (
        <select {...control} value={wahl} onChange={(e) => setWahl(e.target.value)}>
          {medien.length > 0
            ? medien.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))
            : schritt.verfahren.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
        </select>
      )}
    </Field>
  );
}

/** Was die Bank gerade will: ein TAN-Verfahren oder -Medium wählen, eine TAN eingeben oder in der App freigeben; oder die Konten */
export function SchrittForm({ schritt, onSchritt, onAbbrechen }: { schritt: Offen; onSchritt: (s: Schritt) => Promise<void>; onAbbrechen: () => void }) {
  const weiter = useServerFn(continueFints);
  const verwerfen = useServerFn(cancelFints);
  const antwort = useAntwort(onSchritt);
  const medien = schritt.art === "verfahren" && schritt.verfahren.length === 1 ? schritt.verfahren[0]!.medien : [];
  const [wahl, setWahl] = useState(schritt.art === "verfahren" ? (medien[0] ?? String(schritt.verfahren[0]?.id ?? "")) : "");
  const [auswahl, setAuswahl] = useState(schritt.art === "konten" ? schritt.konten.filter((k) => k.gewaehlt).map((k) => k.iban) : []);
  const [tan, setTan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    form,
    error: fehler,
    check,
  } = useSubmitCheck({
    tan: schritt.art === "tan" && !schritt.entkoppelt && !tan.trim() ? "Bitte die TAN eingeben." : null,
    konten: schritt.art === "konten" && auswahl.length === 0 ? "Wähle mindestens ein Konto." : null,
  });

  /** Die Antwort an die Bank für diesen Schritt; beim Empfänger „trotzdem überweisen“ (Abbrechen geht über abbrechen) */
  function eingabe() {
    const { vorgang } = schritt;
    if (schritt.art === "empfaenger") return { vorgang, bestaetigen: true };
    if (schritt.art === "tan") return { vorgang, tan: schritt.entkoppelt ? undefined : tan };
    if (schritt.art === "konten") return { vorgang, konten: auswahl };
    return medien.length > 0 ? { vorgang, verfahren: schritt.verfahren[0]!.id, medium: wahl } : { vorgang, verfahren: Number(wahl) };
  }

  async function senden(data: Parameters<typeof weiter>[0]["data"]) {
    setBusy(true);
    setError(null);
    try {
      await antwort(await weiter({ data }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && check()) void senden(eingabe());
  }

  function abbrechen() {
    // Beim Empfänger meldet die Bank, ob sie abgebrochen hat: Die Antwort kommt als Ergebnis zurück
    if (schritt.art === "empfaenger") return void senden({ vorgang: schritt.vorgang, bestaetigen: false });
    void verwerfen({ data: schritt.vorgang }).catch(() => undefined);
    onAbbrechen();
  }

  return (
    <form
      ref={form}
      onSubmit={onSubmit}
      className="stack"
      style={{ gap: 12, maxWidth: 560 }}
      aria-label={schritt.art === "konten" ? "Konten wählen" : schritt.art === "empfaenger" ? "Empfänger prüfen" : "Freigabe bei der Bank"}
      noValidate
    >
      {schritt.art === "konten" ? (
        <KontenWahl
          konten={schritt.konten.map((k) => ({ key: k.iban, name: k.name, iban: k.iban }))}
          auswahl={auswahl}
          setAuswahl={setAuswahl}
          fehler={fehler("konten")}
        />
      ) : schritt.art === "empfaenger" ? (
        <Empfaenger schritt={schritt} />
      ) : schritt.art === "verfahren" ? (
        <VerfahrenWahl schritt={schritt} medien={medien} wahl={wahl} setWahl={setWahl} />
      ) : (
        <>
          <p style={{ margin: 0, whiteSpace: "pre-line" }}>{schritt.text}</p>
          {schritt.bild && <img src={schritt.bild} alt="Grafik der Bank für die photoTAN" style={{ maxWidth: 240 }} />}
          {schritt.hinweis && (
            <div className="banner banner-info" role="status">
              {schritt.hinweis}
            </div>
          )}
          {!schritt.entkoppelt && (
            <Field label="TAN" error={fehler("tan")}>
              {(control) => (
                <input {...control} value={tan} onChange={(e) => setTan(e.target.value)} inputMode="numeric" autoComplete="one-time-code" required autoFocus />
              )}
            </Field>
          )}
        </>
      )}
      {error && (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={abbrechen} disabled={busy}>
          Abbrechen
        </button>
        {/* Beim abweichenden Empfänger ist „trotzdem“ nicht der erwartete Schritt: kein btn-primary */}
        <button type="submit" className={schritt.art === "empfaenger" ? "btn" : "btn btn-primary"} disabled={busy}>
          {busy ? "Warte auf die Bank …" : knopfText(schritt)}
        </button>
      </div>
    </form>
  );
}
