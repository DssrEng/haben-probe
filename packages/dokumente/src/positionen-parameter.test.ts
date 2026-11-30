import { DEFAULT_OPTIONS } from "@haben/core";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { layoutTemplate, pdfData, templateInputs } from "./pdf.ts";
import { createRenderClient } from "./render-client.ts";
import { sampleDocument } from "./samples.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * positionen() in layout-basis.typ: leistung und pos-farbe (Briefkopf, #113) wirken nur, wenn ein Layout sie setzt; Klar setzt
 * sie nicht. Geprüft an einer Kopie von Klar, die beide setzt, gegen Klar selbst.
 */

const client = createRenderClient({ timeoutMs: 20_000 });
const ordner = mkdtempSync(join(tmpdir(), "haben-positionen-"));
cpSync(join(PACKAGE_DIR, "templates"), ordner, { recursive: true });
afterAll(() => {
  client.close();
  rmSync(ordner, { recursive: true, force: true });
});

const letterhead = { options: { ...DEFAULT_OPTIONS }, layout: { id: "klar", optionen: {} } };
const data = templateInputs(pdfData(sampleDocument()), letterhead) as { palette: { muted: string } };

async function svg(vorlage: string) {
  return (await client.render({ workspace: ordner, main: join(ordner, vorlage), data, files: [] })).svg;
}

/** Die Umrisse der Buchstaben, die der Beleg benutzt: andere Schnitte haben andere Umrisse */
const umrisse = (svg: string) => new Set([...svg.matchAll(/class="outline_glyph" d="([^"]+)"/g)].map((m) => m[1]!));
// Typst schreibt die Farbe klein
const fuellungen = (svg: string, farbe: string) => svg.split(`fill="${farbe.toLowerCase()}"`).length - 1;

describe("positionen(): leistung und pos-farbe", () => {
  it("mit beiden Parametern: anderer Schnitt für den Titel und graue Nummer; Klar selbst ruft positionen() ohne sie auf", async () => {
    const klar = readFileSync(join(ordner, layoutTemplate("beleg", letterhead)), "utf8");
    expect(klar, "Klar ruft positionen() ohne Parameter auf").toContain("#positionen()");
    writeFileSync(join(ordner, "probe.typ"), klar.replace("#positionen()", "#positionen(leistung: semibold, pos-farbe: muted)"));
    const [ohne, mit] = [await svg(layoutTemplate("beleg", letterhead)), await svg("probe.typ")];
    expect(
      [...umrisse(mit)].some((u) => !umrisse(ohne).has(u)),
      "anderer Schnitt für den Titel",
    ).toBe(true);
    expect(fuellungen(mit, data.palette.muted), "Nummer der Positionen grau").toBeGreaterThan(fuellungen(ohne, data.palette.muted));
  });
});
