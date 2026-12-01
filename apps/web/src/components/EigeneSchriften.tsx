import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useId, useState } from "react";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { deleteFont, getFontUsage, uploadFont } from "../server/functions/schriften.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Field } from "./Field.tsx";
import { FilePicker } from "./FilePicker.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

export interface FontRow {
  id: string;
  family: string;
  style: string;
  filename: string;
  embeddingRestricted: boolean;
  createdAt: Date | string;
}

/** Hinweis nach dem Prüfen eines Layouts und über der Vorschau; Typst nennt die Familien in Kleinbuchstaben */
export function fehlendeSchriftenText(families: readonly string[]): string | null {
  if (families.length === 0) return null;
  const namen = families.map((family) => `„${family}“`).join(", ");
  return families.length === 1
    ? `Das Layout nennt die Schrift ${namen}, die nicht hochgeladen ist. Bis du sie unter „Eigene Schriften“ hochlädst, steht dort eine Ersatzschrift.`
    : `Das Layout nennt die Schriften ${namen}, die nicht hochgeladen sind. Bis du sie unter „Eigene Schriften“ hochlädst, steht dort eine Ersatzschrift.`;
}

/** Datei als Base64 ohne data:-Präfix */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(new Error("Die Datei ließ sich nicht lesen."));
    reader.readAsDataURL(file);
  });
}

/** Eigene Schriften für eigene Layouts (#1376): Liste, Löschen mit Prüfung, welche Layouts sie brauchen, und Hochladen */
export function EigeneSchriften({ fonts }: { fonts: FontRow[] }) {
  return (
    <section aria-labelledby="eigene-schriften-heading">
      <h3 id="eigene-schriften-heading">Eigene Schriften</h3>
      <p className="small muted" style={{ margin: "0 0 8px" }}>
        Für eigene Layouts: je Schnitt eine OTF- oder TTF-Datei. Im Layout nennst du die Familie, etwa <code>#set text(font: "Hausschrift")</code>. Haben bettet
        die Schrift in jedes PDF ein.
      </p>
      <FontList fonts={fonts} />
      <FontUpload />
    </section>
  );
}

function FontList({ fonts }: { fonts: FontRow[] }) {
  const router = useRouter();
  const remove = useServerFn(deleteFont);
  const usage = useServerFn(getFontUsage);
  const { notice, run } = useAction();
  const [deleting, setDeleting] = useState<{ font: FontRow; layouts: string[] | null } | null>(null);

  const askDelete = (font: FontRow) => {
    setDeleting({ font, layouts: null });
    void usage({ data: font.id })
      .then((layouts) => setDeleting((current) => (current?.font.id === font.id ? { font, layouts } : current)))
      .catch(() => setDeleting((current) => (current?.font.id === font.id ? { font, layouts: [] } : current)));
  };

  if (fonts.length === 0) return <p className="small muted">Noch keine eigenen Schriften.</p>;
  return (
    <>
      <ul className="own-layouts" data-scrolls={fonts.length >= 7 || undefined} aria-label="Eigene Schriften">
        {fonts.map((font) => (
          <li key={font.id}>
            <div className="own-layout-name">
              <strong>
                {font.family} {font.style}
              </strong>
              <span className="small muted">
                {font.filename} · hochgeladen {formatDate(new Date(font.createdAt).toISOString().slice(0, 10))}
              </span>
            </div>
            {font.embeddingRestricted && (
              <div className="banner banner-warn" role="status">
                Laut Datei verbietet der Hersteller das Einbetten. Haben bettet sie trotzdem ein, weil du bestätigt hast, dass deine Lizenz es erlaubt.
              </div>
            )}
            <div className="actions">
              <button type="button" className="btn btn-sm btn-danger" onClick={() => askDelete(font)}>
                Löschen
              </button>
            </div>
          </li>
        ))}
      </ul>
      <NoticeBanner notice={notice} />
      <ConfirmDialog
        open={deleting !== null}
        title={`Schrift „${deleting ? `${deleting.font.family} ${deleting.font.style}` : ""}“ löschen?`}
        confirmLabel="Schrift löschen"
        danger
        onConfirm={() =>
          void run(async () => {
            await remove({ data: deleting!.font.id });
            await router.invalidate();
          }, "Gelöscht.")
        }
        onClose={() => setDeleting(null)}
      >
        {deleting?.layouts === null && <p role="status">Haben prüft, welche Layouts die Schrift brauchen …</p>}
        {deleting?.layouts && deleting.layouts.length > 0 && (
          <p>
            Diese Layouts finden die Familie „{deleting.font.family}“ danach nicht mehr und setzen mit einer Ersatzschrift:{" "}
            {deleting.layouts.map((name) => `„${name}“`).join(", ")}.
          </p>
        )}
        {deleting?.layouts?.length === 0 && <p>Kein eigenes Layout braucht nur diese Datei.</p>}
        <p>Festgeschriebene Belege behalten ihr PDF.</p>
      </ConfirmDialog>
    </>
  );
}

