import { alternativeInsertIndex, canOfferAsOptional, type QuoteLineKind, quoteLineNumbers, withoutQuoteLine, withQuoteLineKind } from "@haben/core";
import { emptyLine, type LineState } from "../lib/editor-lines.ts";
import { Icon } from "./Icon.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "./MoreActionsMenu.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/*
 * Positionen im Angebot (#358): Statt einer Auswahl „Art“ legt man optionale Positionen und Alternativen gezielt an und
 * stellt sie im Menü der Position um. Die Regeln (Nummern 1a, 1b, wer mitwandert, wer nachrückt) stehen in
 * angebotspositionen.ts.
 */

type Editor = Pick<InvoiceEditorModel, "lines" | "setLines" | "setDirty" | "special" | "quote">;

const kindsOf = (lines: readonly LineState[]) => lines.map((l) => l.kind);
const withKinds = (lines: LineState[], kinds: readonly (QuoteLineKind | null)[]) => lines.map((l, i) => (l.kind === kinds[i] ? l : { ...l, kind: kinds[i]! }));

/** Nummern der Positionen wie auf dem Blatt; außerhalb des Angebots fortlaufend */
export function positionNumbers(lines: readonly LineState[], quote: boolean): string[] {
  return quote ? quoteLineNumbers(kindsOf(lines)) : lines.map((_, i) => String(i + 1));
}

function newLine(editor: Editor, kind: QuoteLineKind | null, like: LineState | undefined): LineState {
  return { ...emptyLine(like?.unit ?? "Std.", editor.special ? 0 : (like?.taxRate ?? 1900)), kind };
}

/** Position entfernen; im Angebot rückt die erste Alternative an die Stelle ihrer Hauptposition */
export function removeLine(editor: Editor, key: number) {
  editor.setLines((prev) => {
    const index = prev.findIndex((l) => l.key === key);
    const rest = prev.filter((l) => l.key !== key);
    return editor.quote ? withKinds(rest, withoutQuoteLine(kindsOf(prev), index)) : rest;
  });
  editor.setDirty(true);
}

/** Umstellen im Menü der Position: optional anbieten oder in die Angebotssumme aufnehmen */
export function kindActions(editor: Editor, index: number, sperrgrund: string): ActionMenuItem[] {
  const kinds = kindsOf(editor.lines);
  const umstellen = (kind: QuoteLineKind | null) => {
    editor.setLines((prev) => withKinds(prev, withQuoteLineKind(kindsOf(prev), index, kind)));
    editor.setDirty(true);
  };
  if (kinds[index] !== null) return [{ key: "summe", label: "In Angebotssumme aufnehmen", trenner: true, onSelect: () => umstellen(null) }];
  const gesperrt = !canOfferAsOptional(kinds, index);
  return [
    {
      key: "optional",
      label: "Als optional anbieten",
      trenner: true,
      disabled: gesperrt,
      beschreibung: gesperrt ? sperrgrund : undefined,
      onSelect: () => umstellen("optional"),
    },
  ];
}

/** „Alternative hinzufügen“ unter einer normalen Position: neue Zeile hinter ihrer letzten Alternative */
export function AlternativeHinzufuegen({ editor, index, nummer }: { editor: Editor; index: number; nummer: string }) {
  return (
    <button
      type="button"
      className="btn btn-ghost line-add-alternative"
      aria-label={`Alternative hinzufügen zu Position ${nummer}`}
      onClick={() => {
        editor.setLines((prev) => {
          const at = alternativeInsertIndex(kindsOf(prev), index);
          return [...prev.slice(0, at), newLine(editor, "alternative", prev[index]), ...prev.slice(at)];
        });
        editor.setDirty(true);
      }}
    >
      <Icon name="plus" size={16} /> Alternative hinzufügen
    </button>
  );
}

/** Unter der Liste: „Position hinzufügen“, im Angebot mit Pfeil für „Optionale Position hinzufügen“ */
export function PositionHinzufuegen({ editor }: { editor: Editor }) {
  const anhaengen = (kind: QuoteLineKind | null) => {
    editor.setLines((prev) => [...prev, newLine(editor, kind, prev.at(-1))]);
    editor.setDirty(true);
  };
  const knopf = (
    <button type="button" className="btn btn-dashed" onClick={() => anhaengen(null)}>
      <Icon name="plus" size={16} /> Position hinzufügen
    </button>
  );
  if (!editor.quote) return knopf;
  return (
    <div className="split-btn split-btn-dashed">
      {knopf}
      <MoreActionsMenu
        label="Weitere Arten von Positionen"
        icon="chevron-down"
        items={[{ key: "optional", label: "Optionale Position hinzufügen", onSelect: () => anhaengen("optional") }]}
      />
    </div>
  );
}

/** Kennzeile über einer optionalen Position oder Alternative, wie auf dem Blatt */
export function KindTag({ kind, mainNumber }: { kind: QuoteLineKind | null; mainNumber: string | null }) {
  if (kind === null) return null;
  return <p className="line-kind-tag">{kind === "alternative" && mainNumber ? `Alternative zu Pos. ${mainNumber}` : "Optional"}</p>;
}
