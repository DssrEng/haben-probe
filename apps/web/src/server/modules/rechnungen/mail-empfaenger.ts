import { empfaengerStufe, joinEmails, KOMMUNIKATION_ZWECKE, MAX_EMAIL_RECIPIENTS, type Versandart } from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/** Empfänger des Versands an den Kunden (#912): Kontaktwege, Ansprechpartner und Adresse auf dem Beleg */

/** Adresse des Ansprechpartners am Beleg (#424) */
export function ansprechpartnerEmailOf(buyer: unknown): string {
  return (buyer as { ansprechpartner?: { email?: string } } | null)?.ansprechpartner?.email?.trim() ?? "";
}

/** Empfänger und woher er kommt, damit der Versanddialog die Quelle nennen kann */
export interface Empfaenger {
  /** eine oder mehrere Adressen, durch Komma getrennt; leer, wenn keine da ist */
  to: string;
  /** etwa „aus dem Kontakt (E-Rechnung)“ oder „vom Beleg“; leer, wenn keine Adresse da ist */
  quelle: string;
}

/**
 * Empfänger beim Kunden nach Versandart (#912): die erste Stufe der Kontaktwege, zu der Adressen da sind; die
 * allgemeineren bekommen dann nichts. Beim Angebot geht die Mail zuerst an den Ansprechpartner am Beleg. Ohne Kontakt
 * oder ohne passende Adresse gilt die Adresse auf dem Beleg.
 */
export async function empfaengerMitQuelle(invoice: { buyer: unknown; contactId: string | null }, versand: Versandart = "rechnung"): Promise<Empfaenger> {
  const fromInvoice = (invoice.buyer as { email?: string } | null)?.email?.trim() ?? "";
  if (versand === "angebot" && ansprechpartnerEmailOf(invoice.buyer))
    return { to: ansprechpartnerEmailOf(invoice.buyer), quelle: "vom Ansprechpartner am Angebot" };
  if (!invoice.contactId) return { to: fromInvoice, quelle: fromInvoice ? "vom Beleg" : "" };
  const [contact] = await db.select({ kommunikation: schema.contacts.kommunikation }).from(schema.contacts).where(eq(schema.contacts.id, invoice.contactId));
  const liste = contact?.kommunikation ?? [];
  const stufe = empfaengerStufe(liste, versand);
  if (!stufe) return { to: fromInvoice, quelle: fromInvoice ? "vom Beleg" : "" };
  // Steht auf der Rechnung eine Adresse, die der Kontakt inzwischen nicht mehr hat, bleibt sie vorn
  const kontaktEmails = liste.filter((e) => e.art === "email").map((e) => e.wert.toLowerCase());
  const adressen = fromInvoice && !kontaktEmails.includes(fromInvoice.toLowerCase()) ? [fromInvoice, ...stufe.adressen] : stufe.adressen;
  const ziel = KOMMUNIKATION_ZWECKE.email[stufe.zweck as keyof typeof KOMMUNIKATION_ZWECKE.email];
  return { to: joinEmails(adressen.slice(0, MAX_EMAIL_RECIPIENTS)), quelle: `aus dem Kontakt (${ziel})` };
}

/** Nur die Empfängeradressen, für Aufrufe, die keine Quelle brauchen */
export async function customerEmail(invoice: { buyer: unknown; contactId: string | null }, versand: Versandart = "rechnung"): Promise<string> {
  return (await empfaengerMitQuelle(invoice, versand)).to;
}
