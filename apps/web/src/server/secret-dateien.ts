import { readFileSync } from "node:fs";

/**
 * Geheime Werte, die statt als Variable auch als Datei kommen dürfen: `<NAME>_FILE` nennt den Pfad, etwa ein Docker- oder
 * Kubernetes-Secret unter /run/secrets. So steht der Wert weder in `.env` noch in `docker inspect`. Der Schlüssel von
 * Enable Banking fehlt hier: `ENABLE_BANKING_KEY_FILE` gab es schon vorher, mit eigener Regel (bank-sync.ts).
 */
export const SECRET_DATEI_VARIABLEN = [
  "DATABASE_URL",
  "MIGRATION_DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "HABEN_ENCRYPTION_KEY",
  "HABEN_SETUP_CODE",
  "HABEN_METRICS_TOKEN",
  "OIDC_CLIENT_SECRET",
  "ANTHROPIC_API_KEY",
  "EXTRACTION_API_KEY",
  "EBAY_DELETION_TOKEN",
] as const;

/**
 * Liest für jede Variable aus `namen` (Standard `SECRET_DATEI_VARIABLEN`) mit gesetztem `<NAME>_FILE` die Datei in `<NAME>`. Ein
 * Zeilenumbruch am Ende fällt weg (`echo … > datei`). Fehler nennen Variable und Pfad, nie den Inhalt. Sind beide
 * gesetzt, bricht der Start ab, statt still einen Wert zu bevorzugen; leer gilt wie in `env()` als nicht gesetzt.
 */
export function secretsAusDateien({
  namen = SECRET_DATEI_VARIABLEN,
  umgebung = process.env,
  lesen = (pfad) => readFileSync(pfad, "utf8"),
}: {
  namen?: readonly string[];
  umgebung?: NodeJS.ProcessEnv;
  lesen?: (pfad: string) => string;
} = {}) {
  for (const name of namen) {
    const pfad = umgebung[`${name}_FILE`];
    if (!pfad) continue;
    if (umgebung[name]) throw new Error(`${name} und ${name}_FILE sind beide gesetzt; nur eines davon angeben.`);
    let wert: string;
    try {
      wert = lesen(pfad).replace(/\r?\n$/, "");
    } catch (fehler) {
      const code = (fehler as NodeJS.ErrnoException).code;
      throw new Error(`${name}_FILE: ${pfad} lässt sich nicht lesen${code ? ` (${code})` : ""}.`);
    }
    if (!wert) throw new Error(`${name}_FILE: ${pfad} ist leer.`);
    umgebung[name] = wert;
  }
}
