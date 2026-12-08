import type { Cents } from "@haben/core";
import { isBlankRow, parseCsv } from "../csv.ts";
import { decodeText } from "../decode.ts";
import { normalizeText, parseDate, parseGermanAmount } from "../text.ts";
import { PapierkramExportError } from "./errors.ts";
import type {
  PapierkramBankAccount,
  PapierkramExportBankRow,
  PapierkramExportContact,
  PapierkramExportPaymentRow,
  PapierkramExportTimeRow,
} from "./types.ts";

const LAND: Record<string, string> = {
  deutschland: "DE",
  germany: "DE",
  de: "DE",
  österreich: "AT",
  austria: "AT",
  at: "AT",
  schweiz: "CH",
  switzerland: "CH",
  ch: "CH",
  niederlande: "NL",
  netherlands: "NL",
  nl: "NL",
};

export function landCode(value: string): string {
  const key = normalizeText(value).toLowerCase();
  if (!key) return "DE";
  if (/^[a-z]{2}$/i.test(key)) return key.toUpperCase();
  return LAND[key] ?? "DE";
}

function rowsOf(bytes: Uint8Array, label: string): { header: string[]; rows: string[][] } {
  const text = decodeText(bytes);
  const parsed = parseCsv(text, ";");
  if (parsed.length === 0) throw new PapierkramExportError(`${label}: Datei ist leer.`);
  const header = parsed[0]!.map((h) => h.replace(/^\uFEFF/, "").trim());
  const rows = parsed.slice(1).filter((row) => !isBlankRow(row));
  return { header, rows };
}

function indexOf(header: string[], names: string[]): number {
  const normalized = header.map((h) => h.trim().toLowerCase());
  for (const name of names) {
    const idx = normalized.indexOf(name.toLowerCase());
    if (idx >= 0) return idx;
  }
  return -1;
}

function requireColumn(header: string[], names: string[], label: string): number {
  const idx = indexOf(header, names);
  if (idx < 0) throw new PapierkramExportError(`${label}: Spalte „${names[0]}“ fehlt.`);
  return idx;
}

function cell(row: string[], idx: number): string {
  return normalizeText(row[idx] ?? "");
}

function amountOf(value: string, where: string): Cents {
  const amount = parseGermanAmount(value || "0");
  if (amount === null) throw new PapierkramExportError(`${where}: ungültiger Betrag „${value}“.`);
  return amount;
}

function dateOf(value: string, where: string, required: boolean): string | null {
  if (!normalizeText(value)) {
    if (required) throw new PapierkramExportError(`${where}: Datum fehlt.`);
    return null;
  }
  const date = parseDate(value);
  if (!date) throw new PapierkramExportError(`${where}: ungültiges Datum „${value}“.`);
  return date;
}

function recordOf(header: string[], row: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  header.forEach((name, i) => {
    out[name] = row[i] ?? "";
  });
  return out;
}

function contactArt(value: string): PapierkramExportContact["art"] {
  const key = value.toLowerCase();
  if (key.includes("kunde") && key.includes("lieferant")) return "beide";
  if (key.includes("kunde")) return "kunde";
  if (key.includes("lieferant")) return "lieferant";
  return "unbekannt";
}

/** Liest Kontakte.csv */
export function readKontakteCsv(bytes: Uint8Array): PapierkramExportContact[] {
  const { header, rows } = rowsOf(bytes, "Kontakte.csv");
  const name = requireColumn(header, ["Name"], "Kontakte.csv");
  const art = requireColumn(header, ["Kontaktart"], "Kontakte.csv");
  const nummer = requireColumn(header, ["Kunden-/Lieferantennr.", "Kunden-/Lieferantennr"], "Kontakte.csv");
  const strasse = indexOf(header, ["Straße (Post)", "Straße (Haus)"]);
  const plz = indexOf(header, ["PLZ (Post)", "PLZ (Haus)"]);
  const ort = indexOf(header, ["Stadt (Post)", "Stadt (Haus)"]);
  const land = indexOf(header, ["Land (Post)", "Land"]);
  const email = indexOf(header, ["E-Mail"]);
  const telefon = indexOf(header, ["Telefon"]);
  const ustId = indexOf(header, ["UStID", "USt-IdNr."]);
  const iban = indexOf(header, ["IBAN"]);
  const notiz = indexOf(header, ["Notiz"]);
  return rows.map((row) => ({
    name: cell(row, name),
    art: contactArt(cell(row, art)),
    nummer: cell(row, nummer),
    strasse: strasse >= 0 ? cell(row, strasse) : "",
    plz: plz >= 0 ? cell(row, plz) : "",
    ort: ort >= 0 ? cell(row, ort) : "",
    land: landCode(land >= 0 ? cell(row, land) : ""),
    email: email >= 0 ? cell(row, email) : "",
    telefon: telefon >= 0 ? cell(row, telefon) : "",
    ustId: ustId >= 0 ? cell(row, ustId).replace(/\s+/g, "").toUpperCase() : "",
    iban: iban >= 0 ? cell(row, iban).replace(/\s+/g, "").toUpperCase() : "",
    notiz: notiz >= 0 ? cell(row, notiz) : "",
    raw: recordOf(header, row),
  }));
}

