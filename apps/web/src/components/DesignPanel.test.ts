import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_DESIGN } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { type DesignDraft, DesignOptionFields, SchriftProbe } from "./DesignPanel.tsx";
import type { LayoutHints } from "./LayoutHint.tsx";

// Die Server-Funktion zum Speichern braucht die Umgebung der App; gerendert wird hier nur
vi.mock("../server/functions/logo.ts", () => ({ saveLetterheadDesign: () => undefined }));
// Was die Auswahl „Schrift“ bekommt; ihr Verhalten selbst prüfen Auswahl.test.ts und gestaltung.spec.ts
const auswahlProps: { bleibtOffen?: boolean }[] = [];
vi.mock("./Auswahl.tsx", () => ({
  Auswahl: (props: { bleibtOffen?: boolean }) => {
    auswahlProps.push(props);
    return null;
  },
}));

/** aria-describedby der Gruppe mit diesem Namen, aus dem HTML gelesen; ein DOM braucht die Prüfung nicht */
function beschreibung(hints: LayoutHints, gruppe: string): string[] {
  const html = renderToStaticMarkup(createElement(() => DesignOptionFields({ design: DEFAULT_DESIGN, onChange: () => {}, logoUpload: null, hints })));
  const tag = new RegExp(`<div[^>]*aria-label="${gruppe}"[^>]*>`).exec(html)?.[0] ?? "";
  return /aria-describedby="([^"]*)"/.exec(tag)?.[1]?.split(" ") ?? [];
}

describe("Hinweise der Gestaltung an den Einstellungen", () => {
  it("verbindet den Hinweis zu „Mitte“ mit der Stelle des Logos", () => {
    const hints = { logoMitte: { aus: false, text: "Wirkt nicht auf Rechnungen: … „Mitte“ steht dort rechts." } } as LayoutHints;
    expect(beschreibung(hints, "Stelle des Logos")).toContain("layout-hint-logoMitte");
  });

  it("nennt beide Hinweise, wenn das Layout einer Art die Stelle gar nicht liest und das einer anderen nur logoLeft", () => {
    const hints = {
      logoPosition: { aus: false, text: "Wirkt nicht auf Rechnungen: …" },
      logoMitte: { aus: false, text: "Wirkt nicht auf Mahnungen: … „Mitte“ steht dort rechts." },
    } as LayoutHints;
    expect(beschreibung(hints, "Stelle des Logos")).toEqual(["layout-hint-logoPosition", "layout-hint-logoMitte"]);
  });

  it("graut „Mitte“ aus, wenn kein Beleg das Logo mittig setzen kann; Links und Rechts bleiben an", () => {
    const html = renderToStaticMarkup(
      createElement(() =>
        DesignOptionFields({
          design: DEFAULT_DESIGN,
          onChange: () => {},
          logoUpload: null,
          hints: { logoMitte: { aus: true, text: "… „Mitte“ steht dort rechts." } } as LayoutHints,
        }),
      ),
    );
    const knopf = (name: string) => new RegExp(`<button[^>]*title="${name}"[^>]*>`).exec(html)?.[0] ?? "";
    expect(knopf("Mitte")).toContain("disabled");
    expect(knopf("Links")).not.toContain("disabled");
    expect(knopf("Rechts")).not.toContain("disabled");
  });
});

describe("Hinweis zur Probe über dem Blatt", () => {
  const hinweis = (geprobt: object | null, font = DEFAULT_DESIGN.font) =>
    renderToStaticMarkup(createElement(SchriftProbe, { draft: { geprobt, design: { ...DEFAULT_DESIGN, font } } as unknown as DesignDraft }));

  it("nennt die Schrift, die das Blatt nur zur Probe zeigt", () => {
    expect(hinweis({ font: "lora" })).toContain("Probe: Lora.");
    expect(hinweis({ font: "layout" }, "inter")).toContain("Probe: Schrift des Layouts.");
  });

  it("fehlt ohne Probe und wenn die Probe die gewählte Schrift ist", () => {
    expect(hinweis(null)).toBe("");
    expect(hinweis({ font: "lora" }, "lora")).toBe("");
  });
});

describe("Auswahl „Schrift“", () => {
  const bleibtOffen = (onProbe: (() => void) | undefined) => {
    auswahlProps.length = 0;
    renderToStaticMarkup(createElement(() => DesignOptionFields({ design: DEFAULT_DESIGN, onChange: () => {}, logoUpload: null, onProbe })));
    return auswahlProps.at(-1)?.bleibtOffen;
  };

  it("bleibt nach der Wahl offen, wo daneben ein Blatt die Probe zeigt", () => {
    expect(bleibtOffen(() => {})).toBe(true);
  });

  it("schließt nach der Wahl in den Einstellungen, ohne Blatt daneben", () => {
    expect(bleibtOffen(undefined)).toBe(false);
  });
});
