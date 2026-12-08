/*
 * Einzelüberweisungen der nachgebauten FinTS-Bank (testbank.ts, Speicherstadt/haben#2722): BPD für HKCCS und das Lesen
 * der pain.001, die lib-fints im Auftrag mitschickt. Prüfung des Empfängers (HKVPP) kennt die Testbank nicht.
 */

/** Eine ausgeführte Überweisung, gelesen aus der pain.001 im HKCCS */
export interface FintsTestbankUeberweisung {
  von: string;
  name: string;
  iban: string;
  /** Betrag wie in der Datei: "42.31" */
  betrag: string;
  zweck: string;
  endToEndId: string;
}

/**
 * HICCSS ohne eigene Parameter und HISPAS Version 3 (Einzelabruf ja, national nein, strukturiert nein, Anzahl nein,
 * reservierte Stellen 0) mit pain.001.001.09, Doppelpunkte maskiert (FinTS 3.0, C.10.2.1 und C.10.1)
 */
export const ueberweisungBpd = (r: number) => [
  `HICCSS:{n}:1:${r}+1+1+0`,
  `HISPAS:{n}:3:${r}+1+1+0+J:N:N:N:0:urn?:iso?:std?:iso?:20022?:tech?:xsd?:pain.001.001.09`,
];

/** Wert eines Elements, ohne XML-Parser: Die Datei kommt von lib-fints und ist schlicht aufgebaut */
const xmlWert = (xml: string, element: string) => xml.match(new RegExp(`<${element}[^>]*>([^<]*)<`))?.[1] ?? "";

/** Empfänger, Betrag, Zweck und EndToEndId aus der pain.001 eines HKCCS */
export function ueberweisungLesen(von: string, xml: string): FintsTestbankUeberweisung {
  return {
    von,
    name: xmlWert(xml.slice(xml.indexOf("<Cdtr>")), "Nm"),
    iban: xmlWert(xml.slice(xml.indexOf("<CdtrAcct>")), "IBAN"),
    betrag: xmlWert(xml, "InstdAmt"),
    zweck: xmlWert(xml, "Ustrd"),
    endToEndId: xmlWert(xml, "EndToEndId"),
  };
}