export interface InvoiceCsvRow {
  number: string;
  subject: string;
  customer: string;
  customerNumber: string;
  date: string;
  dueDate: string | null;
  status: string;
  typ: string;
  net: Cents;
  tax: Cents;
  gross: Cents;
  paid: Cents;
  paidDate: string | null;
  note: string;
  draft: boolean;
  raw: Record<string, string>;
}

/** Liest Rechnungen.csv; Entwürfe bleiben mit draft=true in der Liste für die Zählung */
export function readRechnungenCsv(bytes: Uint8Array): InvoiceCsvRow[] {
  const { header, rows } = rowsOf(bytes, "Rechnungen.csv");
  const number = requireColumn(header, ["Rechnungsnr.", "Rechnungsnr"], "Rechnungen.csv");
  const subject = indexOf(header, ["Betreff"]);
  const customer = requireColumn(header, ["Kunde"], "Rechnungen.csv");
  const customerNumber = indexOf(header, ["Kundennummer"]);
  const date = requireColumn(header, ["Datum"], "Rechnungen.csv");
  const due = indexOf(header, ["Fälligkeitsdatum"]);
  const status = requireColumn(header, ["Status"], "Rechnungen.csv");
  const typ = indexOf(header, ["Typ"]);
  const net = requireColumn(header, ["Netto"], "Rechnungen.csv");
  const tax = requireColumn(header, ["USt.", "USt"], "Rechnungen.csv");
  const gross = requireColumn(header, ["Brutto"], "Rechnungen.csv");
  const paid = indexOf(header, ["Bezahlt"]);
  const paidDate = indexOf(header, ["letztes Bezahldatum"]);
  const note = indexOf(header, ["Notiz"]);
  return rows.map((row, i) => {
    const where = `Rechnungen.csv Zeile ${i + 2}`;
    const num = cell(row, number);
    const statusText = cell(row, status);
    const draft = /^entwurf$/i.test(num) || /^entwurf$/i.test(statusText);
    return {
      number: num,
      subject: subject >= 0 ? cell(row, subject) : "",
      customer: cell(row, customer),
      customerNumber: customerNumber >= 0 ? cell(row, customerNumber) : "",
      date: dateOf(cell(row, date), where, true)!,
      dueDate: due >= 0 ? dateOf(cell(row, due), where, false) : null,
      status: statusText,
      typ: typ >= 0 ? cell(row, typ) : "Rechnung",
      net: amountOf(cell(row, net), where),
      tax: amountOf(cell(row, tax), where),
      gross: amountOf(cell(row, gross), where),
      paid: paid >= 0 ? amountOf(cell(row, paid), where) : 0,
      paidDate: paidDate >= 0 ? dateOf(cell(row, paidDate), where, false) : null,
      note: note >= 0 ? cell(row, note) : "",
      draft,
      raw: recordOf(header, row),
    };
  });
}

export interface ExpenseCsvRow {
  number: string;
  subject: string;
  supplier: string;
  date: string;
  dueDate: string | null;
  paidDate: string | null;
  status: string;
  net: Cents;
  tax: Cents;
  gross: Cents;
  privateShare: string;
  provenance: string;
  categories: string;
  note: string;
  raw: Record<string, string>;
}

