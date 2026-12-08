import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseSync, Visitor } from "oxc-parser";

/*
 * Cent-Spalten sind bigint mit mode: "number" (#2587): integer endet bei 2.147.483.647 Cent, also bei rund 21,4 Mio. € je
 * Wert. Geprüft wird die Spaltendefinition in schema.ts: Eine Kette, die mit `.$type<Cents>()` endet, muss bei `bigint`
 * beginnen, gleich welche Aufrufe dazwischen stehen (`integer("x").notNull().$type<Cents>()` fällt auf). Läuft mit
 * `bun run lint`.
 */

const SCHEMA = fileURLToPath(new URL("../../apps/web/src/server/db/schema.ts", import.meta.url));

type Knoten = {
  type: string;
  start: number;
  name?: string;
  callee?: Knoten;
  object?: Knoten;
  property?: Knoten;
  typeArguments?: Knoten | null;
};

/** Name der Funktion, mit der die Kette beginnt: `integer("x").notNull().$type<Cents>()` → integer */
function wurzelAufruf(knoten: Knoten): string | null {
  let aktuell: Knoten = knoten;
  while (aktuell.type === "CallExpression") {
    const callee = aktuell.callee;
    if (callee?.type === "Identifier") return callee.name ?? null;
    if (callee?.type !== "MemberExpression" || !callee.object) return null;
    aktuell = callee.object;
  }
  return null;
}

/** Zeichenposition und Wurzelfunktion der Cent-Spalten, die nicht als bigint beginnen */
export function centSpaltenOhneBigint(code: string): { start: number; wurzel: string }[] {
  const befunde: { start: number; wurzel: string }[] = [];
  new Visitor({
    CallExpression: (node) => {
      const knoten = node as unknown as Knoten;
      if (knoten.callee?.type !== "MemberExpression" || knoten.callee.property?.name !== "$type" || !knoten.typeArguments) return;
      // Nur eine Spalte, deren eigener Typ Cents ist; ein jsonb mit Cents darin bleibt JSON
      const typ = code.slice(knoten.typeArguments.start + 1, knoten.typeArguments.end - 1);
      if (!/^\s*Cents(\s*\[\s*\])?(\s*\|\s*(null|undefined))*\s*$/.test(typ)) return;
      const wurzel = wurzelAufruf(knoten);
      if (wurzel !== null && wurzel !== "bigint") befunde.push({ start: knoten.start, wurzel });
    },
  }).visit(parseSync("schema.ts", code).program);
  return befunde;
}

if (import.meta.main) {
  const code = readFileSync(SCHEMA, "utf8");
  const befunde = centSpaltenOhneBigint(code);
  for (const befund of befunde) {
    const zeile = code.slice(0, befund.start).split("\n").length;
    console.error(
      `apps/web/src/server/db/schema.ts:${zeile}  Cent-Spalte als ${befund.wurzel}: Cent-Beträge sind bigint mit mode: "number", damit ein Wert nicht bei 21,4 Mio. € endet (#2587).`,
    );
  }
  if (befunde.length > 0) {
    console.error(`\nCent-Spalten: ${befunde.length} ${befunde.length === 1 ? "Verstoß" : "Verstöße"}`);
    process.exit(1);
  }
}
