import { PRIVATENTNAHME } from "@haben/core";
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
 * Schlüssel und Verweis einer Zeile gehen mit; passt ein Verweis nicht mehr (Zeile entfernt, anderer Satz, selbst keine
 * Entnahme mehr), fällt er weg, denn maßgeblich ist der Betrag der Entnahme, nicht der Verweis.
 */
export function vorlagenBetraege<Kategorie extends string>(
  betraege: readonly { taxRate: VorlagenBetrag["taxRate"]; net: number; tax: number }[],
  zeilen: readonly { category?: Kategorie | null; description?: string; zeilenKey?: string; parentKey?: string | null }[],
  vorlage: {
    /** Im Formular gewählte Kategorie der Vorlage */
    gewaehlt: Kategorie;
    /** Kategorie, mit der die Vorlage geladen wurde: nur zum Vergleich mit der Kategorie je Zeile */
    geladen: string;
  },
): { taxRate: VorlagenBetrag["taxRate"]; net: number; tax: number; category: Kategorie; description: string; key?: string; parentKey?: string }[] {
  const gespeichert = betraege.map((betrag, i) => {
    const { category, description, zeilenKey } = zeilen[i] ?? {};
    const eigene = category ?? null;
    return {
      ...betrag,
      category: eigene === null || eigene === vorlage.geladen ? vorlage.gewaehlt : eigene,
      description: description ?? "",
      ...(zeilenKey ? { key: zeilenKey } : {}),
    };
  });
  return gespeichert.map((zeile, i) => {
    const parentKey = zeilen[i]?.parentKey;
    const ausgang = parentKey ? gespeichert.find((z) => z.key === parentKey) : undefined;
    const passt = ausgang && zeile.category === PRIVATENTNAHME && ausgang.category !== PRIVATENTNAHME && ausgang.taxRate === zeile.taxRate;
    return passt ? { ...zeile, parentKey: parentKey! } : zeile;
  });
}