function FontUpload() {
  const router = useRouter();
  const upload = useServerFn(uploadFont);
  const { busy, notice, setNotice, run } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [license, setLicense] = useState(false);
  // Neuer key leert die Dateiauswahl samt Anzeige nach dem Speichern
  const [saved, setSaved] = useState(0);
  const licenseHint = useId();
  const licenseError = useId();
  const { form, error, check } = useSubmitCheck({
    file: file ? null : "Wähle die Schriftdatei.",
    license: license ? null : "Bestätige die Lizenz, sonst lädt Haben die Schrift nicht hoch.",
  });

  const send = async (chosen: File) => {
    let font: Awaited<ReturnType<typeof upload>> | undefined;
    const ok = await run(async () => {
      font = await upload({ data: { filename: chosen.name, base64: await readBase64(chosen), licenseConfirmed: true } });
      setFile(null);
      setLicense(false);
      setSaved((n) => n + 1);
      await router.invalidate();
    });
    if (ok && font) {
      setNotice(
        font.embeddingRestricted
          ? { tone: "info", text: `„${font.family} ${font.style}“ hochgeladen. Laut Datei verbietet der Hersteller das Einbetten; prüfe deine Lizenz.` }
          : { tone: "ok", text: `„${font.family} ${font.style}“ hochgeladen. Im Layout heißt sie „${font.family}“.` },
      );
    }
  };

  const licenseMessage = error("license");
  return (
    <form
      ref={form}
      aria-labelledby="schrift-upload-heading"
      style={{ marginTop: 16 }}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (check() && file) void send(file);
      }}
    >
      <h4 id="schrift-upload-heading" className="visually-hidden">
        Schrift hochladen
      </h4>
      <div className="form-grid">
        <Field label="Schriftdatei" hint=".otf oder .ttf, bis 5 MB" error={error("file")}>
          {(control) => (
            <FilePicker key={saved} {...control} accept=".otf,.ttf,font/otf,font/ttf" required onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          )}
        </Field>
      </div>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={license}
            onChange={(event) => setLicense(event.target.checked)}
            aria-describedby={licenseMessage ? `${licenseHint} ${licenseError}` : licenseHint}
            aria-invalid={licenseMessage ? true : undefined}
          />
          Die Lizenz der Schrift erlaubt das Einbetten in PDF-Dokumente
        </label>
        <span id={licenseHint} className="field-hint">
          Dafür bist du verantwortlich. Freie Schriften (SIL Open Font License) erlauben es; gekaufte brauchen oft eine eigene Lizenz für Server oder Dokumente.
        </span>
        {licenseMessage && (
          <span id={licenseError} className="field-error">
            {licenseMessage}
          </span>
        )}
      </div>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          Schrift hochladen
        </button>
      </div>
      <NoticeBanner notice={notice} />
    </form>
  );
}
