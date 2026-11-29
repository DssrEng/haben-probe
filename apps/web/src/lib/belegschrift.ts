import { LETTERHEAD_FONTS, type LetterheadFont } from "@haben/core";

/** Wert der Auswahl „Schrift“ in der Gestaltung: eine Schrift oder die des Layouts */
export type Belegschrift = LetterheadFont | "layout";

const SCHRIFTEN = Object.keys(LETTERHEAD_FONTS) as LetterheadFont[];

/** Dateien je Schrift in packages/einvoice/fonts, ohne Endung; als WOFF2-Teilmenge in src/fonts/beleg (scripts/belegschriften) */
export const BELEGSCHRIFT_DATEIEN: Record<LetterheadFont, { normal: string; semibold: string }> = {
  "plex-sans": { normal: "IBMPlexSans-Regular", semibold: "IBMPlexSans-SemiBold" },
  "plex-serif": { normal: "IBMPlexSerif-Regular", semibold: "IBMPlexSerif-SemiBold" },
  "source-sans": { normal: "SourceSans3-Regular", semibold: "SourceSans3-Semibold" },
  "fira-sans": { normal: "FiraSans-Regular", semibold: "FiraSans-SemiBold" },
  figtree: { normal: "Figtree-Regular", semibold: "Figtree-SemiBold" },
  inter: { normal: "Inter-Regular", semibold: "Inter-SemiBold" },
  "libre-franklin": { normal: "LibreFranklin-Regular", semibold: "LibreFranklin-SemiBold" },
  literata: { normal: "Literata-Regular", semibold: "Literata-SemiBold" },
  lora: { normal: "Lora-Regular", semibold: "Lora-SemiBold" },
  "nunito-sans": { normal: "NunitoSans-Regular", semibold: "NunitoSans-SemiBold" },
};

export const istBelegschrift = (value: string): value is Belegschrift => value === "layout" || value in LETTERHEAD_FONTS;

/** CSS-Familie, in der sich eine Schrift in der Auswahl zeigt; die Regeln dazu stehen in styles.css („Beleg …“) */
export const belegFamilie = (font: LetterheadFont): string =>
  `"Beleg ${LETTERHEAD_FONTS[font].name}", ${LETTERHEAD_FONTS[font].serif ? "serif" : "sans-serif"}`;

/** Schrift, in der ein Eintrag steht: seine eigene; „Wie im Layout“ die des Layouts, wo eines feststeht, sonst keine */
export function schriftDesEintrags(value: string, layoutFont: LetterheadFont | undefined): LetterheadFont | undefined {
  if (value === "layout") return layoutFont;
  return value in LETTERHEAD_FONTS ? (value as LetterheadFont) : undefined;
}

/**
 * Einträge der Auswahl: „Wie im Layout“ allein oben, darunter die Schriften ohne und mit Serifen in der Reihenfolge von
 * LETTERHEAD_FONTS. Keine Schrift setzt eine Einstellung der Firma voraus; käme eine dazu, fiele sie hier weg statt
 * ausgegraut zu stehen (DESIGN.md).
 */
export function schriftGruppen(
  layoutFont: LetterheadFont | undefined,
): { titel: string; optionen: { value: Belegschrift; label: string; beschreibung?: string }[] }[] {
  const eintrag = (font: LetterheadFont) => ({ value: font, label: LETTERHEAD_FONTS[font].name });
  return [
    {
      titel: "",
      optionen: [
        layoutFont
          ? { value: "layout", label: `Wie im Layout (${LETTERHEAD_FONTS[layoutFont].name})` }
          : // Ohne festes Layout (Einstellungen) kann es je Belegart eine andere sein
            { value: "layout", label: "Wie im Layout", beschreibung: "Jedes Layout bringt seine Schrift mit" },
      ],
    },
    { titel: "Ohne Serifen", optionen: SCHRIFTEN.filter((font) => !LETTERHEAD_FONTS[font].serif).map(eintrag) },
    { titel: "Mit Serifen", optionen: SCHRIFTEN.filter((font) => LETTERHEAD_FONTS[font].serif).map(eintrag) },
  ];
}
