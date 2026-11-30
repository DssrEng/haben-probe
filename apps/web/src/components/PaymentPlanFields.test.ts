import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PaymentPlanFields, parsePlanRows, type PlanRowState } from "./PaymentPlanFields.tsx";

const zeile = (kind: PlanRowState["kind"], value: string): PlanRowState => ({ key: 1, label: " Anzahlung ", kind, value, due: " bei Auftrag " });

describe("parsePlanRows", () => {
  it("liest Prozent als Basispunkte und Beträge als Cent", () => {
    expect(parsePlanRows([zeile("prozent", "30"), zeile("betrag", "1.500,00"), zeile("rest", "")])).toEqual({
      rows: [
        { label: "Anzahlung", due: "bei Auftrag", share: { kind: "prozent", value: 3000 } },
        { label: "Anzahlung", due: "bei Auftrag", share: { kind: "betrag", value: 150_000 } },
        { label: "Anzahlung", due: "bei Auftrag", share: { kind: "rest" } },
      ],
      valid: true,
    });
  });

  it.each([
    ["prozent", "0"],
    ["prozent", "100,01"],
    ["prozent", "abc"],
    ["betrag", "0"],
    ["betrag", "-5"],
    ["betrag", "abc"],
  ] as const)("%s „%s“ ist ungültig", (kind, value) => {
    expect(parsePlanRows([zeile(kind, value)]).valid).toBe(false);
  });

  it("liest den Anteil wie jedes Prozentfeld, auch mit „%“ und Dezimalpunkt (#1222)", () => {
    expect(parsePlanRows([zeile("prozent", "30 %")]).rows[0]?.share).toEqual({ kind: "prozent", value: 3000 });
    expect(parsePlanRows([zeile("prozent", "33.33")]).rows[0]?.share).toEqual({ kind: "prozent", value: 3333 });
  });

  it("100 % ist gültig, ein Betrag hat keine Obergrenze", () => {
    expect(parsePlanRows([zeile("prozent", "100")]).valid).toBe(true);
    expect(parsePlanRows([zeile("betrag", "250,00")]).valid).toBe(true);
  });
});

describe("+ Zahlung hinzufügen bei der Höchstzahl (#2233)", () => {
  const html = (zahlungen: number) =>
    renderToStaticMarkup(
      createElement(PaymentPlanFields, {
        id: "plan",
        rows: Array.from({ length: zahlungen }, (_, i) => ({ ...zeile(i === zahlungen - 1 ? "rest" : "prozent", "5"), key: i })),
        onChange: () => undefined,
      }),
    );
  const knopf = (markup: string) => markup.match(/<button[^>]*>\+ Zahlung hinzufügen<\/button>/)?.[0] ?? "";

  it("bei 12 Zahlungen gesperrt und zeigt per aria-describedby auf den sichtbaren Grund", () => {
    const markup = html(12);
    const id = knopf(markup).match(/aria-describedby="([^"]+)"/)?.[1];
    expect(knopf(markup)).toMatch(/disabled/);
    expect(markup.match(new RegExp(`id="${id}"[^>]*>([^<]*)<`))?.[1]).toBe("Höchstens 12 Zahlungen.");
  });

  it("darunter frei, ohne den Satz", () => {
    const markup = html(11);
    expect(knopf(markup)).not.toMatch(/disabled|aria-describedby/);
    expect(markup).not.toContain("Höchstens 12 Zahlungen.");
  });
});
