import type { Betreiber } from "../lib/betreiber.ts";
import { env } from "./env.ts";

/**
 * Die Betreiber-Angaben (#949) aus HABEN_BETREIBER_*, `null`, solange keine gesetzt ist. Sie gehen auch ohne Anmeldung an den
 * Browser (Anmeldeseite): Deshalb nur diese vier Werte, nie das Objekt aus `env()`.
 */
export function betreiberAngaben(): Betreiber | null {
  const e = env();
  const angaben: Betreiber = {
    name: e.HABEN_BETREIBER_NAME ?? null,
    supportUrl: e.HABEN_BETREIBER_SUPPORT_URL ?? null,
    impressumUrl: e.HABEN_BETREIBER_IMPRESSUM_URL ?? null,
    datenschutzUrl: e.HABEN_BETREIBER_DATENSCHUTZ_URL ?? null,
  };
  return Object.values(angaben).some((wert) => wert !== null) ? angaben : null;
}