/** Liest Belege.csv; Beträge bleiben mit Vorzeichen aus der Datei */
export function readBelegeCsv(bytes: Uint8Array): ExpenseCsvRow[] {
  const { header, rows } = rowsOf(bytes, "Belege.csv");
  const number = requireColumn(header, ["Belegnummer"], "Belege.csv");
  const subject = indexOf(header, ["Gegenstand"]);
  const supplier = requireColumn(header, ["Lieferant"], "Belege.csv");
  const date = requireColumn(header, ["Datum"], "Belege.csv");
  const due = indexOf(header, ["Zahlungsfrist"]);
  const paidDate = indexOf(header, ["Zahlung am"]);
  const status = requireColumn(header, ["Status"], "Belege.csv");
  const net = requireColumn(header, ["Netto"], "Belege.csv");
  const tax = requireColumn(header, ["USt.", "USt"], "Belege.csv");
  const gross = requireColumn(header, ["Brutto"], "Belege.csv");
  const privateShare = indexOf(header, ["Privatanteil"]);
  const provenance = indexOf(header, ["Herkunftsort"]);
  const categories = indexOf(header, ["Kategorien"]);
  const note = indexOf(header, ["Notizen", "Notiz"]);
  return rows.map((row, i) => {
    const where = `Belege.csv Zeile ${i + 2}`;
    return {
      number: cell(row, number),
      subject: subject >= 0 ? cell(row, subject) : "",
      supplier: cell(row, supplier),
      date: dateOf(cell(row, date), where, true)!,
      dueDate: due >= 0 ? dateOf(cell(row, due), where, false) : null,
      paidDate: paidDate >= 0 ? dateOf(cell(row, paidDate), where, false) : null,
      status: cell(row, status),
      net: amountOf(cell(row, net), where),
      tax: amountOf(cell(row, tax), where),
      gross: amountOf(cell(row, gross), where),
      privateShare: privateShare >= 0 ? cell(row, privateShare) : "",
      provenance: provenance >= 0 ? cell(row, provenance) : "",
      categories: categories >= 0 ? cell(row, categories) : "",
      note: note >= 0 ? cell(row, note) : "",
      raw: recordOf(header, row),
    };
  });
}

/** Liest Zahlungseingänge.csv (Dateiname mit oder ohne Umlaut) */
export function readZahlungseingaengeCsv(bytes: Uint8Array): PapierkramExportPaymentRow[] {
  const { header, rows } = rowsOf(bytes, "Zahlungseingänge.csv");
  const booking = requireColumn(header, ["Buchung"], "Zahlungseingänge.csv");
  const customerNumber = indexOf(header, ["Kundennummer"]);
  const invoiceNumber = indexOf(header, ["Rechnungsnummer"]);
  const expenseNumber = indexOf(header, ["Belegnummer"]);
  const date = requireColumn(header, ["Datum"], "Zahlungseingänge.csv");
  const amount = requireColumn(header, ["Betrag"], "Zahlungseingänge.csv");
  return rows.map((row, i) => {
    const where = `Zahlungseingänge.csv Zeile ${i + 2}`;
    return {
      booking: cell(row, booking),
      customerNumber: customerNumber >= 0 ? cell(row, customerNumber) : "",
      invoiceNumber: invoiceNumber >= 0 ? cell(row, invoiceNumber) : "",
      expenseNumber: expenseNumber >= 0 ? cell(row, expenseNumber) : "",
      date: dateOf(cell(row, date), where, true)!,
      amount: amountOf(cell(row, amount), where),
      raw: recordOf(header, row),
    };
  });
}

/** Liest Bankverbindungen.csv (ID-Spalte optional; ohne ID nur Name/IBAN für die Vorschau) */
export function readBankverbindungenCsv(bytes: Uint8Array): PapierkramBankAccount[] {
  const { header, rows } = rowsOf(bytes, "Bankverbindungen.csv");
  const name = requireColumn(header, ["Name"], "Bankverbindungen.csv");
  const id = indexOf(header, ["ID", "Bankverbindung-ID", "Bankverbindung ID"]);
  const iban = indexOf(header, ["IBAN"]);
  const bic = indexOf(header, ["BIC"]);
  return rows.map((row) => ({
    id: id >= 0 ? cell(row, id) : "",
    name: cell(row, name),
    iban: iban >= 0 ? cell(row, iban) : "",
    bic: bic >= 0 ? cell(row, bic) : "",
    raw: recordOf(header, row),
  }));
}

