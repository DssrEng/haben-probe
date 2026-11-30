import { XMLParser, XMLValidator } from "fast-xml-parser";
import { EInvoiceParseError } from "./lesen-baum.ts";
import { parseCii } from "./lesen-cii.ts";
import { decodeXmlBytes, extractEmbeddedXml } from "./lesen-pdf.ts";
import type { IncomingInvoice } from "./lesen-typen.ts";
import { parseUbl } from "./lesen-ubl.ts";

/*
 * Eingehende E-Rechnungen lesen: XRechnung als CII oder UBL, ZUGFeRD 1/2 und Factur-X aus dem PDF. Das Ergebnis enthält,
 * was eine Buchhaltung für einen Beleg braucht (Verkäufer, Nummer, Daten, Beträge je Steuersatz, Positionen), nicht alle
 * Felder der EN 16931. Beträge exakt in Cent; mehr als zwei Nachkommastellen bei Summen sind ein Fehler.
 */

export { EInvoiceParseError, parseDecimal } from "./lesen-baum.ts";
export { decodeXmlBytes, extractEmbeddedXml, MAX_EMBEDDED_ATTEMPTS, MAX_EMBEDDED_BYTES } from "./lesen-pdf.ts";
export type * from "./lesen-typen.ts";

/** Ergebnis von tryParseEInvoiceXml: die Rechnung oder die Meldung, warum sie sich nicht lesen ließ */
export type EInvoiceReadResult = { ok: true; value: IncomingInvoice } | { ok: false; error: string };

const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  trimValues: true,
  // dekodiert auch numerische Zeichenreferenzen (&#252;)
  htmlEntities: true,
});

/**
 * Liest eine E-Rechnung im Format CII (ZUGFeRD 1/2, Factur-X, XRechnung) oder UBL (Invoice, CreditNote).
 * EInvoiceParseError: kein XML, keine E-Rechnung, Pflichtangabe fehlt oder Betrag unlesbar.
 */
export function parseEInvoiceXml(xml: string): IncomingInvoice {
  const source = xml.replace(/^﻿/, "");
  const valid = XMLValidator.validate(source);
  if (valid !== true) {
    throw new EInvoiceParseError(`Kein gültiges XML (Zeile ${valid.err.line}): ${valid.err.msg}`);
  }
  let tree: Record<string, unknown>;
  try {
    tree = parser.parse(source) as Record<string, unknown>;
  } catch (error) {
    throw new EInvoiceParseError(`XML konnte nicht gelesen werden: ${(error as Error).message}`);
  }
  const rootName = Object.keys(tree).find((key) => !key.startsWith("?") && !key.startsWith("#"));
  const root = rootName ? tree[rootName] : undefined;
  switch (rootName) {
    case "CrossIndustryInvoice":
    case "CrossIndustryDocument":
      return finish(parseCii(root));
    case "Invoice":
    case "CreditNote":
      return finish(parseUbl(root, rootName === "CreditNote"));
    default:
      throw new EInvoiceParseError(rootName ? `Unbekanntes XML-Format <${rootName}>: keine E-Rechnung (CII oder UBL)` : "Leeres XML-Dokument");
  }
}

/** Wie parseEInvoiceXml, aber die Meldung eines EInvoiceParseError als Wert statt als Ausnahme */
export function tryParseEInvoiceXml(xml: string): EInvoiceReadResult {
  try {
    return { ok: true, value: parseEInvoiceXml(xml) };
  } catch (error) {
    if (error instanceof EInvoiceParseError) return { ok: false, error: error.message };
    throw error;
  }
}

/** Gutschriften negativ */
function finish(invoice: IncomingInvoice): IncomingInvoice {
  if (!invoice.isCreditNote) return invoice;
  const neg = (value: number) => -value || 0;
  return {
    ...invoice,
    taxes: invoice.taxes.map((t) => ({ ...t, base: neg(t.base), tax: neg(t.tax) })),
    net: neg(invoice.net),
    tax: neg(invoice.tax),
    gross: neg(invoice.gross),
    duePayable: neg(invoice.duePayable),
    lines: invoice.lines.map((line) => ({ ...line, net: neg(line.net) })),
  };
}

function looksLikePdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}

/**
 * Liest eine hochgeladene Datei als E-Rechnung.
 * null: PDF ohne eingebettete Rechnungs-XML, Bild oder sonstige Datei.
 * EInvoiceParseError: XML, das sich nicht als E-Rechnung lesen lässt.
 */
export async function readEInvoice(file: {
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
}): Promise<{ invoice: IncomingInvoice; xml: string; source: "zugferd" | "xrechnung" } | null> {
  const mime = file.mimeType.toLowerCase();
  // Als XML angegeben: der Inhalt entscheidet nicht, sonst wäre „%PDF-“ im Text ein PDF
  if (mime === "application/pdf" || (!mime.includes("xml") && looksLikePdf(file.bytes))) {
    const embedded = await extractEmbeddedXml(file.bytes);
    if (!embedded) return null;
    return { invoice: parseEInvoiceXml(embedded.xml), xml: embedded.xml, source: "zugferd" };
  }
  if (mime.startsWith("image/")) return null;
  const xmlLike = mime.includes("xml") || file.filename.toLowerCase().endsWith(".xml");
  const xml = decodeXmlBytes(file.bytes);
  if (!xmlLike && !xml.trimStart().startsWith("<")) return null;
  return { invoice: parseEInvoiceXml(xml), xml, source: "xrechnung" };
}
