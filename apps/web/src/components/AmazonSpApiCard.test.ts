import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AmazonAbruf } from "./AmazonAbruf.tsx";

vi.mock("../server/functions/amazon.ts", () => ({
  saveAmazonSpConnectionFn: vi.fn(),
  removeAmazonSpConnectionFn: vi.fn(),
  amazonDatenabrufStartenFn: vi.fn(),
  amazonDatenabrufStandFn: vi.fn(),
  amazonDatenabrufAbbrechenFn: vi.fn(),
}));
vi.mock("../server/functions/bank-csv.ts", () => ({ importBankCsv: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ Link: () => null, useRouter: () => ({ invalidate: vi.fn() }) }));
import { AmazonSpApiCard } from "./AmazonSpApiCard.tsx";

const data = { configured: true, keyHint: "AB12", updatedAt: null, konten: 1 } as Parameters<typeof AmazonSpApiCard>[0]["data"];

/** Ein laufender Abruf, gestartet an `quelle` */
const abruf = (quelle: AmazonAbruf["quelle"]): AmazonAbruf => ({
  laeuft: true,
  stand: {
    laeuft: true,
    gestartet: "2026-11-29T15:00:00.000Z",
    phase: "laden",
    nummer: 1,
    gesamt: 3,
    wartenBis: null,
    zuletzt: null,
    abbrechenAngefragt: false,
    meldungen: [],
  } as AmazonAbruf["stand"],
  quelle,
  abbrechenAngefragt: false,
  start: vi.fn(),
  abbrechen: vi.fn(),
});

const render = (quelle: AmazonAbruf["quelle"]) =>
  renderToStaticMarkup(createElement(AmazonSpApiCard, { data, abruf: abruf(quelle), meldungen: [], onCloseMeldungen: () => {} }));

/*
 * Maintainer-Prüfung #2042, Punkt 2: eine Statuszeile je Seite. Startet der Abruf an der Zeile unter Verbindungen
 * (quelle „seite“), steht die Statuszeile oben im Bereich „Automatischer Abruf“; der Abschnitt darf sie nicht noch einmal zeigen.
 */
describe("AmazonSpApiCard: eine Statuszeile je Seite (#2042)", () => {
  it("im Abschnitt gestartet: Statuszeile im Abschnitt", () => {
    expect(render("abschnitt")).toContain("Report 1 von 3 …");
  });

  it("an der Zeile gestartet: keine zweite Statuszeile im Abschnitt", () => {
    expect(render("seite")).not.toContain("Report 1 von 3 …");
  });

  // Nach dem Neuladen während eines Laufs weiß die Seite nicht, wo er gestartet wurde (quelle null). Der Abschnitt ist
  // dann eingeklappt; der Fortschritt gehört nach oben, nicht in den Abschnitt.
  it("nach dem Neuladen: keine Statuszeile im eingeklappten Abschnitt", () => {
    expect(render(null)).not.toContain("Report 1 von 3 …");
  });
});