/** Liest Zeiteinträge.csv (auch ohne Umlaut im Dateinamen) */
export function readZeiteintraegeCsv(bytes: Uint8Array): PapierkramExportTimeRow[] {
  const { header, rows } = rowsOf(bytes, "Zeiteinträge.csv");
  const date = requireColumn(header, ["Datum"], "Zeiteinträge.csv");
  const begin = indexOf(header, ["Beginn"]);
  const end = indexOf(header, ["Ende"]);
  const duration = requireColumn(header, ["Dauer (hh:mm)", "Dauer"], "Zeiteinträge.csv");
  const billableDuration = indexOf(header, ["Dauer (abrechenbar) (hh:mm)", "Dauer (abrechenbar)"]);
  const nonBillable = indexOf(header, ["Nicht-Abrechenbar", "Nicht abrechenbar"]);
  const customer = requireColumn(header, ["Kunde"], "Zeiteinträge.csv");
  const project = indexOf(header, ["Projekt"]);
  const task = indexOf(header, ["Aufgabe"]);
  const service = indexOf(header, ["Dienstleistung"]);
  const hourlyRate = indexOf(header, ["Preis pro Stunde"]);
  const comment = indexOf(header, ["Kommentar"]);
  return rows.map((row, i) => {
    const where = `Zeiteinträge.csv Zeile ${i + 2}`;
    return {
      date: dateOf(cell(row, date), where, true)!,
      begin: begin >= 0 ? cell(row, begin) : "",
      end: end >= 0 ? cell(row, end) : "",
      duration: cell(row, duration),
      billableDuration: billableDuration >= 0 ? cell(row, billableDuration) : "",
      nonBillable: nonBillable >= 0 && /^(ja|yes|true|1)$/i.test(cell(row, nonBillable)),
      customer: cell(row, customer),
      project: project >= 0 ? cell(row, project) : "",
      task: task >= 0 ? cell(row, task) : "",
      service: service >= 0 ? cell(row, service) : "",
      hourlyRate: hourlyRate >= 0 ? cell(row, hourlyRate) : "",
      comment: comment >= 0 ? cell(row, comment) : "",
      raw: recordOf(header, row),
    };
  });
}

/** Rohzeilen aus Waren_oder_Dienstleistungen.csv */
export interface WarenCsvRow {
  name: string;
  number: string;
  detail: string;
  unit: string;
  net: string;
  taxRate: string;
  raw: Record<string, string>;
}

/** Liest Waren_oder_Dienstleistungen.csv */
export function readWarenCsv(bytes: Uint8Array): WarenCsvRow[] {
  const { header, rows } = rowsOf(bytes, "Waren_oder_Dienstleistungen.csv");
  const name = requireColumn(header, ["Name"], "Waren_oder_Dienstleistungen.csv");
  const number = indexOf(header, ["Artikelnummer"]);
  const detail = indexOf(header, ["Beschreibung"]);
  const unit = indexOf(header, ["Einheitbezeichnung Einzel", "Einheit"]);
  const net = requireColumn(header, ["Netto-Preis", "Nettopreis", "Netto"], "Waren_oder_Dienstleistungen.csv");
  const taxRate = requireColumn(header, ["USt.-Satz", "USt.-Satz.", "USt-Satz", "Steuersatz"], "Waren_oder_Dienstleistungen.csv");
  return rows.map((row) => ({
    name: cell(row, name),
    number: number >= 0 ? cell(row, number) : "",
    detail: detail >= 0 ? cell(row, detail) : "",
    unit: unit >= 0 ? cell(row, unit) : "",
    net: cell(row, net),
    taxRate: cell(row, taxRate),
    raw: recordOf(header, row),
  }));
}

export interface AngebotCsvRow {
  number: string;
  subject: string;
  customer: string;
  customerNumber: string;
  date: string;
  sentDate: string | null;
  status: string;
  typ: string;
  net: Cents;
  tax: Cents;
  gross: Cents;
  note: string;
  raw: Record<string, string>;
}

