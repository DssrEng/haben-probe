import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ABZUG_AUS, AMAZON_PORT, DURCHLAEUFE, HAUPTPROJEKTE, MIT_DATEN, NACHTLAUF_TEILE, portFuer, projekteFuerTeil, TEILE } from "../../e2e/durchlaeufe.ts";

// Feste Verteilung der Ende-zu-Ende-Tests auf die Teile der CI (#1742)
describe("TEILE", () => {
  const zugeordnet: string[] = Object.values(TEILE).flat();

  it("trennt Abschlussserver, Amazonserver und nachgebauten Amazon-Dienst", () => {
    const ports = [portFuer("abschlusskontrollen"), portFuer("amazon-abruf"), AMAZON_PORT];
    expect(new Set(ports).size).toBe(ports.length);
  });

  it("ordnet jedes Kernprojekt genau einem Teil zu, nur „ablauf“ und „abzug“ jedem Teil mit Daten, und „handy-webkit“ im Nachtlauf", () => {
    const alle = [...HAUPTPROJEKTE, ...Object.keys(DURCHLAEUFE)];
    const kern = alle.filter((projekt) => projekt !== "ablauf" && projekt !== "abzug" && projekt !== "handy-webkit");
    const einmal = zugeordnet.filter((projekt) => projekt !== "ablauf" && projekt !== "abzug");
    expect([...einmal].sort()).toEqual(kern.sort());
    expect(zugeordnet.filter((projekt) => projekt === "ablauf")).toHaveLength(MIT_DATEN.length);
    expect(zugeordnet.filter((projekt) => projekt === "abzug")).toHaveLength(MIT_DATEN.length);
    expect(NACHTLAUF_TEILE["handy-webkit"]).toEqual(["ablauf", "abzug", "handy-webkit"]);
    expect(NACHTLAUF_TEILE["barrierefreiheit-voll"]).toEqual(["ablauf", "abzug", "mit-daten-2"]);
  });

  it("legt jede Gruppe von „mit-daten“ in einen eigenen Teil mit „ablauf“ und „abzug“, von denen sie abhängt", () => {
    for (const gruppe of MIT_DATEN) {
      const teil = Object.values(TEILE).find((projekte) => (projekte as readonly string[]).includes(gruppe));
      expect(teil, gruppe).toContain("ablauf");
      expect(teil, gruppe).toContain("abzug");
      expect(
        teil?.filter((projekt) => (MIT_DATEN as readonly string[]).includes(projekt)),
        gruppe,
      ).toEqual([gruppe]);
    }
  });

  it("legt „ohne-daten“ nie zu „abzug“, das die Datenbank des gemeinsamen Hauptservers ersetzt", () => {
    for (const projekte of Object.values(TEILE) as readonly (readonly string[])[]) if (projekte.includes("ohne-daten")) expect(projekte).not.toContain("abzug");
  });

  it("legt jeden Abschnitt in den Teil des Durchlaufs, aus dessen Abzug er beginnt", () => {
    for (const [abschnitt, quelle] of Object.entries(ABZUG_AUS)) {
      const teil = Object.values(TEILE).find((projekte) => (projekte as readonly string[]).includes(abschnitt));
      expect(teil, abschnitt).toContain(quelle);
    }
  });

  it("deckt sich mit der Matrix in ci.yml, den Jobs in ci-voll.yml und playwright.config.ts", () => {
    const ci = readFileSync(new URL("../../../../.github/workflows/ci.yml", import.meta.url), "utf8");
    const job = ci.slice(ci.indexOf("\n  e2e-teil:"));
    const zeile = job.match(/^\s+teil: \[(.*)\]$/m)?.[1] ?? "";
    const matrix = zeile.split(",").map((teil) => teil.trim());
    expect(matrix).toEqual(Object.keys(TEILE));
    expect(ci).toContain("\n  e2e-sso:");
    expect(ci).toContain("\n  e2e-webkit:");

    const voll = readFileSync(new URL("../../../../.github/workflows/ci-voll.yml", import.meta.url), "utf8");
    for (const teil of Object.keys(NACHTLAUF_TEILE)) expect(voll, teil).toContain(`E2E_TEIL: ${teil}`);
    expect(voll).toContain('E2E_VOLL: "1"');

    // Jedes statische E2E_TEIL in ci.yml und ci-voll.yml muss in TEILE oder NACHTLAUF_TEILE stehen (inkl. e2e-webkit)
    const erlaubt = new Set([...Object.keys(TEILE), ...Object.keys(NACHTLAUF_TEILE)]);
    for (const [datei, text] of [
      ["ci.yml", ci],
      ["ci-voll.yml", voll],
    ] as const) {
      for (const [, wert] of text.matchAll(/^\s+E2E_TEIL:\s*([a-z0-9-]+)\s*$/gm)) {
        expect(erlaubt.has(wert!), `${datei}: unbekanntes E2E_TEIL ${wert}`).toBe(true);
      }
    }

    // barrierefreiheit-voll führt barrierefreiheit.spec.ts nur aus, wenn die Spec im dort gelisteten mit-daten-Projekt liegt
    const config = readFileSync(new URL("../../playwright.config.ts", import.meta.url), "utf8");
    const zielGruppe = NACHTLAUF_TEILE["barrierefreiheit-voll"].find((p) => (MIT_DATEN as readonly string[]).includes(p));
    expect(zielGruppe).toBeDefined();
    const gruppenBlock = config.slice(config.indexOf(`"${zielGruppe}":`), config.indexOf("};", config.indexOf(`"${zielGruppe}":`)));
    expect(gruppenBlock).toContain('"barrierefreiheit.spec.ts"');
  });

  it("liest E2E_TEIL: ohne Angabe alle, Nachtlauf-Teile erlaubt, unbekannt bricht ab", () => {
    expect(projekteFuerTeil("")).toBeUndefined();
    expect(projekteFuerTeil("rechnungen")).toEqual(["rechnungen", "rechnungen-kontakte", "rechnungen-artikel", "rechnungen-kasse", "rechnungen-angebote"]);
    expect(projekteFuerTeil("handy-webkit")).toEqual(["ablauf", "abzug", "handy-webkit"]);
    expect(projekteFuerTeil("barrierefreiheit-voll")).toEqual(["ablauf", "abzug", "mit-daten-2"]);
    expect(() => projekteFuerTeil("gibt-es-nicht")).toThrow("unbekannt");
  });
});
