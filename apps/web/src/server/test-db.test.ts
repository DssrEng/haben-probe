import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRunDir, redirectTempDirs, removeAbandonedRunDirs, setupTestDb, testDatabaseUrl, workerDocumentsDir } from "./test-db.ts";

// Testläufe ließen je Testdatei einen Belegordner in $TMPDIR liegen (zuletzt rund 46.000 Ordner, 25 GB)
describe("Temp-Ordner der Tests", () => {
  it("lenkt tmpdir() der Worker und ihrer Kindprozesse in den Ordner des Laufs", () => {
    expect(basename(tmpdir())).toMatch(/^haben-test-\d+-/);
    const kind = spawnSync(process.execPath, ["-e", "console.log(require('node:os').tmpdir())"], { encoding: "utf8" });
    expect(kind.stdout.trim()).toBe(tmpdir());
  });

  it("lenkt TMPDIR, TMP und TEMP um und stellt sie danach wieder her (Windows liest TEMP, Watch-Neustart)", () => {
    const vorher = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
    const ziel = mkdtempSync(join(tmpdir(), "umlenken-"));
    const zurueck = redirectTempDirs(ziel);
    try {
      expect([process.env.TMPDIR, process.env.TMP, process.env.TEMP]).toEqual([ziel, ziel, ziel]);
      expect(tmpdir()).toBe(ziel);
    } finally {
      zurueck();
    }
    expect({ TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP }).toEqual(vorher);
  });

  it("legt den Ordner des Laufs an und löscht ihn am Ende samt Inhalt", () => {
    const base = mkdtempSync(join(tmpdir(), "lauf-"));
    const { root, remove } = createRunDir(base);
    expect(root.startsWith(join(base, `haben-test-${process.pid}-`))).toBe(true);
    mkdirSync(join(root, "haben-belege-1", "ab"), { recursive: true });
    writeFileSync(join(root, "haben-belege-1", "ab", "datei"), "x");
    remove();
    expect(readdirSync(base)).toEqual([]);
  });

  it("nimmt je Worker einen Belegordner und leert ihn beim nächsten Aufruf", () => {
    const first = workerDocumentsDir();
    writeFileSync(join(first, "datei"), "x");
    const second = workerDocumentsDir();
    expect(second).toBe(first);
    expect(dirname(second)).toBe(tmpdir());
    expect(readdirSync(second)).toEqual([]);
  });

  it("löscht Ordner abgebrochener Läufe, lässt laufende und fremde Ordner stehen", () => {
    const base = mkdtempSync(join(tmpdir(), "abgebrochen-"));
    const beendet = spawnSync(process.execPath, ["-e", ""]).pid;
    // process.ppid: ein anderer Prozess, der noch läuft (Elternprozess des Workers)
    const bleiben = [`haben-test-${process.pid}-def456`, `haben-test-${process.ppid}-jkl012`, "haben-belege-ghi789"];
    for (const name of [`haben-test-${beendet}-abc123`, ...bleiben]) mkdirSync(join(base, name, "inhalt"), { recursive: true });
    removeAbandonedRunDirs(base);
    expect(existsSync(join(base, `haben-test-${beendet}-abc123`))).toBe(false);
    expect(readdirSync(base).sort()).toEqual(bleiben.sort());
  });
});

describe.skipIf(!testDatabaseUrl)("Worker-Datenbank wiederverwenden (Postgres)", () => {
  it("leert Nutzdaten per TRUNCATE, stellt Startzeilen exakt wieder her und klont nach Schemaänderung neu", async () => {
    const first = await setupTestDb({ freshDb: true });
    let vorlageAudit: readonly unknown[];
    try {
      expect(process.env.HABEN_TEST_STUB_PDF).toBe("1");
      vorlageAudit =
        await first`select id, actor, table_name, row_id, action, seq, encode(prev_hash, 'hex') as prev, encode(row_hash, 'hex') as hash from audit_log order by id`;
      await first`insert into company (id, name, kontenrahmen) values (1, 'Wegwerf-Firma', 'SKR03')`;
    } finally {
      await first.end();
    }

    // Zweiter Aufruf: schneller Reset statt DROP/CREATE DATABASE
    const second = await setupTestDb({ echtePdf: true });
    try {
      expect(process.env.HABEN_TEST_STUB_PDF).toBe("");
      expect(await second`select id from company`).toEqual([]);
      const danachAudit =
        await second`select id, actor, table_name, row_id, action, seq, encode(prev_hash, 'hex') as prev, encode(row_hash, 'hex') as hash from audit_log order by id`;
      expect(danachAudit).toEqual(vorlageAudit);
      // Schema verändern: der nächste Aufruf muss den geänderten Fingerabdruck erkennen und frisch klonen
      await second`create table _test_db_fremde_tabelle (id int)`;
    } finally {
      await second.end();
    }

    const third = await setupTestDb();
    try {
      expect(process.env.HABEN_TEST_STUB_PDF).toBe("1");
      const [fremd] = await third<{ vorhanden: string | null }[]>`select to_regclass('public._test_db_fremde_tabelle') as vorhanden`;
      expect(fremd!.vorhanden).toBeNull();
    } finally {
      await third.end();
    }
  }, 30_000);
});
