import { formatEuro } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { assignSupplierToDocuments, getSupplierAssignmentSuggestions } from "../server/functions/contacts.ts";
import type { SupplierAssignmentSuggestion } from "../server/modules/stammdaten/index.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Unveraenderte gebuchte Belege nachtraeglich diesem Lieferanten zuordnen. */
export function SupplierAssignmentCard({ contactId }: { contactId: string }) {
  const load = useServerFn(getSupplierAssignmentSuggestions);
  const assign = useServerFn(assignSupplierToDocuments);
  const [suggestions, setSuggestions] = useState<SupplierAssignmentSuggestion[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const router = useRouter();
  const { busy, notice, setNotice, run } = useAction();
  useEffect(() => {
    let current = true;
    setLoaded(false);
    void load({ data: { contactId } })
      .then((rows) => {
        if (!current) return;
        setSuggestions(rows);
        setSelected(rows.map((row) => row.id));
        setLoaded(true);
      })
      .catch((error: unknown) => {
        if (!current) return;
        setNotice({ tone: "danger", text: error instanceof Error ? error.message : "Vorschläge konnten nicht geladen werden." });
        setLoaded(true);
      });
    return () => {
      current = false;
    };
  }, [contactId, load, setNotice]);
  if (!loaded || (suggestions.length === 0 && !notice)) return null;
  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  return (
    <section className="card stack" aria-labelledby="supplier-assignment-heading">
      <h2 id="supplier-assignment-heading">Gebuchte Belege zuordnen</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Diese Belege passen anhand von Lieferantenname oder USt-ID. Die Vorschläge sind vorausgewählt. Die Buchung bleibt unverändert.
      </p>
      <NoticeBanner notice={notice} />
      {suggestions.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Keine passenden offenen Belege gefunden.
        </p>
      ) : (
        <div className="stack">
          {suggestions.map((row) => (
            <label key={row.id} className="history-row" style={{ alignItems: "center", gap: 12 }}>
              <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)} disabled={busy} />
              <span style={{ flex: 1 }}>
                <strong>{row.number || "Beleg ohne Nummer"}</strong>{" "}
                <span className="small muted">
                  {row.supplierName} - {row.date ? formatDate(row.date) : "ohne Datum"}
                </span>
              </span>
              <span className="num">{formatEuro(row.gross)}</span>
            </label>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || selected.length === 0}
            onClick={() =>
              void run(async () => {
                const added = await assign({ data: { contactId, documentIds: selected } });
                const rows = await load({ data: { contactId } });
                setSuggestions(rows);
                setSelected(rows.map((row) => row.id));
                setNotice({ tone: "ok", text: added === 1 ? "1 Beleg wurde zugeordnet." : `${added} Belege wurden zugeordnet.` });
                await router.invalidate();
              })
            }
          >
            {busy ? "Wird zugeordnet ..." : selected.length === 1 ? "1 Beleg zuordnen" : `${selected.length} Belege zuordnen`}
          </button>
        </div>
      )}
    </section>
  );
}
