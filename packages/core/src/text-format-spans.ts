import type { TextEdit } from "./text-format-edit.ts";
import { literalSpans, plainFormattedText } from "./text-format.ts";

/** Steht für den Inhalt eines Bereichs in Backticks (#2102): ein Buchstabe, den niemand tippt; so ist der Bereich ein Wort */
const SPAN_CONTENT = "\uA66E";
/**
 * Steht für die Backticks eines Bereichs: ein Zeichen aus dem privaten Bereich, für die Regeln der Knöpfe und des Parsers
 * ein Satzzeichen wie der Backtick. Anders als dieser liest der Parser es mit, so stehen Nachbarn wie im echten Text.
 */
export const SPAN_EDGE = "\uE001";

const MASKED_SPAN = new RegExp(`${SPAN_EDGE}${SPAN_CONTENT}+${SPAN_EDGE}`, "g");

/** Jeder Bereich in Backticks als Platzhalter gleicher Länge; null, wenn der Text die Platzhalter schon enthält */
function maskSpans(text: string): { masked: string; contents: string[] } | null {
  const spans = literalSpans(text);
  if (spans.length > 0 && (text.includes(SPAN_CONTENT) || text.includes(SPAN_EDGE))) return null;
  const contents: string[] = [];
  let masked = "";
  let from = 0;
  for (const [start, end] of spans) {
    contents.push(text.slice(start + 1, end - 1));
    masked += text.slice(from, start) + SPAN_EDGE + SPAN_CONTENT.repeat(end - start - 2) + SPAN_EDGE;
    from = end;
  }
  return { masked: masked + text.slice(from), contents };
}

/** Setzt die Bereiche der Reihe nach wieder ein, im gelesenen Text ohne Backticks; null, wenn einer fehlt, geteilt oder anders lang ist */
function unmaskSpans(text: string, contents: readonly string[], tick = "`"): string | null {
  let index = 0;
  const restored = text.replace(MASKED_SPAN, (masked) => {
    const content = contents[index++];
    return content?.length === masked.length - 2 ? `${tick}${content}${tick}` : masked;
  });
  return index === contents.length && !restored.includes(SPAN_CONTENT) ? restored : null;
}

/**
 * Die Knöpfe F/K/U lassen Bereiche in Backticks unberührt (#2102): `toggle` sieht sie nur als Platzhalter gleicher Länge,
 * ihre Regeln greifen so auf kein Zeichen darin. Danach kommen die Bereiche zurück, die Auswahl bleibt, wo sie ist.
 */
export function withSpansMasked(text: string, toggle: (masked: string) => TextEdit | null): TextEdit | null {
  const mask = maskSpans(text);
  // Backticks ohne Gegenstück könnten im ausgeblendeten Text ein Paar bilden; dann ändert der Knopf nichts
  if (!mask || unmaskSpans(plainFormattedText(mask.masked), mask.contents, "") !== plainFormattedText(text)) return null;
  const edit = toggle(mask.masked);
  if (!edit || mask.contents.length === 0) return edit;
  const restored = unmaskSpans(edit.text, mask.contents);
  // Der Parser entscheidet: Liest er im echten Text etwas anderes als im ausgeblendeten, ändert der Knopf nichts
  return restored !== null && plainFormattedText(restored) === unmaskSpans(plainFormattedText(edit.text), mask.contents, "")
    ? { ...edit, text: restored }
    : null;
}
