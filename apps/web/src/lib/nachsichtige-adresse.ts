/*
 * Adressparameter einer Seite nachsichtig prüfen: Ein ungültiger Wert (`?von=quatsch`, ein alter oder von Hand
 * geänderter Link) fällt weg, statt die Seite mit einer Fehlerseite (500) abzubrechen; die übrigen bleiben. Das Schema
 * prüft weiter wie bisher, auch zod und zod/mini gemischt. Das Ergebnis ist selbst ein Standard Schema mit den Typen des
 * Schemas, so kennen Router, Links und `useSearch` dieselben Felder wie vorher.
 */

type Pfadteil = PropertyKey | { key: PropertyKey };
type Ergebnis<T> = { value: T; issues?: undefined } | { issues: readonly { path?: readonly Pfadteil[] | undefined }[] };
type Typen = { input: unknown; output: unknown };
type Adressschema = { "~standard": { validate: (wert: unknown) => Ergebnis<unknown> | Promise<Ergebnis<unknown>>; types?: Typen | undefined } };
type Ausgabe<S extends Adressschema> = NonNullable<S["~standard"]["types"]>["output"];

const schluessel = (teil: Pfadteil | undefined) => (teil !== undefined && typeof teil === "object" ? teil.key : teil);

function pruefe(schema: Adressschema, wert: Record<string, unknown>): Ergebnis<unknown> {
  const ergebnis = schema["~standard"].validate(wert);
  if (ergebnis instanceof Promise) throw new Error("Adressparameter brauchen ein Schema, das ohne await prüft.");
  return ergebnis;
}

/** Lässt jeden Parameter weg, den das Schema bemängelt, und prüft den Rest */
export function nachsichtigPruefen<S extends Adressschema>(schema: S, search: Record<string, unknown>): Ausgabe<S> {
  let rest = search;
  // Jede Runde nimmt mindestens einen Parameter weg; mehr Runden als Parameter gibt es nicht
  for (let runde = 0; runde <= Object.keys(search).length; runde++) {
    const ergebnis = pruefe(schema, rest);
    if (!ergebnis.issues) return ergebnis.value as Ausgabe<S>;
    const falsch = new Set(ergebnis.issues.map((i) => schluessel(i.path?.[0])).filter((k) => k !== undefined && Object.hasOwn(rest, k)));
    if (falsch.size === 0) break;
    rest = Object.fromEntries(Object.entries(rest).filter(([k]) => !falsch.has(k)));
  }
  // Bemängelt das Schema etwas ohne Parameter (Prüfung über mehrere Felder), gilt die Adresse ohne Parameter
  const leer = pruefe(schema, {});
  if (leer.issues) throw new Error("Das Schema der Adressparameter lässt keine leere Adresse zu.");
  return leer.value as Ausgabe<S>;
}

/** Für `validateSearch` der Route: das Schema, nur nachsichtig (nachsichtigPruefen) */
export function nachsichtig<S extends Adressschema>(
  schema: S,
): { "~standard": { version: 1; vendor: "haben"; validate: (wert: unknown) => { value: Ausgabe<S> }; types?: S["~standard"]["types"] } } {
  return {
    "~standard": {
      version: 1,
      vendor: "haben",
      validate: (wert) => ({ value: nachsichtigPruefen(schema, wert !== null && typeof wert === "object" ? (wert as Record<string, unknown>) : {}) }),
    },
  };
}
