import { type FormattedTextRun, LIST_LINE, parseTextFormatting } from "./text-format.ts";

/** Ein Punkt einer Liste: das fertige Zeichen (• oder die getippte Nummer mit Punkt) und der Text dahinter */
export interface TextListItem {
  marker: string;
  runs: FormattedTextRun[];
}

/** Absatz (Zeilen und Leerzeilen wie getippt) oder Liste aus aufeinanderfolgenden Listenzeilen einer Art */
export type TextBlock = { kind: "paragraph"; runs: FormattedTextRun[] } | { kind: "list"; ordered: boolean; items: TextListItem[] };

/**
 * Belegtext in Absätze und Listen (#1977): `- ` und `* ` am Zeilenanfang ergeben eine Aufzählung, `1. ` eine nummerierte
 * Liste mit der getippten Nummer. Ein Wechsel der Art oder eine andere Zeile beendet die Liste. Jeder Absatz und jeder
 * Punkt geht durch parseTextFormatting, eine Auszeichnung reicht also nicht über die Grenze. Zwischen zwei Blöcken
 * steht ein Zeilenumbruch; Leerzeilen bleiben im Absatz.
 */
export function parseTextBlocks(text: string): TextBlock[] {
  if (!text) return [];
  const blocks: TextBlock[] = [];
  // Zeilen des laufenden Absatzes; leer heißt: keiner offen (eine Leerzeile ist eine Zeile "")
  const paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", runs: parseTextFormatting(paragraph.join("\n")) });
    paragraph.length = 0;
  };
  for (const line of text.split("\n")) {
    const match = LIST_LINE.exec(line);
    if (!match) {
      paragraph.push(line);
      continue;
    }
    endParagraph();
    const ordered = match[2] !== undefined;
    const item = { marker: ordered ? `${match[2]}.` : "•", runs: parseTextFormatting(line.slice(match[0].length)) };
    const last = blocks.at(-1);
    if (last?.kind === "list" && last.ordered === ordered) last.items.push(item);
    else blocks.push({ kind: "list", ordered, items: [item] });
  }
  endParagraph();
  return blocks;
}