/** Liest Angebote.csv */
export function readAngeboteCsv(bytes: Uint8Array): AngebotCsvRow[] {
  const { header, rows } = rowsOf(bytes, "Angebote.csv");
  const number = requireColumn(header, ["Angebots-Nr.", "Angebots-Nr", "Angebotsnr."], "Angebote.csv");
  const subject = indexOf(header, ["Betreff"]);
  const customer = requireColumn(header, ["Kunde"], "Angebote.csv");
  const customerNumber = indexOf(header, ["Kundennummer"]);
  const date = requireColumn(header, ["Datum"], "Angebote.csv");
  const sent = indexOf(header, ["Sendungsdatum"]);
  const status = requireColumn(header, ["Status"], "Angebote.csv");
  const typ = indexOf(header, ["Typ"]);
  const net = requireColumn(header, ["Netto"], "Angebote.csv");
  const tax = requireColumn(header, ["USt.", "USt"], "Angebote.csv");
  const gross = requireColumn(header, ["Brutto"], "Angebote.csv");
  const note = indexOf(header, ["Notiz"]);
  return rows.map((row, i) => {
    const where = `Angebote.csv Zeile ${i + 2}`;
    return {
      number: cell(row, number),
      subject: subject >= 0 ? cell(row, subject) : "",
      customer: cell(row, customer),
      customerNumber: customerNumber >= 0 ? cell(row, customerNumber) : "",
      date: dateOf(cell(row, date), where, true)!,
      sentDate: sent >= 0 ? dateOf(cell(row, sent), where, false) : null,
      status: cell(row, status),
      typ: typ >= 0 ? cell(row, typ) : "Angebot",
      net: amountOf(cell(row, net), where),
      tax: amountOf(cell(row, tax), where),
      gross: amountOf(cell(row, gross), where),
      note: note >= 0 ? cell(row, note) : "",
      raw: recordOf(header, row),
    };
  });
}

export interface LieferscheinCsvRow {
  number: string;
  subject: string;
  customer: string;
  customerNumber: string;
  date: string;
  sentDate: string | null;
  status: string;
  raw: Record<string, string>;
}

/** Liest Lieferscheine.csv (ohne Beträge) */
export function readLieferscheineCsv(bytes: Uint8Array): LieferscheinCsvRow[] {
  const { header, rows } = rowsOf(bytes, "Lieferscheine.csv");
  const number = requireColumn(header, ["Lieferschein-Nr.", "Lieferschein-Nr", "Lieferscheinnr."], "Lieferscheine.csv");
  const subject = indexOf(header, ["Betreff"]);
  const customer = requireColumn(header, ["Kunde"], "Lieferscheine.csv");
  const customerNumber = indexOf(header, ["Kundennummer"]);
  const date = requireColumn(header, ["Datum"], "Lieferscheine.csv");
  const sent = indexOf(header, ["Sendungsdatum"]);
  const status = requireColumn(header, ["Status"], "Lieferscheine.csv");
  return rows.map((row, i) => {
    const where = `Lieferscheine.csv Zeile ${i + 2}`;
    return {
      number: cell(row, number),
      subject: subject >= 0 ? cell(row, subject) : "",
      customer: cell(row, customer),
      customerNumber: customerNumber >= 0 ? cell(row, customerNumber) : "",
      date: dateOf(cell(row, date), where, true)!,
      sentDate: sent >= 0 ? dateOf(cell(row, sent), where, false) : null,
      status: cell(row, status),
      raw: recordOf(header, row),
    };
  });
}

export interface MahnungCsvRow {
  number: string;
  subject: string;
  level: string;
  customer: string;
  customerNumber: string;
  invoiceNumber: string;
  invoiceDate: string | null;
  invoiceDue: string | null;
  invoiceAmount: string;
  date: string;
  dueDate: string | null;
  sentDate: string | null;
  status: string;
  raw: Record<string, string>;
}

