import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type Ref, type RefObject, useEffect, useRef, useState } from "react";
import { formatDateTime } from "../lib/format.ts";
import { ROLLEN_LABEL } from "../lib/rollen.ts";
import { createPasswordLinkFn, revokePasswordLinkFn, type getZugaenge } from "../server/functions/zugang.ts";
import { Field } from "./Field.tsx";
import { Status, Tag } from "./Status.tsx";

type Account = Extract<Awaited<ReturnType<typeof getZugaenge>>, { mode: "lokal" }>["accounts"][number];
export type Aktion = (userId: string, action: "sperren" | "entsperren" | "entfernen" | "passwortErlauben", success: string, danach?: () => void) => void;
type Run = (work: () => Promise<unknown>, success?: string) => Promise<boolean>;

/**
 * Fokus auf `ziel`, sobald `busy` vorbei ist und neu gezeichnet: Der Knopf, der ihn hatte, fehlt danach oder war gesperrt,
 * und das Ziel gibt es manchmal erst danach (Feld mit dem neuen Link)
 */
function useFokusDanach(busy: boolean) {
  const [ziel, setZiel] = useState<RefObject<HTMLElement | null> | null>(null);
  useEffect(() => {
    if (!ziel || busy) return;
    setZiel(null);
    ziel.current?.focus();
  }, [ziel, busy]);
  return setZiel;
}

/**
 * Ein Zugang mit Rolle, Merkmalen und letzter Anmeldung; bei der Steuerberatung mit Link für ein neues Passwort (#2300),
 * Passwort zulassen, Sperren und Entfernen
 */
export function ZugangZeile({
  account,
  link,
  gueltigStunden,
  busy,
  run,
  act,
  onRemove,
}: {
  account: Account;
  /** Offener Link für ein neues Passwort, sofern es einen gibt */
  link: { expiresAt: Date } | undefined;
  gueltigStunden: number;
  busy: boolean;
  run: Run;
  act: Aktion;
  onRemove: () => void;
}) {
  const router = useRouter();
  const createLink = useServerFn(createPasswordLinkFn);
  const revokeLink = useServerFn(revokePasswordLinkFn);
  const sperre = useRef<HTMLButtonElement>(null);
  const neuerLink = useRef<HTMLButtonElement>(null);
  const linkFeld = useRef<HTMLInputElement>(null);
  const fokusDanach = useFokusDanach(busy);
  /** Der eben erzeugte Link; Haben zeigt ihn nur jetzt */
  const [erzeugt, setErzeugt] = useState<{ url: string; expiresAt: Date } | null>(null);
  const steuerberatung = account.role === "steuerberatung";
  const offen = erzeugt ?? link;

  const linkErzeugen = () =>
    void run(async () => {
      const { url, expiresAt } = await createLink({ data: account.id });
      setErzeugt({ url, expiresAt: new Date(expiresAt) });
      await router.invalidate();
      fokusDanach(linkFeld);
    });
  const linkZurueckziehen = () =>
    void run(async () => {
      await revokeLink({ data: account.id });
      setErzeugt(null);
      await router.invalidate();
      fokusDanach(neuerLink);
    }, `Link für ${account.name} zurückgezogen.`);

  return (
    <div className="history-row">
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <span style={{ fontWeight: 500, overflowWrap: "anywhere" }}>
          {account.name} {account.role && <Tag>{ROLLEN_LABEL[account.role]}</Tag>} {account.passwordLoginDisabledAt && <Tag>nur Passkey</Tag>}{" "}
          {account.lockedAt && (
            <Status tone="warn" emphasis="notice" inline>
              Gesperrt
            </Status>
          )}
        </span>
        <span className="small muted" style={{ overflowWrap: "anywhere" }}>
          {account.email} · {account.lastLoginAt ? `zuletzt angemeldet ${formatDateTime(account.lastLoginAt)}` : "noch nicht angemeldet"}
        </span>
      </div>
      {steuerberatung && (
        <div className="actions">
          {!account.lockedAt && (
            <button
              ref={neuerLink}
              type="button"
              className="btn"
              disabled={busy}
              aria-label={`Link für neues Passwort für ${account.name}`}
              onClick={linkErzeugen}
            >
              Link für neues Passwort
            </button>
          )}
          {account.passwordLoginDisabledAt && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              aria-label={`Passwort zulassen für ${account.name}`}
              // Der Knopf verschwindet danach; der Fokus bleibt in der Zeile
              onClick={() => act(account.id, "passwortErlauben", `${account.name} kann sich wieder mit Passwort anmelden.`, () => fokusDanach(sperre))}
            >
              Passwort zulassen
            </button>
          )}
          {account.lockedAt ? (
            <button
              ref={sperre}
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => act(account.id, "entsperren", `${account.name} wieder freigegeben.`)}
            >
              Freigeben
            </button>
          ) : (
            <button ref={sperre} type="button" className="btn" disabled={busy} onClick={() => act(account.id, "sperren", `${account.name} gesperrt.`)}>
              Sperren
            </button>
          )}
          <button type="button" className="btn btn-danger" disabled={busy} aria-label={`Zugang ${account.name} entfernen`} onClick={onRemove}>
            Entfernen
          </button>
        </div>
      )}
      {steuerberatung && offen && (
        <PasswortLink
          name={account.name}
          expiresAt={offen.expiresAt}
          url={erzeugt?.url}
          gueltigStunden={gueltigStunden}
          busy={busy}
          feld={linkFeld}
          onRevoke={linkZurueckziehen}
        />
      )}
    </div>
  );
}

/**
 * Offener Link für ein neues Passwort unter dem Zugang: Frist und Zurückziehen; gleich nach dem Erzeugen auch der Link zum
 * Kopieren, den Haben danach nicht mehr zeigen kann
 */
export function PasswortLink({
  name,
  expiresAt,
  url,
  gueltigStunden,
  busy,
  feld,
  onRevoke,
}: {
  name: string;
  expiresAt: Date;
  url: string | undefined;
  gueltigStunden: number;
  busy: boolean;
  feld?: Ref<HTMLInputElement>;
  onRevoke: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack" style={{ flexBasis: "100%", gap: 8, minWidth: 0 }}>
      {url ? (
        <>
          <Field label={`Link für ein neues Passwort für ${name} (wird nur jetzt angezeigt, gültig bis ${formatDateTime(expiresAt)})`}>
            {(control) => <input {...control} ref={feld} readOnly className="mono" value={url} onFocus={(e) => e.currentTarget.select()} />}
          </Field>
          <p className="small muted" style={{ margin: 0 }}>
            Schick den Link auf einem sicheren Weg. Er gilt einmal und {gueltigStunden} Stunden; wer ihn hat, setzt damit ein neues Passwort für diesen Zugang.
          </p>
        </>
      ) : (
        <span className="small muted">Link für neues Passwort offen, gültig bis {formatDateTime(expiresAt)}</span>
      )}
      <div className="actions">
        <button type="button" className="btn" disabled={busy} aria-label={`Link für ${name} zurückziehen`} onClick={onRevoke}>
          Zurückziehen
        </button>
        {url && (
          <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
            {copied ? "Kopiert" : "Link kopieren"}
          </button>
        )}
      </div>
    </div>
  );
}
