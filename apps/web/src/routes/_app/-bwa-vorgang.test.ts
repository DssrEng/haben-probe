import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Link als <a>, mit Ziel, Parametern, Suche und Anker in href (wie Ledger.test.ts)
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
    search,
    hash,
  }: {
    children: ReactNode;
    to: string;
    params?: { id?: string; konto?: string };
    search?: Record<string, string>;
    hash?: string;
  }) =>
    createElement(
      "a",
      {
        href: `${to.replace("$id", params?.id ?? "").replace("$konto", params?.konto ?? "")}${search ? `?${new URLSearchParams(search)}` : ""}${hash ? `#${hash}` : ""}`,
      },
      children,
    ),
}));
import type { BwaVorgang } from "../../server/modules/auswertungen/index.ts";
import { BwaVorgangLink } from "./-bwa-vorgang.tsx";

const vorgang = (v: Partial<BwaVorgang>): BwaVorgang => ({
  datum: "2026-03-05",
  betrag: 11_900,
  buchungId: "j1",
  konto: null,
  buchungsdatum: "2026-03-05",
  sourceType: "invoice",
  sourceId: "q1",
  rechnungId: null,
  belegId: null,
  text: "",
  ...v,
});
const html = (v: BwaVorgang, rolle = "inhaber") => renderToStaticMarkup(createElement(BwaVorgangLink, { v, rolle }));

describe("Vorgang einer BWA-Zeile führt zu Rechnung, Beleg oder Buchung (#2270, #1635)", () => {
  it("Rechnung und Beleg: Link mit „Rechnung …“ bzw. „Beleg …“, auch für die Steuerberatung", () => {
    expect(html(vorgang({ rechnungId: "r1", text: "RE-2026-0001 · Nordwerk GmbH" }))).toBe(
      '<a href="/rechnungen/r1">Rechnung RE-2026-0001 · Nordwerk GmbH</a>',
    );
    expect(html(vorgang({ sourceType: "document", belegId: "b1", text: "Codewerk GmbH (L-1)" }), "steuerberatung")).toBe(
      '<a href="/belege/b1">Beleg Codewerk GmbH (L-1)</a>',
    );
  });

  it("Ohne Rechnung und Beleg: zur markierten Buchung im Kontenblatt, an ihrem Tag", () => {
    expect(html(vorgang({ sourceType: "allocation", konto: "1780", buchungsdatum: "2026-04-10" }))).toBe(
      '<a href="/konten/1780?jahr=2026&amp;von=2026-04-10&amp;bis=2026-04-10#buchung-j1">Bank · Konto 1780</a>',
    );
  });

  it("Ohne Konto oder ohne Recht auf das Kontenblatt: nur die Herkunft", () => {
    expect(html(vorgang({ sourceType: "allocation" }))).toBe("Bank");
    // Die Steuerberatung darf das Kontenblatt öffnen; eine Rolle ohne dieses Recht sieht nur die Herkunft
    expect(html(vorgang({ sourceType: "lohn", konto: "1741" }), "steuerberatung")).toContain('href="/konten/1741?');
    expect(html(vorgang({ sourceType: "lohn", konto: "1741" }), "unbekannt")).toBe("Lohn");
  });
});
