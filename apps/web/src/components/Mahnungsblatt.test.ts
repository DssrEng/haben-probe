import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_DESIGN } from "@haben/core";
import { describe, expect, it, vi } from "vitest";

// Nur was das Blatt der Mahnung an den Server gibt und was darüber steht: Server-Funktionen und Blatt bleiben draußen
const gerendert: { input: { design: object }; hinweis: ReactElement; revision: string | null; probe?: boolean }[] = [];
vi.mock("../server/functions/dunning.ts", () => ({ renderDunningPreview: () => undefined }));
vi.mock("../server/functions/logo.ts", () => ({ saveLetterheadDesign: () => undefined }));
vi.mock("./RenderedSheet.tsx", () => ({
  RenderedSheet: (props: (typeof gerendert)[number]) => {
    gerendert.push(props);
    return null;
  },
}));

const { Mahnungsblatt } = await import("./Mahnungsblatt.tsx");

describe("Blatt der Mahnung in der Vorschau", () => {
  it("setzt das Blatt mit den ungespeicherten Änderungen samt Probe der Schrift und nennt die Probe darüber", () => {
    const draft = { vorschau: { accent: "#1D4E89", font: "lora" }, geprobt: { font: "lora" }, design: DEFAULT_DESIGN };
    const input = { invoiceId: "r1", level: 1 } as unknown as Parameters<typeof Mahnungsblatt>[0]["input"];
    renderToStaticMarkup(createElement(Mahnungsblatt, { input, logo: null, draft: draft as unknown as Parameters<typeof Mahnungsblatt>[0]["draft"] }));
    const blatt = gerendert.at(-1)!;
    expect(blatt.input.design).toEqual({ accent: "#1D4E89", font: "lora" });
    expect(renderToStaticMarkup(blatt.hinweis)).toContain("Probe: Lora.");
    // Während der Probe setzt das Blatt auch auf einem langsamen Rechner selbst neu
    expect(blatt.probe).toBe(true);
  });

  it("setzt nach dem Speichern neu, auch wenn die Änderungen wieder leer sind wie vorher", () => {
    const input = { invoiceId: "r1", level: 1 } as unknown as Parameters<typeof Mahnungsblatt>[0]["input"];
    const blatt = (design: object) => {
      const draft = { vorschau: {}, geprobt: null, design } as unknown as Parameters<typeof Mahnungsblatt>[0]["draft"];
      renderToStaticMarkup(createElement(Mahnungsblatt, { input, logo: "logo", draft }));
      return gerendert.at(-1)!.revision;
    };
    expect(blatt(DEFAULT_DESIGN)).not.toBe(blatt({ ...DEFAULT_DESIGN, font: "lora" }));
  });
});
