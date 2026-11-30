// Schreibt die Schriften der Belege für die Auswahl „Schrift“ der Gestaltung als kleine WOFF2-Teilmengen nach
// apps/web/src/fonts/beleg/: nur Latein (Grundbereich und Latin-1) mit €, Gedankenstrich und deutschen Anführungszeichen,
// je Schrift Normal und SemiBold. Die Liste zeigt nur Namen und die Probezeile; die vollen TTF in packages/dokumente/fonts
// bleiben für Typst. Statt rund 5 MB TTF lädt der Browser so rund 260 KB.
//
// Lizenz: Eine Teilmenge ist nach der SIL OFL 1.1 eine veränderte Fassung. Sie darf keinen reservierten Namen tragen
// (Lora, Source), deshalb bekommt jede intern den Namen aus BELEGSCHRIFT_DATEIEN („Belegschrift C“). Copyright, Marke und
// Lizenz (Name-IDs 0, 7, 13, 14) bleiben in der Datei; https://openfontlicense.org/webfonts-and-reserved-font-names/
//
// Neu erzeugen, wenn sich eine Datei in packages/dokumente/fonts oder LETTERHEAD_FONTS ändert. Braucht uv für fontTools
// mit Brotli, keine Abhängigkeit in package.json. Aufruf: bun scripts/belegschriften/teilmengen.ts
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { LETTERHEAD_FONTS, type LetterheadFont } from "../../packages/core/src/index.ts";
import { BELEGSCHRIFT_DATEIEN, teilmengeDatei } from "../../apps/web/src/lib/belegschrift.ts";

const ROOT = join(import.meta.dirname, "../..");
const QUELLE = join(ROOT, "packages/dokumente/fonts");
const ZIEL = join(ROOT, "apps/web/src/fonts/beleg");
const ZEICHEN = "U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201E,U+2026,U+20AC";
const FONTTOOLS = ["run", "--no-project", "--with", "fonttools[woff]"];

// Neue Namen: Familie (1, 4), Schnitt (2), Kennung (3), Version (5), PostScript (6); typografische Namen (16 bis 25) entfallen
const UMBENENNEN = `
import sys
from fontTools.ttLib import TTFont
pfad, familie, schnitt = sys.argv[1:4]
font = TTFont(pfad)
name = font["name"]
for kennung in (16, 17, 18, 21, 22, 25):
    name.removeNames(nameID=kennung)
postscript = (familie + "-" + schnitt).replace(" ", "")
neu = {1: familie if schnitt == "Regular" else familie + " " + schnitt, 2: "Regular", 3: postscript + ";Haben",
       4: familie + " " + schnitt, 5: "Teilmenge für Haben", 6: postscript}
for eintrag in name.names:
    if eintrag.nameID in neu:
        eintrag.string = neu[eintrag.nameID]
font.save(pfad)
`;

mkdirSync(ZIEL, { recursive: true });
for (const font of Object.keys(LETTERHEAD_FONTS) as LetterheadFont[]) {
  const { normal, semibold, familie } = BELEGSCHRIFT_DATEIEN[font];
  for (const [datei, schnitt] of [
    [normal, "Regular"],
    [semibold, "SemiBold"],
  ] as const) {
    const ziel = join(ZIEL, `${teilmengeDatei(font, schnitt)}.woff2`);
    execFileSync(
      "uv",
      [
        ...FONTTOOLS,
        "pyftsubset",
        join(QUELLE, `${datei}.ttf`),
        `--unicodes=${ZEICHEN}`,
        "--flavor=woff2",
        "--layout-features=kern,liga,calt,lnum,tnum",
        "--no-hinting",
        "--name-IDs=*",
        "--name-languages=*",
        `--output-file=${ziel}`,
      ],
      { stdio: "inherit" },
    );
    execFileSync("uv", [...FONTTOOLS, "python", "-c", UMBENENNEN, ziel, familie, schnitt], { stdio: "inherit" });
    console.log(datei, "→", familie, schnitt);
  }
}
