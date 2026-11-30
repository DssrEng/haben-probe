import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Link als <a> mit Ziel in href (wie Ledger.test.ts)
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params }: { children: ReactNode; to: string; params?: { id: string } }) =>
    createElement("a", { href: to.replace("$id", params?.id ?? "") }, children),
}));
import { KassenzeileText } from "./-kasse-zeile.tsx";

const zeile = (z: { invoiceId?: string; documentId?: string }) => ({ invoiceId: null, documentId: null, text: "Text der Zeile", ...z });
const html = (z: ReturnType<typeof zeile>) => renderToStaticMarkup(createElement(KassenzeileText, { zeile: z, rolle: "inhaber" }));

describe("Text einer Kassenzeile führt zu Rechnung oder Beleg (#2270)", () => {
  it("Bareinnahme auf eine Rechnung: Link auf die Rechnung", () => {
    expect(html(zeile({ invoiceId: "r1" }))).toBe('<a href="/rechnungen/r1">Text der Zeile</a>');
  });

  it("Barbeleg: Link auf den Beleg", () => {
    expect(html(zeile({ documentId: "b1" }))).toBe('<a href="/belege/b1">Text der Zeile</a>');
  });

  it("Einlage, Entnahme, Geldtransit: nur der Text", () => {
    expect(html(zeile({}))).toBe("Text der Zeile");
  });
});