/** Liest Mahnungen.csv (gemischte Datums-/Betragsformate) */
export function readMahnungenCsv(bytes: Uint8Array): MahnungCsvRow[] {
  const { header, rows } = rowsOf(bytes, "Mahnungen.csv");
  const number = requireColumn(header, ["Mahnungs-Nr.", "Mahnungs-Nr", "Mahnungsnr."], "Mahnungen.csv");
  const subject = indexOf(header, ["Betreff"]);
  const level = indexOf(header, ["Level"]);
  const customer = requireColumn(header, ["Kunde"], "Mahnungen.csv");
  const customerNumber = indexOf(header, ["Kundennummer"]);
  const invoiceNumber = indexOf(header, ["Rechnungsnummer"]);
  const invoiceDate = indexOf(header, ["Rechnungsdatum"]);
  const invoiceDue = indexOf(header, ["Rechnungsfirst", "Rechnungsfrist"]);
  const invoiceAmount = indexOf(header, ["Rechnungsbetrag"]);
  const date = requireColumn(header, ["Datum"], "Mahnungen.csv");
  const dueDate = indexOf(header, ["Fälligkeitsdatum"]);
  const sent = indexOf(header, ["Sendungsdatum"]);
  const status = requireColumn(header, ["Status"], "Mahnungen.csv");
  return rows.map((row, i) => {
    const where = `Mahnungen.csv Zeile ${i + 2}`;
    return {
      number: cell(row, number),
      subject: subject >= 0 ? cell(row, subject) : "",
      level: level >= 0 ? cell(row, level) : "",
      customer: cell(row, customer),
      customerNumber: customerNumber >= 0 ? cell(row, customerNumber) : "",
      invoiceNumber: invoiceNumber >= 0 ? cell(row, invoiceNumber) : "",
      invoiceDate: invoiceDate >= 0 ? dateOf(cell(row, invoiceDate), where, false) : null,
      invoiceDue: invoiceDue >= 0 ? dateOf(cell(row, invoiceDue), where, false) : null,
      invoiceAmount: invoiceAmount >= 0 ? cell(row, invoiceAmount) : "",
      date: dateOf(cell(row, date), where, true)!,
      dueDate: dueDate >= 0 ? dateOf(cell(row, dueDate), where, false) : null,
      sentDate: sent >= 0 ? dateOf(cell(row, sent), where, false) : null,
      status: cell(row, status),
      raw: recordOf(header, row),
    };
  });
}

/** Liest Kontoumsätze.csv (auch ohne Umlaut im Dateinamen) */
export function readKontoumsaetzeCsv(bytes: Uint8Array): PapierkramExportBankRow[] {
  const { header, rows } = rowsOf(bytes, "Kontoumsätze.csv");
  const status = requireColumn(header, ["Status"], "Kontoumsätze.csv");
  const amount = requireColumn(header, ["Zahlungswert"], "Kontoumsätze.csv");
  const currency = requireColumn(header, ["Zahlungswährung", "Zahlungswaehrung"], "Kontoumsätze.csv");
  const cancelled = indexOf(header, ["Storniert"]);
  const instref = indexOf(header, ["Instref"]);
  const purpose = indexOf(header, ["Verwendungszweck"]);
  const counterpartyName = indexOf(header, ["Absender-Name"]);
  const counterpartyIban = indexOf(header, ["Absender-IBAN"]);
  const accountId = requireColumn(header, ["Bankverbindung-ID", "Bankverbindung ID"], "Kontoumsätze.csv");
  const date = requireColumn(header, ["Buchungsdatum"], "Kontoumsätze.csv");
  const valueDate = indexOf(header, ["Valuta"]);
  const balanceAt = indexOf(header, ["Saldo-Zeitpunkt"]);
  const importedAt = indexOf(header, ["Importierungsdatum"]);
  return rows.map((row, i) => {
    const where = `Kontoumsätze.csv Zeile ${i + 2}`;
    return {
      status: cell(row, status),
      amount: amountOf(cell(row, amount), where),
      currency: cell(row, currency) || "EUR",
      cancelled: cancelled >= 0 && /^(ja|yes|true|1)$/i.test(cell(row, cancelled)),
      instref: instref >= 0 ? cell(row, instref) : "",
      purpose: purpose >= 0 ? cell(row, purpose) : "",
      counterpartyName: counterpartyName >= 0 ? cell(row, counterpartyName) : "",
      counterpartyIban: counterpartyIban >= 0 ? cell(row, counterpartyIban) : "",
      accountId: cell(row, accountId),
      date: dateOf(cell(row, date), where, true)!,
      valueDate: valueDate >= 0 ? dateOf(cell(row, valueDate), where, false) : null,
      balanceAt: balanceAt >= 0 ? cell(row, balanceAt) : "",
      importedAt: importedAt >= 0 ? cell(row, importedAt) : "",
      raw: recordOf(header, row),
    };
  });
}
