import { TAX_TREATMENT_KEYS, TAX_TREATMENTS } from "@haben/core";
import { z } from "zod";
import type { ForeignInvoiceProposal } from "./fremdrechnung.ts";
import { fremdNummerSchema } from "./fremdsystem.ts";

/*
 * Angaben, die ein Fremdsystem mit einer Ausgangsrechnung über die REST-API mitschickt (#297). Sie füllen das Formular zum
 * Übernehmen vor; gebucht wird erst, wenn der Nutzer es bestätigt, mit denselben Prüfungen wie beim Upload. Steckt in der Datei
 * eine E-Rechnung, gilt sie, und jede Abweichung der Angaben steht als Hinweis da (#104). Ein Storno kommt nur aus der
 * E-Rechnung, ohne Angaben.
 */

const cents = z.number().int().min(0).max(2_147_483_647);

/** Dieselben Felder wie im Formular zum Übernehmen, alle optional; Befreiungsvorschrift und Leistungsort wählt der Nutzer */
export const foreignInvoiceAngabenSchema = z.strictObject({
  number: fremdNummerSchema.optional().describe("Rechnungsnummer im Fremdsystem; sie bleibt unverändert"),
  issueDate: z.iso.date().optional().describe("Rechnungsdatum"),
  dueDate: z.iso.date().optional().describe("Fällig am"),
  serviceFrom: z.iso.date().nullable().optional().describe("Leistung von, wenn die Leistung in einem anderen Monat liegt als das Rechnungsdatum"),
  serviceTo: z.iso.date().nullable().optional().describe("Leistung bis"),
  contactId: z.uuid().optional().describe("Kunde in Haben (GET /kontakte)"),
  taxTreatment: z.enum(TAX_TREATMENT_KEYS).optional().describe("Umsatzsteuer-Behandlung wie bei Rechnungsentwürfen"),
  taxes: z
    .array(
      z.strictObject({
        rate: z.union([z.literal(0), z.literal(700), z.literal(1900)]).describe("Steuersatz in Basispunkten"),
        net: cents.describe("Netto in Cent"),
        tax: cents.describe("Umsatzsteuer in Cent"),
      }),
    )
    .min(1)
    .max(3)
    .optional()
    .describe("Netto und Steuer je Steuersatz, wie auf der Rechnung ausgewiesen, jeden Satz einmal"),
});

export type ForeignInvoiceAngaben = z.output<typeof foreignInvoiceAngabenSchema>;

/** Ohne lesbare E-Rechnung bittet der Vorschlag um Handeingabe; mit Angaben stehen die schon da */
const VON_HAND = "; die Angaben bitte von Hand eintragen.";
const AUS_API = "; die Angaben kommen aus der REST-API, bitte prüfen.";

const datum = (iso: string) => iso.split("-").reverse().join(".");
const gilt = (feld: string, api: string, xml: string) =>
  `Die REST-API nennt ${feld} ${api}, die E-Rechnung ${xml}; vorgeschlagen ist der Wert aus der E-Rechnung.`;

type Taxes = ForeignInvoiceProposal["taxes"];
const gleicheSteuer = (a: Taxes, b: Taxes) => a.length === b.length && a.every((x) => b.some((y) => y.rate === x.rate && y.net === x.net && y.tax === x.tax));

/** Was an den Angaben von der E-Rechnung abweicht, als Hinweise; die E-Rechnung bleibt der Vorschlag */
function abweichungen(xml: ForeignInvoiceProposal, angaben: ForeignInvoiceAngaben): string[] {
  const hinweise: string[] = [];
  if (angaben.number !== undefined && angaben.number !== xml.number) hinweise.push(gilt("Nummer", angaben.number, xml.number));
  if (angaben.issueDate !== undefined && angaben.issueDate !== xml.issueDate)
    hinweise.push(gilt("Rechnungsdatum", datum(angaben.issueDate), datum(xml.issueDate)));
  if (angaben.dueDate !== undefined && angaben.dueDate !== xml.dueDate) hinweise.push(gilt("Fälligkeit", datum(angaben.dueDate), datum(xml.dueDate)));
  if (angaben.taxTreatment !== undefined && angaben.taxTreatment !== xml.taxTreatment)
    hinweise.push(gilt("Steuerbehandlung", `„${TAX_TREATMENTS[angaben.taxTreatment].label}“`, `„${TAX_TREATMENTS[xml.taxTreatment].label}“`));
  if (angaben.taxes !== undefined && !gleicheSteuer(angaben.taxes, xml.taxes))
    hinweise.push("Die REST-API nennt andere Beträge je Steuersatz als die E-Rechnung; vorgeschlagen sind die Werte aus der E-Rechnung.");
  if (angaben.contactId !== undefined && xml.contactId !== null && angaben.contactId !== xml.contactId)
    hinweise.push("Die REST-API nennt einen anderen Kunden als den, der zur E-Rechnung passt; vorgeschlagen ist der zur E-Rechnung.");
  return hinweise;
}

/** Der Vorschlag zum Übernehmen mit den Angaben aus der API: ohne E-Rechnung vorgefüllt, mit E-Rechnung nur Hinweise */
export function mitAngaben(proposal: ForeignInvoiceProposal, angaben: ForeignInvoiceAngaben | null): ForeignInvoiceProposal {
  if (!angaben || proposal.cancels) return proposal;
  if (proposal.from !== null) {
    return {
      ...proposal,
      // Den Kunden nennt eine E-Rechnung nur als Namen; passt er zu keinem Kontakt, hilft die Angabe aus dem Fremdsystem
      contactId: proposal.contactId ?? angaben.contactId ?? null,
      warnings: [...proposal.warnings, ...abweichungen(proposal, angaben)],
    };
  }
  return {
    ...proposal,
    ...Object.fromEntries(Object.entries(angaben).filter(([, value]) => value !== undefined)),
    warnings: proposal.warnings.map((w) => (w.endsWith(VON_HAND) ? w.slice(0, -VON_HAND.length) + AUS_API : w)),
  };
}
