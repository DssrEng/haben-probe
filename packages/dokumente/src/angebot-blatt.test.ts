import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeInvoice, EINGEBAUTE_LAYOUTS, layoutVorlagen, wertErlaubt } from "@haben/core";
import { describe, expect, it } from "vitest";
import { type QuoteDocument, quotePdfData } from "./quote.ts";
import { sampleDocument } from "./samples.ts";
import { compileWith, getCompiler, PACKAGE_DIR } from "./typst-compiler.ts";
import { templateInputs } from "./vorlage-eingaben.ts";

// Optionale und alternative Positionen sagen auf dem Blatt, dass sie nicht zur Angebotssumme zählen (#358). Eigene Layouts
// nach Feldvertrag v1 bekommen den Hinweis nur über labels.notInTotal; die Kennzeile tag ist bewusst kürzer (#358).

const hasPoppler = spawnSync("pdftotext", ["-v"]).status === 0;

function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-angebot-"));
  try {
    writeFileSync(join(dir, "beleg.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "beleg.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function angebot() {
  const { seller, buyer, lines } = sampleDocument();
  const doc: QuoteDocument = {
    number: "AN-2026-007",
    issueDate: "2026-10-01",
    validUntil: "2026-10-31",
    seller,
    buyer,
    lines: [lines[0]!, { ...lines[1]!, position: 2, kind: "alternative" as const }, { ...lines[1]!, position: 3, kind: "optional" as const }],
    totals: computeInvoice([lines[0]!], "netto").totals,
  };
  return templateInputs(quotePdfData(doc), doc) as { look: object };
}

const vorkommen = (text: string) => text.replace(/\s+/g, " ").split("nicht in der Angebotssumme").length - 1;

describe.skipIf(!hasPoppler)("Angebot auf dem Blatt (#358)", () => {
  const vorlagen = new Map<string, Record<string, string>>();
  for (const layout of EINGEBAUTE_LAYOUTS) {
    let kombinationen: Record<string, string>[] = [{}];
    for (const option of layout.optionen) {
      kombinationen = kombinationen.flatMap((bisher) =>
        option.werte.filter((wert) => wertErlaubt(wert, bisher)).map((wert) => ({ ...bisher, [option.id]: wert.id })),
      );
    }
    for (const optionen of kombinationen) {
      const beleg = layoutVorlagen(layout, optionen).beleg;
      if (!vorlagen.has(beleg)) vorlagen.set(beleg, optionen);
    }
  }

  it.each([...vorlagen])("%s nennt bei Alternative und optionaler Position, dass sie nicht zählen", (vorlage, optionen) => {
    const daten = angebot();
    const pdf = compileWith(
      getCompiler(),
      join(PACKAGE_DIR, "templates", vorlage),
      { ...daten, look: { ...daten.look, options: optionen } },
      "2026-10-01",
      "Probe",
    );
    expect(vorkommen(pdfText(pdf))).toBe(2);
  });
});
