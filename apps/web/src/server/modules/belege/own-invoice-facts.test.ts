import { detectOwnInvoice, type TextLine } from "@haben/core";
import { describe, expect, it } from "vitest";
import { ownCompanyOf } from "./own-invoice-facts.ts";
import { ownSeller } from "./own-invoice-fixtures.ts";

/*
 * TDD-Review PR #2091: Mit einer Anschrift auf Belegen (#923) steht in der Absenderzeile der eigenen Rechnung deren PLZ,
 * nicht die aus den Firmendaten. Die Erkennung eigener Rechnungen beim Beleg-Upload muss sie trotzdem als Absender lesen.
 * Daten erfunden.
 */
const line = (text: string, top: number, left = 0.1): TextLine => ({ page: 1, text, top, left });

const firma = {
  ...ownSeller,
  bundesland: "BW",
  belegAdresszusatz: "c/o Musterbüro#12",
  belegStrasse: "Brühl 1",
  belegPlz: "04109",
  belegOrt: "Leipzig",
};

/** Eigene Rechnung mit der Anschrift auf Belegen in Absenderzeile und Fußzeile, wie Haben sie setzt (senderLine, footerColumns) */
const eigeneRechnung: TextLine[] = [
  line(`${ownSeller.name} · c/o Musterbüro#12 · Brühl 1 · 04109 Leipzig`, 0.16),
  line("Kunde AG", 0.19),
  line("Hauptstraße 5", 0.21),
  line("10115 Berlin", 0.23),
  line("Rechnung RE-2026-042", 0.35),
  line(`${ownSeller.name} Commerzbank Steuernummer ${ownSeller.steuernummer}`, 0.9),
  line(`c/o Musterbüro#12 IBAN DE89 3704 0044 0532 0130 00 USt-IdNr. ${ownSeller.ustId}`, 0.92),
];

describe("Eigene Rechnung mit Anschrift auf Belegen erkennen (#923)", () => {
  it("liest die Absenderzeile mit der PLZ der Anschrift auf Belegen als Absender, nicht als Empfänger", () => {
    const verdict = detectOwnInvoice({ lines: eigeneRechnung }, ownCompanyOf(firma));
    expect({ level: verdict.level, dagegen: verdict.signals.filter((s) => s.direction === "foreign").map((s) => s.reason) }).toEqual({
      level: "sicher",
      dagegen: [],
    });
  });
});
