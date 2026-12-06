import { fileURLToPath } from "node:url";
import { createPdfReader, type PdfReader } from "@speicherstadt/pdf";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serverEnvironment } from "../../../../e2e/server-env.ts";
import { belegseiten } from "./belegseiten-merker.ts";
import { textPdf } from "./test-text-pdf.ts";

/* Seiten eines PDF-Belegs für die Vorschau (#2155). Alle Daten sind erfunden. */

type Leser = Parameters<typeof belegseiten>[0];
const laden = async () => new Uint8Array([1]);
const PNG = [0x89, 0x50, 0x4e, 0x47];

/** Ein PdfError, wie ihn der Baustein wirft, ohne dessen Prozess */
async function pdfFehler(code: string): Promise<never> {
  const { PdfError } = await import("@speicherstadt/pdf");
  throw new PdfError(code as "unreadable");
}

/** Leser, der mitzählt und auf Wunsch scheitert */
function zaehlend(scheitern: Record<string, string | undefined> = {}) {
  const aufrufe: string[] = [];
  const leser: Leser = {
    async info({ key }) {
      aufrufe.push(`info:${key}`);
      if (scheitern[key]) return pdfFehler(scheitern[key]);
      return { pages: 3, sizes: [{ width: 595, height: 842 }] };
    },
    async pageImage({ key }, page, width) {
      aufrufe.push(`bild:${key}:${page}:${width}`);
      if (scheitern[key]) return pdfFehler(scheitern[key]);
      return { png: new Uint8Array([...PNG, page]), width, height: width };
    },
    async pageText({ key }, page) {
      aufrufe.push(`text:${key}:${page}`);
      if (scheitern[key]) return pdfFehler(scheitern[key]);
      return { width: 595, height: 842, truncated: false, lines: [{ rotation: 0, words: [{ text: `Seite${page}`, x: 50, y: 50, width: 40, height: 11 }] }] };
    },
  };
  return { aufrufe, seiten: belegseiten(leser), scheitern };
}

describe("Seiten eines PDF-Belegs: was der Leser schon gelesen hat, bleibt (#2155)", () => {
  it("gibt Seitenzahl und Größen weiter und fragt den Leser je Datei einmal", async () => {
    const { aufrufe, seiten } = zaehlend();
    const angaben = await seiten.angaben("a", laden);
    expect(angaben).toEqual({ ok: true, seiten: 3, groessen: [{ breite: 595, hoehe: 842 }] });
    expect(await seiten.angaben("a", laden)).toBe(angaben);
    await seiten.angaben("b", laden);
    expect(aufrufe).toEqual(["info:a", "info:b"]);
  });

  it("rechnet ein Bild nur in den angebotenen Breiten und je Breite einmal", async () => {
    const { aufrufe, seiten } = zaehlend();
    const bild = await seiten.bild("a", laden, 2, 700);
    expect([...(bild ?? [])]).toEqual([...PNG, 2]);
    await seiten.bild("a", laden, 2, 1000);
    await seiten.bild("a", laden, 2, 1001);
    expect(aufrufe).toEqual(["bild:a:2:1000", "bild:a:2:1600"]);
  });

  it("liest die Wörter einer Seite einmal", async () => {
    const { aufrufe, seiten } = zaehlend();
    const text = await seiten.text("a", laden, 1);
    expect(text?.lines[0]?.words[0]).toMatchObject({ text: "Seite1", x: 50, y: 50 });
    expect(await seiten.text("a", laden, 1)).toBe(text);
    expect(aufrufe).toEqual(["text:a:1"]);
  });

  it("lässt zwei Anfragen nach demselben zugleich auf eine Arbeit warten", async () => {
    const { aufrufe, seiten } = zaehlend();
    await Promise.all([seiten.angaben("a", laden), seiten.angaben("a", laden), seiten.bild("a", laden, 1, 600), seiten.bild("a", laden, 1, 600)]);
    expect(aufrufe.sort()).toEqual(["bild:a:1:600", "info:a"]);
  });

  it("hält Seitenbilder bis 64 MiB: Darüber fällt das am längsten nicht gezeigte weg", async () => {
    const gerechnet: number[] = [];
    const seiten = belegseiten({
      info: () => Promise.reject(new Error("unbenutzt")),
      pageText: () => Promise.reject(new Error("unbenutzt")),
      async pageImage(_quelle, page, width) {
        gerechnet.push(page);
        return { png: new Uint8Array(24 * 1024 * 1024), width, height: width };
      },
    });
    await seiten.bild("a", laden, 1, 600);
    await seiten.bild("a", laden, 2, 600);
    // Seite 1 noch einmal gezeigt: Jetzt ist Seite 2 die älteste
    await seiten.bild("a", laden, 1, 600);
    // Das dritte Bild sprengt die Grenze (72 MiB)
    await seiten.bild("a", laden, 3, 600);
    await seiten.bild("a", laden, 1, 600);
    await seiten.bild("a", laden, 3, 600);
    expect(gerechnet).toEqual([1, 2, 3]);
    await seiten.bild("a", laden, 2, 600);
    expect(gerechnet).toEqual([1, 2, 3, 2]);
  });

  it("hält die Wörter von 300 Seiten: Die 301. verdrängt die am längsten nicht gelesene", async () => {
    const { aufrufe, seiten } = zaehlend();
    for (let nr = 1; nr <= 300; nr++) await seiten.text("a", laden, nr);
    // Seite 1 noch einmal gelesen: Jetzt ist Seite 2 die älteste
    await seiten.text("a", laden, 1);
    await seiten.text("a", laden, 301);
    aufrufe.length = 0;
    await seiten.text("a", laden, 1);
    await seiten.text("a", laden, 300);
    expect(aufrufe).toEqual([]);
    await seiten.text("a", laden, 2);
    expect(aufrufe).toEqual(["text:a:2"]);
  });
});

