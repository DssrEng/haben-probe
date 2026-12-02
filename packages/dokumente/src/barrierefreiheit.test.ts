import { EINGEBAUTE_LAYOUTS, layoutVarianten } from "@haben/core";
import { describe, expect, it } from "vitest";
import { buildDunningPdf } from "./dunning.ts";
import { BEISPIEL_PNG } from "./layout-beispiele.ts";
import { renderInvoicePdf } from "./pdf.ts";
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import { lesbar } from "./test-pdf.ts";

/*
 * Getaggtes PDF (#2399): Der Titel des Belegs ist eine Überschrift H1, das Logo trägt den Firmennamen als Alternativtext,
 * der GiroCode seinen Namen. Briefpapier und Entwurfsvermerk stehen im Hinter- bzw. Vordergrund der Seite und damit nicht
 * im Strukturbaum. Dass sich das Aussehen dabei nicht ändert, zeigen die übrigen Tests der Vorlagen.
 */

const logo = { data: BEISPIEL_PNG, format: "png" as const };
const mahnung = {
  level: 1 as const,
  date: "2026-10-15",
  dueDate: "2026-10-25",
  seller: sampleSeller,
  buyer: sampleBuyer,
  invoice: { number: "2026-034", issueDate: "2026-10-02", dueDate: "2026-10-16" },
  amounts: { open: 119_000, fee: 0, flatFee: 0, interest: 0, interestRate: 0, interestDays: 0, total: 119_000 },
  intro: "Bitte zahlen.",
  closing: "",
};

describe("Strukturbaum der Belege", () => {
  it("Rechnung: Titel als H1, Logo mit Firmennamen, GiroCode benannt; das Briefpapier ist kein Bild im Baum", async () => {
    const pdf = renderInvoicePdf({ ...sampleDocument(), logo, background: logo });
    expect(await lesbar(pdf)).toEqual({ h1: ["Rechnung"], bilder: [sampleSeller.name, "GiroCode"] });
  });

  it("Mahnung: Titel als H1, Logo mit Firmennamen", async () => {
    const { h1, bilder } = await lesbar(buildDunningPdf({ ...mahnung, logo }));
    expect(h1).toEqual(["Zahlungserinnerung"]);
    expect(bilder[0]).toBe(sampleSeller.name);
    expect(bilder).not.toContain(null);
  });

  const faelle = EINGEBAUTE_LAYOUTS.flatMap((layout) =>
    layoutVarianten(layout).map((optionen) => [`${layout.id} ${JSON.stringify(optionen)}`, { id: layout.id, optionen }] as const),
  );

  // Elegant setzt die Nummer mit in den Betreff, der dann ganz die Überschrift ist
  it.each(faelle)("Layout %s: genau eine H1 mit dem Titel, jedes Bild mit Alternativtext", async (_name, layout) => {
    for (const [pdf, titel] of [
      [renderInvoicePdf({ ...sampleDocument(), logo, layout }), "Rechnung"],
      [buildDunningPdf({ ...mahnung, logo, layout }), "Zahlungserinnerung"],
    ] as const) {
      const { h1, bilder } = await lesbar(pdf);
      expect(h1).toHaveLength(1);
      expect(h1[0]).toMatch(new RegExp(`^${titel}( .+)?$`));
      expect(bilder).toContain(sampleSeller.name);
      expect(bilder).not.toContain(null);
    }
  });
});
