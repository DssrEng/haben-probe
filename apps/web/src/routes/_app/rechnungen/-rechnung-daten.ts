import type { InvoiceListStatus } from "@haben/core";
import { invoiceTitle } from "../../../lib/invoice.ts";
import type { getInvoiceDetail } from "../../../server/functions/invoices.ts";

export type Detail = Awaited<ReturnType<typeof getInvoiceDetail>>;

export const titleOf = (invoice: Detail["invoice"]) => invoiceTitle(invoice.kind, invoice.variant);

/** Ob die Rechnung schon einmal erfolgreich per E-Mail ging; dann heißt der Knopf „Erneut senden“ */
export const versendet = (mails: Detail["mails"]) => mails.some((m) => m.kind === "rechnung" && m.ok);

/**
 * Der eine nächste Schritt einer festgeschriebenen Rechnung, dessen Knopf `btn-primary` trägt (DESIGN.md, Knöpfe; #2113).
 * Überfällig mit Mahnwesen: mahnen, auch wenn die Rechnung nicht per E-Mail ging, denn sie kann auf anderem Weg beim Kunden
 * sein. Sonst senden, solange nichts per E-Mail versendet ist und die Rechnung noch offen ist; Storno und Korrektur gehen
 * ebenso an den Kunden. Bezahlt, ausgebucht oder storniert: keiner.
 */
export function naechsterSchritt({
  listStatus,
  versendet,
  mahnwesen,
}: {
  listStatus: InvoiceListStatus | null;
  versendet: boolean;
  mahnwesen: boolean;
}): "senden" | "mahnen" | null {
  if (listStatus === "ueberfaellig" && mahnwesen) return "mahnen";
  if (versendet) return null;
  return listStatus !== null && ZU_SENDEN.has(listStatus) ? "senden" : null;
}

const ZU_SENDEN = new Set<InvoiceListStatus>(["offen", "teilbezahlt", "ueberfaellig", "storno", "korrektur"]);
