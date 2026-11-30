import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_DESIGN } from "@haben/core";
import { describe, expect, it, vi } from "vitest";

// Nur die Positionen, die die Vorschau an den Server gibt: Server-Funktion und Blatt bleiben draußen
const gerendert: { lines: { description: string; heading: string; subtotalAfter: boolean; hidePrice: boolean }[]; design: object }[] = [];
const revisionen: (string | null)[] = [];
const proben: (boolean | undefined)[] = [];
vi.mock("../server/functions/invoices.ts", () => ({ renderDocumentPreview: () => undefined }));
vi.mock("../server/functions/logo.ts", () => ({ saveLetterheadDesign: () => undefined }));
vi.mock("./RenderedSheet.tsx", () => ({
  RenderedSheet: ({ input, revision, probe }: { input: (typeof gerendert)[number]; revision: string | null; probe?: boolean }) => {
    gerendert.push(input);
    revisionen.push(revision);
    proben.push(probe);
    return null;
  },
}));

const { InvoiceEditorPreview } = await import("./InvoiceEditorPreview.tsx");

/** Entwurf der Gestaltung, wie useDesignDraft ihn liefert; das Blatt liest nur `vorschau`, der Hinweis `geprobt` und `design` */
const entwurf = (vorschau: object = {}, geprobt: object | null = null, design: object = DEFAULT_DESIGN) =>
  ({ vorschau, geprobt, design }) as unknown as Parameters<typeof InvoiceEditorPreview>[0]["design"];

const zeile = (description: string, layout: { heading?: string; subtotalAfter?: boolean; hidePrice?: boolean; valid?: boolean } = {}) => ({
  description,
  detail: "",
  itemNumber: "",
  quantity: 1000,
  unit: "Psch.",
  unitPrice: 80_000,
  taxRate: 1900,
  discount: null,
  kind: null,
  arbeitskosten: false,
  heading: "",
  subtotalAfter: false,
  hidePrice: false,
  valid: true,
  ...layout,
});

describe("Vorschau im Editor (#2084)", () => {
  it("gibt die Gliederung einer unvollständigen Position wie beim Speichern an ihre Nachbarn", () => {
    gerendert.length = 0;
    const input = {
      kind: "rechnung",
      lines: [
        zeile("", { heading: "Paket Website", hidePrice: true, valid: false }),
        zeile("Gestaltung", { hidePrice: true }),
        zeile("Schulung", { subtotalAfter: true, valid: false }),
      ],
    } as unknown as Parameters<typeof InvoiceEditorPreview>[0]["input"];
    renderToStaticMarkup(createElement(InvoiceEditorPreview, { input, alreadyPaid: false, revision: null, design: entwurf() }));
    expect(gerendert.at(-1)!.lines.map(({ description, heading, subtotalAfter, hidePrice }) => ({ description, heading, subtotalAfter, hidePrice }))).toEqual([
      { description: "Gestaltung", heading: "Paket Website", subtotalAfter: true, hidePrice: true },
    ]);
  });

  it("setzt das Blatt mit den ungespeicherten Änderungen samt Probe der Schrift", () => {
    gerendert.length = 0;
    const input = { kind: "rechnung", lines: [zeile("Gestaltung")] } as unknown as Parameters<typeof InvoiceEditorPreview>[0]["input"];
    renderToStaticMarkup(
      createElement(InvoiceEditorPreview, {
        input,
        alreadyPaid: false,
        revision: null,
        design: entwurf({ accent: "#1D4E89", font: "lora" }, { font: "lora" }),
      }),
    );
    expect(gerendert.at(-1)!.design).toEqual({ accent: "#1D4E89", font: "lora" });
  });

  it("setzt nach dem Speichern neu, auch wenn die Änderungen wieder leer sind wie vorher", () => {
    // Vor der Wahl und nach dem Speichern von Lora schickt das Blatt dieselben (leeren) Änderungen; nur der gespeicherte Stand unterscheidet sie
    const input = { kind: "rechnung", lines: [zeile("Gestaltung")] } as unknown as Parameters<typeof InvoiceEditorPreview>[0]["input"];
    revisionen.length = 0;
    renderToStaticMarkup(createElement(InvoiceEditorPreview, { input, alreadyPaid: false, revision: "logo", design: entwurf({}, null, DEFAULT_DESIGN) }));
    renderToStaticMarkup(
      createElement(InvoiceEditorPreview, { input, alreadyPaid: false, revision: "logo", design: entwurf({}, null, { ...DEFAULT_DESIGN, font: "lora" }) }),
    );
    expect(revisionen[0]).not.toBe(revisionen[1]);
  });

  it("sagt dem Blatt, wann es eine Probe zeigt, damit es auch auf einem langsamen Rechner selbst neu setzt", () => {
    const input = { kind: "rechnung", lines: [zeile("Gestaltung")] } as unknown as Parameters<typeof InvoiceEditorPreview>[0]["input"];
    proben.length = 0;
    renderToStaticMarkup(
      createElement(InvoiceEditorPreview, { input, alreadyPaid: false, revision: null, design: entwurf({ font: "lora" }, { font: "lora" }) }),
    );
    renderToStaticMarkup(createElement(InvoiceEditorPreview, { input, alreadyPaid: false, revision: null, design: entwurf() }));
    expect(proben).toEqual([true, false]);
  });
  it("Wahl der geprobten Schrift: dasselbe Blatt wie während der Probe, kein neuer Stand (Review Runde 3)", () => {
    // Probe: Lora nur geprobt. Danach mit Klick oder Enter gewählt (die Liste bleibt neben dem Blatt offen). Das Blatt ist
    // in beiden Fällen dasselbe; useRenderedSheet erkennt das gemerkte Blatt nur am Schlüssel [input, revision]
    const input = { kind: "rechnung", lines: [zeile("Gestaltung")] } as unknown as Parameters<typeof InvoiceEditorPreview>[0]["input"];
    gerendert.length = 0;
    revisionen.length = 0;
    renderToStaticMarkup(
      createElement(InvoiceEditorPreview, { input, alreadyPaid: false, revision: "logo", design: entwurf({ font: "lora" }, { font: "lora" }, DEFAULT_DESIGN) }),
    );
    renderToStaticMarkup(
      createElement(InvoiceEditorPreview, {
        input,
        alreadyPaid: false,
        revision: "logo",
        design: entwurf({ font: "lora" }, null, { ...DEFAULT_DESIGN, font: "lora" }),
      }),
    );
    const schluessel = gerendert.map((eingabe, i) => JSON.stringify([eingabe, revisionen[i]]));
    expect(schluessel[1]).toBe(schluessel[0]);
  });
});
