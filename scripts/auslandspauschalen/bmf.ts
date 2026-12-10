/**
 * Liest die Übersicht der Pauschbeträge für Verpflegungsmehraufwendungen im Ausland aus dem jährlichen BMF-Schreiben
 * „Steuerliche Behandlung von Reisekosten und Reisekostenvergütungen bei betrieblich und beruflich veranlassten
 * Auslandsreisen ab 1. Januar <Jahr>“ und schreibt sie als JSON für `packages/core/src/auslandspauschalen.ts`.
 * Übernommen werden je Land oder Ort die beiden Verpflegungspauschalen in Cent; die Pauschbeträge für
 * Übernachtungskosten nicht, weil sie nur für die Erstattung durch den Arbeitgeber gelten (Text des Schreibens,
 * R 4.12 Abs. 2 und 3 EStR).
 *
 * Das PDF gibt es beim BMF (bundesfinanzministerium.de, BMF-Schreiben, Lohnsteuer) und als Kopie beim Bayerischen
 * Landesamt für Steuern (lfst.bayern.de, Auslandssachverhalte); beide Dateien sind dasselbe Schreiben. Braucht
 * `pdftotext` aus poppler. Aufruf:
 *   bun scripts/auslandspauschalen/bmf.ts <Schreiben.pdf> packages/core/src/auslandspauschalen/<Jahr>.json
 *
 * Die Tabelle hat je Zeile Land oder Ort und drei Beträge. Ein Land mit Orten steht allein in einer Zeile, seine Orte
 * folgen mit Gedankenstrich und enden mit „im Übrigen“. Lange Namen brechen in die nächste Zeile um, auch über einen
 * Seitenwechsel; eine Zeile ohne Beträge setzt deshalb den Namen davor fort, außer sie beginnt ein neues Land.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

export interface AuslandsZeile {
  land: string;
  /** Ort innerhalb des Landes, „im Übrigen“ für den Rest des Landes; fehlt bei Ländern ohne Orte */
  ort?: string;
  /** Pauschale bei 24 Stunden Abwesenheit, in Cent */
  ganztag: number;
  /** Pauschale für An- und Abreisetag und mehr als 8 Stunden, in Cent */
  teil: number;
}

const ZEILE = /^(.*?)\s{2,}(\d+)\s+(\d+)\s+(\d+)$/;
const STRICH = /^[–-]\s*/;
const name = (s: string) => s.replace(/\s+/g, " ").trim();

/** Die Zeilen der Übersicht aus dem Text von `pdftotext -layout`, dazu das Jahr aus ihrem Titel */
export function parseUebersicht(text: string): { ab: number; zeilen: AuslandsZeile[] } {
  const ab = Number(/Übersicht über die ab 1\. Januar (\d{4}) geltenden/.exec(text)?.[1]);
  if (!ab) throw new Error("Titel „Übersicht über die ab 1. Januar <Jahr> geltenden …“ nicht gefunden");
  const zeilen: AuslandsZeile[] = [];
  const lines = text.split("\n").map((l) => l.trim());
  let inTabelle = false;
  let offen = ""; // Name ohne Beträge: ein Land mit Orten oder der Anfang eines umgebrochenen Namens
  let land = ""; // Land der Orte mit Gedankenstrich
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("Übersicht über die ab")) inTabelle = false;
    else if (/^€\s+€\s+€$/.test(line)) inTabelle = true;
    else if (!inTabelle || line === "" || /^\d+$/.test(line)) continue;
    else {
      const m = ZEILE.exec(line);
      const letzte = zeilen.at(-1);
      if (m) {
        const [, text, g, t] = m as unknown as [string, string, string, string];
        if (STRICH.test(text)) {
          if (offen) [land, offen] = [offen, ""];
          if (!land) throw new Error(`Ort ohne Land: ${line}`);
          zeilen.push({ land, ort: name(text.replace(STRICH, "")), ganztag: Number(g) * 100, teil: Number(t) * 100 });
        } else {
          zeilen.push({ land: name(`${offen} ${text}`), ganztag: Number(g) * 100, teil: Number(t) * 100 });
          [land, offen] = ["", ""];
        }
      } else if (STRICH.test(line)) throw new Error(`Ort ohne Beträge: ${line}`);
      else if (offen) offen = `${offen} ${line}`;
      else if (letzte?.ort && letzte.ort !== "im Übrigen") letzte.ort = name(`${letzte.ort} ${line}`);
      else if (letzte && !letzte.ort && istLand(naechsteZeile(lines, i))) letzte.land = name(`${letzte.land} ${line}`);
      else offen = line;
    }
  }
  if (offen) throw new Error(`Name ohne Beträge am Ende: ${offen}`);
  for (const z of zeilen) if (!(z.ganztag > z.teil && z.teil > 0)) throw new Error(`Unplausible Beträge: ${JSON.stringify(z)}`);
  return { ab, zeilen };
}

/** Ein Land mit Beträgen: Folgt es auf eine Zeile ohne Beträge, gehört diese zum Namen davor */
const istLand = (line: string) => ZEILE.test(line) && !STRICH.test(line);

/** Die nächste Zeile der Tabelle mit Inhalt, über Seitenkopf und Seitenzahl hinweg */
function naechsteZeile(lines: string[], i: number): string {
  let inTabelle = true;
  for (const line of lines.slice(i + 1)) {
    if (line.startsWith("Übersicht über die ab")) inTabelle = false;
    else if (/^€\s+€\s+€$/.test(line)) inTabelle = true;
    else if (inTabelle && line !== "" && !/^\d+$/.test(line)) return line;
  }
  return "";
}

if (import.meta.main) {
  const [pdf, out] = process.argv.slice(2);
  if (!pdf || !out) throw new Error("Aufruf: bun scripts/auslandspauschalen/bmf.ts <Schreiben.pdf> <Ausgabe.json>");
  const text = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" });
  const { ab, zeilen } = parseUebersicht(text);
  const sha256 = createHash("sha256").update(readFileSync(pdf)).digest("hex");
  writeFileSync(out, JSON.stringify({ ab, sha256, zeilen }));
  // Biome bricht die Liste um: eine Zeile der Übersicht je Zeile der Datei
  execFileSync("bun", ["--bun", "biome", "format", "--write", out], { stdio: "inherit" });
  console.log(`${out}: ab 1. Januar ${ab}, ${zeilen.length} Zeilen`);
}
