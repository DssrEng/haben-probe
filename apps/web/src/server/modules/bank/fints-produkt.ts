import { readFileSync } from "node:fs";
import type { FintsProdukt } from "@haben/import";
import pkg from "../../../../../../package.json" with { type: "json" };
import { BankError } from "./bank-error.ts";
import { env } from "../../env.ts";

/*
 * Produktregistrierung für FinTS (#654, #2423). Die Deutsche Kreditwirtschaft vergibt die Nummer je Produkt und
 * Hersteller; sie darf nur im registrierten Produkt stehen, nicht im veröffentlichten Quellcode. Das offizielle Image
 * bringt deshalb die Nummer des Projekts als Datei mit, die das Containerfile aus einem Build-Secret schreibt
 * (Klarstellung der DK vom 2. Dezember 2026, Speicherstadt/haben#2423). FINTS_PRODUKT_ID geht vor: für eigene Builds, die
 * sich selbst registrieren, und als Ausweg, falls die eingebaute Nummer gesperrt wird. Ohne beides bleibt FinTS aus.
 */

/** Wohin das Containerfile die Nummer des offiziellen Builds schreibt */
export const FINTS_PRODUKT_DATEI = "/app/fints-produkt-id";

/** Wie FINTS_PRODUKT_ID in env.ts: HKVVB Produktbezeichnung an..25 */
const NUMMER = /^[0-9A-Za-z]{1,25}$/;

/** Die Nummer aus dem Image; null ohne Datei (eigener Build, Entwicklung) oder mit einem Inhalt, der keine Nummer ist */
function eingebauteNummer(datei: string): string | null {
  try {
    const nummer = readFileSync(datei, "utf8").trim();
    return NUMMER.test(nummer) ? nummer : null;
  } catch {
    return null;
  }
}

/** FinTS-Produktversion an..5 (HKVVB): Haupt- und Nebenversion von Haben, etwa „0.9“ */
export function fintsProduktVersion(version: string): string {
  return version.split(".").slice(0, 2).join(".").slice(0, 5);
}

export function fintsProdukt(datei = FINTS_PRODUKT_DATEI): FintsProdukt | null {
  const id = env().FINTS_PRODUKT_ID ?? eingebauteNummer(datei);
  return id ? { id, version: fintsProduktVersion(pkg.version) } : null;
}

export function fintsConfigured(): boolean {
  return fintsProdukt() !== null;
}

export function fintsProduktOderFehler(): FintsProdukt {
  const produkt = fintsProdukt();
  if (!produkt)
    throw new BankError(
      "FinTS ist nicht eingerichtet: Dieser Build bringt keine Registrierungsnummer mit. Der Betreiber nimmt das offizielle Image oder trägt eine eigene in FINTS_PRODUKT_ID ein.",
    );
  return produkt;
}