describe("Seiten eines PDF-Belegs: was sich nicht zeigen lässt (#2155)", () => {
  it("nennt den Grund statt der Meldung des Lesers", async () => {
    const { seiten } = zaehlend({ kaputt: "unreadable", geheim: "password", riesig: "too-large", langsam: "timeout", gierig: "memory" });
    const grund = async (sha: string) => {
      const angaben = await seiten.angaben(sha, laden);
      return angaben.ok ? "ok" : angaben.grund;
    };
    expect(await Promise.all(["kaputt", "geheim", "riesig", "langsam", "gierig"].map(grund))).toEqual([
      "unlesbar",
      "passwort",
      "aufwand",
      "aufwand",
      "aufwand",
    ]);
  });

  it("merkt sich, woran eine Datei scheitert: Ein PDF, das die Zeitgrenze reißt, beschäftigt den Prozess kein zweites Mal", async () => {
    const { aufrufe, seiten } = zaehlend({ langsam: "timeout" });
    for (let i = 0; i < 3; i++) {
      expect(await seiten.angaben("langsam", laden)).toEqual({ ok: false, grund: "aufwand" });
      expect(await seiten.bild("langsam", laden, 1, 600)).toBeNull();
      expect(await seiten.text("langsam", laden, 1)).toBeNull();
    }
    expect(aufrufe).toEqual(["info:langsam", "bild:langsam:1:600", "text:langsam:1"]);
  });

  it("versucht es nach einer Störung neu: Ein abgebrochener Prozess sagt nichts über die Datei", async () => {
    const { aufrufe, seiten, scheitern } = zaehlend({ a: "crashed" });
    expect(await seiten.angaben("a", laden)).toEqual({ ok: false, grund: "stoerung" });
    expect(await seiten.bild("a", laden, 1, 600)).toBeNull();
    scheitern["a"] = undefined;
    expect(await seiten.angaben("a", laden)).toMatchObject({ ok: true });
    expect(await seiten.bild("a", laden, 1, 600)).not.toBeNull();
    expect(aufrufe).toEqual(["info:a", "bild:a:1:600", "info:a", "bild:a:1:600"]);
  });

  it("nimmt eine Datei, die im Speicher fehlt, als Störung und nicht als kaputtes PDF", async () => {
    const seiten = belegseiten({
      info: async ({ load }) => {
        await load();
        return { pages: 1, sizes: [] };
      },
      pageImage: () => Promise.reject(new Error("unbenutzt")),
      pageText: () => Promise.reject(new Error("unbenutzt")),
    });
    const fehlt = () => Promise.reject(new Error("ENOENT: /var/lib/haben/belege/ab/cd"));
    expect(await seiten.angaben("a", fehlt)).toEqual({ ok: false, grund: "stoerung" });
  });
});

describe("Seiten eines PDF-Belegs mit dem Prozess des Bausteins (#2155)", () => {
  let leser: PdfReader;
  beforeAll(() => {
    leser = createPdfReader();
  });
  afterAll(() => leser.close());

  it("liest Seitenzahl, Bild und Wörter eines PDF mit Text", async () => {
    const seiten = belegseiten(leser);
    const pdf = async () => textPdf(["Rechnung 4711\nSumme 119,00 EUR", "Seite zwei"]);
    expect(await seiten.angaben("echt", pdf)).toEqual({ ok: true, seiten: 2, groessen: Array(2).fill({ breite: 595, hoehe: 842 }) });
    const bild = await seiten.bild("echt", pdf, 1, 600);
    expect([...(bild ?? []).slice(0, 4)]).toEqual(PNG);
    const text = await seiten.text("echt", pdf, 1);
    expect(text?.lines.map((zeile) => zeile.words.map((wort) => wort.text).join(" "))).toEqual(["Rechnung 4711", "Summe 119,00 EUR"]);
    // Die Seite, die es nicht gibt, lässt sich nicht darstellen
    expect(await seiten.bild("echt", pdf, 3, 600)).toBeNull();
  }, 30_000);

  it("meldet ein beschädigtes PDF als unlesbar", async () => {
    const seiten = belegseiten(leser);
    expect(await seiten.angaben("kaputt", async () => new TextEncoder().encode("%PDF-1.4\nkaputt"))).toEqual({ ok: false, grund: "unlesbar" });
  }, 30_000);

  it("läuft im gebauten Server der Ende-zu-Ende-Tests: Dessen Umgebung nennt den Einstieg des Prozesses", async () => {
    // Im Bundle liegt keine worker.ts des Bausteins neben dem Server; im Image setzt das Containerfile PDF_WORKER_PATH
    const einstieg = fileURLToPath(new URL("./pdf-worker.ts", import.meta.url));
    expect(serverEnvironment({}).PDF_WORKER_PATH).toBe(einstieg);
    // Gestartet wie von belegseiten.ts mit PDF_WORKER_PATH
    const gebaut = createPdfReader({ workerCommand: [process.execPath, einstieg] });
    try {
      expect(await gebaut.info({ key: "e2e", load: () => textPdf(["Seite"]) })).toMatchObject({ pages: 1 });
    } finally {
      gebaut.close();
    }
  }, 30_000);
});
