// Schreibt die Schriften der Belege für die Auswahl „Schrift“ der Gestaltung als kleine WOFF2-Teilmengen nach
// apps/web/src/fonts/beleg/: nur Latein (Grundbereich und Latin-1) mit €, Gedankenstrich und deutschen Anführungszeichen,
// je Schrift Normal und SemiBold. Die Liste zeigt nur Namen und die Probezeile; die vollen TTF in packages/einvoice/fonts
// bleiben für Typst. Statt rund 5 MB TTF lädt der Browser so rund 260 KB.
// Neu erzeugen, wenn sich eine Datei in packages/einvoice/fonts oder LETTERHEAD_FONTS ändert. Braucht uv (uvx) für
// fontTools mit Brotli, keine Abhängigkeit in package.json. Aufruf: bun scripts/belegschriften/teilmengen.ts
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BELEGSCHRIFT_DATEIEN } from "../../apps/web/src/lib/belegschrift.ts";

const ROOT = join(import.meta.dirname, "../..");
const QUELLE = join(ROOT, "packages/einvoice/fonts");
const ZIEL = join(ROOT, "apps/web/src/fonts/beleg");
const ZEICHEN = "U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201E,U+2026,U+20AC";

mkdirSync(ZIEL, { recursive: true });
for (const datei of Object.values(BELEGSCHRIFT_DATEIEN).flatMap(({ normal, semibold }) => [normal, semibold])) {
  execFileSync(
    "uvx",
    [
      "--from",
      "fonttools[woff]",
      "pyftsubset",
      join(QUELLE, `${datei}.ttf`),
      `--unicodes=${ZEICHEN}`,
      "--flavor=woff2",
      "--layout-features=kern,liga,calt,lnum,tnum",
      "--no-hinting",
      `--output-file=${join(ZIEL, `${datei}.woff2`)}`,
    ],
    { stdio: "inherit" },
  );
  console.log(datei);
}
