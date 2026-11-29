import type { DauerbelegValues } from "../components/DauerbelegForm.tsx";

/** Vorlage als JSON und Vertrag als Datei für die Server Function saveDauerbeleg */
export function dauerbelegFormData(id: string | null, values: DauerbelegValues, file: File | null): FormData {
  const data = new FormData();
  if (id) data.set("id", id);
  data.set("vorlage", JSON.stringify(values));
  if (file) data.set("datei", file);
  return data;
}

/** Eine Betragszeile einer Vorlage, wie das Formular sie speichert (#1975) */
export type VorlagenBetrag = DauerbelegValues["amounts"][number];

/**
 * Beträge einer Vorlage beim Speichern (#1975). Jede Zeile ist eine Position mit Kategorie: Eine Zeile ohne eigene
 * Kategorie (neu angelegt oder „+ Steuersatz“) bekommt die Kategorie der Vorlage. Wechselt die Kategorie der Vorlage,
 * ziehen die Zeilen mit, die bisher nur die Kategorie der Vorlage trugen; eine eigene Position (etwa die Entnahme)
 * bleibt stehen. Ohne das zeigte die Vorlage die neue Kategorie, während jeder neue Beleg weiter auf das alte Konto buchte.
 */
export function vorlagenBetraege<Kategorie extends string>(
  betraege: readonly { taxRate: VorlagenBetrag["taxRate"]; net: number; tax: number }[],
  zeilen: readonly { category?: Kategorie | null; description?: string }[],
  vorlage: {
    /** Im Formular gewählte Kategorie der Vorlage */
    gewaehlt: Kategorie;
    /** Kategorie, mit der die Vorlage geladen wurde: nur zum Vergleich mit der Kategorie je Zeile */
    geladen: string;
  },
): { taxRate: VorlagenBetrag["taxRate"]; net: number; tax: number; category: Kategorie; description: string }[] {
  return betraege.map((betrag, i) => {
    const { category, description } = zeilen[i] ?? {};
    const eigene = category ?? null;
    return { ...betrag, category: eigene === null || eigene === vorlage.geladen ? vorlage.gewaehlt : eigene, description: description ?? "" };
  });
}
