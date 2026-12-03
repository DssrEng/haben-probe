import { z } from "zod";
import { z as mini } from "zod/mini";
import { describe, expect, it } from "vitest";
import { nachsichtig, nachsichtigPruefen } from "./nachsichtige-adresse.ts";

describe("Adressparameter nachsichtig prüfen", () => {
  const schema = mini.object({
    filter: mini.optional(mini.enum(["offen", "zugeordnet", "alle"])),
    von: mini.optional(mini.iso.date()),
    bis: mini.optional(mini.iso.date()),
  });
  const bank = (search: Record<string, unknown>) => nachsichtigPruefen(schema, search);

  it("lässt einen ungültigen Wert weg und behält die übrigen", () => {
    expect(bank({ von: "quatsch", bis: "2026-12-31", filter: "offen" })).toEqual({ bis: "2026-12-31", filter: "offen" });
    expect(bank({ filter: "quatsch" })).toEqual({});
  });

  it("mehrere ungültige Werte auf einmal", () => {
    expect(bank({ von: "2026-02-30", bis: 7, filter: "offen" })).toEqual({ filter: "offen" });
  });

  it("gültige Adresse unverändert, auch mit zod statt zod/mini", () => {
    expect(bank({ von: "2026-01-01", filter: "alle" })).toEqual({ von: "2026-01-01", filter: "alle" });
    const jahr = z.object({ jahr: z.number().int().min(2000).max(2100).optional() });
    expect(nachsichtigPruefen(jahr, { jahr: 2026 })).toEqual({ jahr: 2026 });
    expect(nachsichtigPruefen(jahr, { jahr: 1800 })).toEqual({});
  });

  it("Prüfung über mehrere Felder ohne Pfad: Adresse ohne Parameter", () => {
    const paar = z.object({ a: z.string().optional(), b: z.string().optional() }).refine((x) => !(x.a && !x.b));
    expect(nachsichtigPruefen(paar, { a: "x" })).toEqual({});
  });

  it("als Standard Schema für validateSearch: nie ein Fehler, nur der Wert", () => {
    expect(nachsichtig(schema)["~standard"].validate({ von: "quatsch", filter: "alle" })).toEqual({ value: { filter: "alle" } });
  });
});
