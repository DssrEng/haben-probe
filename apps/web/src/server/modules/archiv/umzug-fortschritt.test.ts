import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";

// Der Test schreibt nicht in Postgres: `progressSaver` bekommt ein nachgebautes `db`, die echte Verbindung bleibt zu
vi.mock("../../db/index.ts", async () => ({ schema: await import("../../db/schema.ts") }));

const { progressSaver } = await import("./umzug-lauf.ts");

/** Merkt sich, welchen Fortschritt jedes `update(…).set(…)` geschrieben hätte */
function fakeDb() {
  const geschrieben: unknown[] = [];
  const q = { update: () => ({ set: (werte: { progress: unknown }) => ({ where: async () => void geschrieben.push(structuredClone(werte.progress)) }) }) };
  return { q: q as unknown as Db, geschrieben };
}

const fortschritt = (): LexofficeImportProgress => ({
  phase: "belege",
  contacts: 0,
  contactsLinked: 0,
  listed: 0,
  imported: 0,
  skipped: 0,
  files: 0,
  failed: [],
});

describe("progressSaver", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("schreibt höchstens einmal je Sekunde, mit force sofort", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
    const { q, geschrieben } = fakeDb();
    const progress = fortschritt();
    const save = progressSaver(q, "lauf-1", progress);
    await save();
    progress.imported = 1;
    await save();
    expect(geschrieben).toHaveLength(1);
    await save(true);
    expect(geschrieben).toEqual([expect.objectContaining({ imported: 0 }), expect.objectContaining({ imported: 1 })]);
    vi.setSystemTime(1_000_000 + 1_000);
    progress.imported = 2;
    await save();
    expect(geschrieben.at(-1)).toMatchObject({ imported: 2 });
    expect(geschrieben).toHaveLength(3);
  });

  it("ergänzt den Fortschritt mit vorher nur, wenn er geschrieben wird", async () => {
    const { q, geschrieben } = fakeDb();
    const progress = fortschritt();
    const vorher = vi.fn(() => {
      progress.skipped += 1;
    });
    const save = progressSaver(q, "lauf-1", progress, vorher);
    await save();
    await save();
    expect(vorher).toHaveBeenCalledTimes(1);
    expect(geschrieben).toEqual([expect.objectContaining({ skipped: 1 })]);
  });

  it("drosselt je Lauf, nicht über alle Läufe", async () => {
    const { q, geschrieben } = fakeDb();
    await progressSaver(q, "lauf-1", fortschritt())();
    await progressSaver(q, "lauf-2", fortschritt())();
    expect(geschrieben).toHaveLength(2);
  });
});
