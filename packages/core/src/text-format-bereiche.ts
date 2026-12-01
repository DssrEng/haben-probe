import type { TextEdit } from "./text-format-edit.ts";
import { literalSpans, plainFormattedText } from "./text-format.ts";

/** Steht für den Inhalt eines Bereichs in Backticks (#2102): ein Buchstabe, den niemand tippt; so ist der Bereich ein Wort */
export const SPAN_CONTENT = "\uA66E";

/** Der Inhalt jedes Bereichs in Backticks als Platzhalterbuchstaben gleicher Länge; null, wenn der Text den Buchstaben schon enthält */
function maskSpans(text: string): { masked: string; contents: string[] } | null {
  const spans = literalSpans(text);
  if (spans.length > 0 && text.includes(SPAN_CONTENT)) return null;
  const contents: string[] = [];
  let masked = "";
  let from = 0;
  for (const [start, end] of spans) {
    const content = text.slice(start + 1, end - 1);
    contents.push(content);
    masked += text.slice(from, start + 1) + SPAN_CONTENT.repeat(content.length);
    from = end - 1;
  }
  return { masked: masked + text.slice(from), contents };
}

/**
 * Setzt den Inhalt der Bereiche wieder ein. Wo die gelesenen Abschnitte neu geschrieben wurden, fehlen die Backticks
 * (der Parser gibt sie nicht weiter); dort kommen sie um den Inhalt zurück, die Auswahl umfasst sie dann.
 */
function unmaskSpans(edit: TextEdit, contents: readonly string[]): TextEdit | null {
  const added: number[] = [];
  let text = "";
  let from = 0;
  let index = 0;
  for (const match of edit.text.matchAll(new RegExp(`${SPAN_CONTENT}+`, "g"))) {
    const [at, end] = [match.index, match.index + match[0].length];
    const content = contents[index++];
    const [open, close] = [edit.text[at - 1] === "`", edit.text[end] === "`"];
    if (content?.length !== match[0].length || open !== close) return null;
    text += edit.text.slice(from, at) + (open ? content : `\`${content}\``);
    if (!open) added.push(at, end);
    from = end;
  }
  if (index !== contents.length) return null;
  // Vor dem Inhalt kommt ein Backtick dazu, dahinter einer: Eine Stelle am Anfang bleibt vor ihm, eine am Ende rückt hinter ihn
  const moved = (position: number) => position + added.filter((at, i) => (i % 2 === 0 ? position > at : position >= at)).length;
  return { text: text + edit.text.slice(from), start: moved(edit.start), end: moved(edit.end) };
}

/**
 * Die Knöpfe F/K/U lassen Bereiche in Backticks unberührt (#2102): `toggle` sieht ihren Inhalt nur als Platzhalterbuchstaben,
 * ihre Regeln greifen so auf kein Zeichen darin. Danach kommt der Inhalt zurück.
 */
export function mitBereichenAusgeblendet(text: string, toggle: (masked: string) => TextEdit | null): TextEdit | null {
  const mask = maskSpans(text);
  if (!mask) return null;
  const edit = toggle(mask.masked);
  if (!edit || mask.contents.length === 0) return edit;
  const restored = unmaskSpans(edit, mask.contents);
  // Der Parser entscheidet: Liest er die Bereiche nicht mehr als solche, stünden Backticks im Text
  return restored && plainFormattedText(restored.text) === plainFormattedText(text) ? restored : null;
}
