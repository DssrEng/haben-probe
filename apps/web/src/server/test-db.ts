import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

/*
 * Integrationstests laufen nur mit TEST_DATABASE_URL. Die Datenbank dort dient nur als Einstieg: Daneben legen die
 * Tests <name>_vorlage (einmal je Lauf migriert, `setup` als globalSetup) und je Vitest-Worker <name>_<Nummer> an,
 * damit die Testdateien parallel laufen. Alle werden dabei gelöscht und neu angelegt.
 *
 * Zwischen Testdateien auf demselben Worker leert `setupTestDb` die Worker-Datenbank per TRUNCATE und stellt die
 * wenigen Startzeilen der Migrationen wieder her, statt 700+ Mal DROP/CREATE DATABASE samt globalem Checkpoint
 * auszulösen. Weicht der Schema-Fingerabdruck (Tabellen, Spalten, Trigger, Funktionen, Policies, Indizes, Rollen,
 * Migrationen) von der Vorlage ab oder fordert ein Test `{ freshDb: true }` an, wird die Datenbank frisch geklont.
 */
const baseUrl = process.env.TEST_DATABASE_URL;
const VORLAGE_DATEI = "vorlage.json";

export interface SetupTestDbOptions {
  /** Datenbank trotz passendem Schema-Fingerabdruck frisch aus der Vorlage klonen */
  freshDb?: boolean;
  /** Echte Typst-PDFs statt Platzhalter-PDF rendern (für Tests, die PDF-Inhalt, Schriften oder Bilder prüfen) */
  echtePdf?: boolean;
}

interface VorlageStand {
  fingerprint: string;
  tables: string[];
  seeds: { table: string; rowsJson: string }[];
  sequences: { name: string; lastValue: string }[];
}

/** Dieselbe Verbindung mit einer anderen Datenbank */
function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.slice(1));
}

/** Name der migrierten Vorlage, aus der jede Testdatei ihre Datenbank klont */
function templateName(url: string): string {
  return `${databaseName(url)}_vorlage`;
}

/** Die Datenbank dieses Workers (VITEST_POOL_ID: 1 bis maxWorkers); ohne TEST_DATABASE_URL undefined */
export const testDatabaseUrl = baseUrl && withDatabase(baseUrl, `${databaseName(baseUrl)}_${process.env.VITEST_POOL_ID ?? "1"}`);

/*
 * Temp-Ordner der Tests: `setup` legt je Lauf $TMPDIR/haben-test-<PID>-… an und setzt TMPDIR, TMP und TEMP darauf. Worker und ihre
 * Kindprozesse erben das, jedes `tmpdir()` zeigt also in den Ordner des Laufs, den `setup` am Ende löscht. Bricht ein
 * Lauf ab, ohne aufzuräumen, löscht der nächste Lauf dessen Ordner, sobald der Prozess nicht mehr lebt.
 */
const RUN_PREFIX = "haben-test-";

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Löscht Ordner abgebrochener Läufe, deren Prozess nicht mehr läuft; Ordner laufender Läufe bleiben */
export function removeAbandonedRunDirs(base = tmpdir()): void {
  for (const name of readdirSync(base)) {
    const pid = Number(new RegExp(`^${RUN_PREFIX}(\\d+)-`).exec(name)?.[1]);
    if (pid && pid !== process.pid && !processAlive(pid)) rmSync(join(base, name), { recursive: true, force: true });
  }
}

/** Legt den Temp-Ordner eines Laufs unter `base` an, nach dem Aufräumen abgebrochener Läufe; `remove` löscht ihn samt Inhalt */
export function createRunDir(base = tmpdir()): { root: string; remove: () => void } {
  removeAbandonedRunDirs(base);
  const root = mkdtempSync(join(base, `${RUN_PREFIX}${process.pid}-`));
  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}

/** TMPDIR, TMP und TEMP zeigen auf `dir` (Windows liest TEMP und TMP); die Rückgabe stellt die alten Werte wieder her */
export function redirectTempDirs(dir: string): () => void {
  const names = ["TMPDIR", "TMP", "TEMP"] as const;
  const before = names.map((name) => process.env[name]);
  for (const name of names) process.env[name] = dir;
  return () =>
    names.forEach((name, i) => {
      if (before[i] === undefined) delete process.env[name];
      else process.env[name] = before[i];
    });
}

/**
 * Belegordner des Workers: je Worker einer, beim nächsten Aufruf geleert. Ein Ordner je Testdatei sammelte sich sonst
 * bis zum Ende des Laufs an.
 */
export function workerDocumentsDir(): string {
  const dir = join(tmpdir(), `haben-belege-${process.env.VITEST_POOL_ID ?? "1"}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Wendet alle Migrationen auf die Datenbank hinter `url` an */
async function migrateTestDb(url: string): Promise<void> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
  } finally {
    await sql.end();
  }
}

/** Legt `database` neu an, als Kopie von `template` (ohne Vorlage leer); bestehende Verbindungen dorthin werden getrennt */
async function recreateDatabase(url: string, database: string, template?: string): Promise<void> {
  const admin = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await admin`drop database if exists ${admin(database)} with (force)`;
    // Ab PostgreSQL 15 (Strategie WAL_LOG) kopiert das eine kleine Vorlage in rund 0,1 s; Migrationen bräuchten 0,6 s
    if (template) await admin`create database ${admin(database)} template ${admin(template)}`;
    else await admin`create database ${admin(database)}`;
  } finally {
    await admin.end();
  }
}

/** Deterministischer SHA-256 über Schema, Trigger, Funktionen, Policies, Indizes, Rollen und Migrationen */
async function schemaFingerprint(sql: postgres.Sql): Promise<string> {
  const [row] = await sql<{ snap: unknown }[]>`
    select jsonb_build_object(
      'classes', coalesce((select jsonb_agg(jsonb_build_array(relname, relkind, relrowsecurity, relforcerowsecurity, coalesce(relacl::text, '')) order by relname)
        from pg_class where relnamespace = 'public'::regnamespace), '[]'::jsonb),
      'cols', coalesce((select jsonb_agg(jsonb_build_array(c.relname, a.attname, a.atttypid::regtype::text, a.attnotnull, a.attnum) order by c.relname, a.attnum)
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped), '[]'::jsonb),
      'triggers', coalesce((select jsonb_agg(jsonb_build_array(c.relname, t.tgname, t.tgenabled, pg_get_triggerdef(t.oid)) order by c.relname, t.tgname)
        from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where c.relnamespace = 'public'::regnamespace and not t.tgisinternal), '[]'::jsonb),
      'procs', coalesce((select jsonb_agg(jsonb_build_array(p.proname, pg_get_function_identity_arguments(p.oid), p.prosrc) order by p.proname, pg_get_function_identity_arguments(p.oid))
        from pg_proc p where p.pronamespace = 'public'::regnamespace), '[]'::jsonb),
      'policies', coalesce((select jsonb_agg(jsonb_build_array(tablename, policyname, cmd, roles, qual, with_check) order by tablename, policyname)
        from pg_policies where schemaname = 'public'), '[]'::jsonb),
      'indexes', coalesce((select jsonb_agg(jsonb_build_array(tablename, indexname, indexdef) order by tablename, indexname)
        from pg_indexes where schemaname = 'public'), '[]'::jsonb),
      'roles', coalesce((select jsonb_agg(jsonb_build_array(rolname, rolsuper, rolcreatedb, rolcreaterole, rolcanlogin) order by rolname)
        from pg_roles where rolname like 'haben%'), '[]'::jsonb),
      'dbacl', coalesce((select datacl::text from pg_database where datname = current_database()), ''),
      'migrations', coalesce((select jsonb_agg(jsonb_build_array(id, hash) order by id)
        from drizzle.__drizzle_migrations), '[]'::jsonb)
    ) as snap`;
  return createHash("sha256").update(JSON.stringify(row!.snap)).digest("hex");
}

/** Liest Tabellen, Schema-Fingerabdruck und Startzeilen aus der migrierten Vorlage */
async function captureVorlage(url: string): Promise<VorlageStand> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const fingerprint = await schemaFingerprint(sql);
    const tableRows = await sql<{ tablename: string }[]>`select tablename from pg_tables where schemaname = 'public' order by tablename`;
    const tables = tableRows.map((r) => r.tablename);
    const seeds: { table: string; rowsJson: string }[] = [];
    for (const table of tables) {
      const [res] = await sql.unsafe<{ rows_json: string | null }[]>(`select jsonb_agg(to_jsonb(t))::text as rows_json from public."${table}" t`);
      if (res?.rows_json) seeds.push({ table, rowsJson: res.rows_json });
    }
    const seqRows = await sql<{ sequencename: string; last_value: string }[]>`
      select sequencename, last_value::text as last_value from pg_sequences where schemaname = 'public' and last_value is not null order by sequencename`;
    const sequences = seqRows.map((r) => ({ name: r.sequencename, lastValue: r.last_value }));
    return { fingerprint, tables, seeds, sequences };
  } finally {
    await sql.end();
  }
}

function readVorlageStand(): VorlageStand | null {
  const path = join(tmpdir(), VORLAGE_DATEI);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as VorlageStand;
}

/**
 * Leert die bestehende Worker-Datenbank per TRUNCATE und stellt die Startzeilen der Vorlage wieder her.
 * Gibt `null` zurück, wenn die Datenbank noch nicht existiert oder ihr Schema verändert wurde (dann klont `setupTestDb`).
 */
async function tryFastReset(adminUrl: string, workerUrl: string, workerDb: string, vorlage: VorlageStand): Promise<postgres.Sql | null> {
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    const [exists] = await admin`select 1 from pg_database where datname = ${workerDb}`;
    if (!exists) return null;
    await admin`select pg_terminate_backend(pid) from pg_stat_activity where datname = ${workerDb} and pid <> pg_backend_pid()`;
  } finally {
    await admin.end();
  }
  const sql = postgres(workerUrl, { max: 1, onnotice: () => {} });
  try {
    if ((await schemaFingerprint(sql)) !== vorlage.fingerprint) {
      await sql.end();
      return null;
    }
    const quoted = vorlage.tables.map((t) => `public."${t}"`).join(", ");
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      if (quoted) await tx.unsafe(`truncate ${quoted} restart identity cascade`);
      for (const { table, rowsJson } of vorlage.seeds) {
        await tx.unsafe(`insert into public."${table}" select * from jsonb_populate_recordset(null::public."${table}", ($1::text)::jsonb)`, [rowsJson]);
      }
      for (const { name, lastValue } of vorlage.sequences) {
        await tx`select setval(${`public."${name}"`}, ${lastValue}::bigint, true)`;
      }
    });
    return sql;
  } catch {
    await sql.end().catch(() => {});
    return null;
  }
}

/** Setzt die Umgebung und bringt die Datenbank des Workers auf den Stand der Vorlage. */
export async function setupTestDb(options: SetupTestDbOptions = {}): Promise<postgres.Sql> {
  Object.assign(process.env, {
    DATABASE_URL: testDatabaseUrl,
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "http://localhost:3000",
    HABEN_ENCRYPTION_KEY: process.env.HABEN_ENCRYPTION_KEY ?? randomBytes(32).toString("base64"),
    DOCUMENTS_DIR: workerDocumentsDir(),
    HABEN_TEST_STUB_PDF: options.echtePdf ? "" : "1",
  });
  const workerDb = databaseName(testDatabaseUrl!);
  const vorlage = options.freshDb ? null : readVorlageStand();
  let sql = vorlage ? await tryFastReset(baseUrl!, testDatabaseUrl!, workerDb, vorlage) : null;
  if (!sql) {
    await recreateDatabase(baseUrl!, workerDb, templateName(baseUrl!));
    sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
  }
  // Drizzle stellt den Client beim Einbinden um (Datum und Zeit als Text, JSON unverändert schreiben);
  // die Tests sind darauf geschrieben, wie für den Client der App
  const { drizzle } = await import("drizzle-orm/postgres-js");
  drizzle(sql);
  return sql;
}

/**
 * Leert Tabellen zwischen zwei Testfällen: `await leeren(sql)\`truncate … cascade\``. Auf festgeschriebenen und nur
 * anhängbaren Tabellen lehnen Trigger TRUNCATE ab (0201). Die Tests schalten dafür nur in dieser einen Transaktion die
 * Trigger ab, wie ein Replikat (`session_replication_role`, braucht einen Superuser wie den aus compose.yml und der CI);
 * die Sperren selbst bleiben unverändert. Nur für TRUNCATE, damit kein anderer Trigger nebenbei umgangen wird.
 *
 * Wird `audit_chain` geleert, legt leeren den Kopf der Kette neu an. Wird `audit_log` geleert, stehen die verbliebenen
 * Zeilen nur anhängbarer Tabellen (etwa `vat_items_since` aus den Migrationen) nicht mehr darin, und der Abgleich aus 0339
 * meldete sie. Sie kommen deshalb wieder hinein, wie beim Nachtrag in 0339, mit eingeschalteten Triggern, damit die Kette
 * sie verkettet; der Stichtag der Hashes beginnt wieder bei 0 (`auditNachtragen`).
 */
export function leeren(sql: postgres.Sql) {
  return async (strings: TemplateStringsArray, ...values: never[]): Promise<void> => {
    if (!/^\s*truncate\s/i.test(strings[0] ?? "")) throw new Error("leeren ist nur für TRUNCATE gedacht");
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx(strings, ...values);
      if (/\baudit_chain\b/.test(strings.join(""))) await tx`insert into audit_chain (id, seq, hash) values (1, 0, haben_audit_genesis())`;
      if (/\baudit_log\b/.test(strings.join(""))) {
        await tx`set local session_replication_role = origin`;
        await auditNachtragen(tx);
      }
    });
  };
}

/**
 * Trägt jede Zeile der nur anhängbaren Tabellen ohne Eintrag ins Audit-Log ein (wie der Nachtrag in 0339), nach einem
 * geleerten `audit_log`. Der Stichtag der Hashes (`audit_hash_since`, 0356) beginnt dann wieder bei 0, mit eigenem
 * Eintrag, sonst meldete die Prüfung ihn als nicht belegt.
 */
export async function auditNachtragen(tx: postgres.TransactionSql): Promise<void> {
  const [stichtag] = await tx<{ neu: boolean }[]>`select to_regclass('audit_hash_since') is not null
    and not exists (select 1 from audit_log where table_name = 'audit_hash_since') as neu`;
  if (stichtag?.neu) {
    await tx`set local session_replication_role = replica`;
    await tx`truncate audit_hash_since`;
    await tx`set local session_replication_role = origin`;
    await tx`insert into audit_hash_since (id, seq) values (1, 0)`;
  }
  // Wie haben_audit: ab 0356 mit den Hashes von PDF und XML, sonst meldete die Prüfung die Zeile
  const [hashFunktion] = await tx<{ da: boolean }[]>`select to_regprocedure('haben_audit_omitted_sha256(anyelement)') is not null as da`;
  const hashes = hashFunktion?.da ? " || haben_audit_omitted_sha256(t)" : "";
  await tx.unsafe(`DO $$
    DECLARE tbl text;
    BEGIN
      FOREACH tbl IN ARRAY haben_audited_append_only_tables() LOOP
        EXECUTE format($q$
          INSERT INTO audit_log (actor, table_name, row_id, action, old_value, new_value)
          SELECT 'test:leeren', %1$L, coalesce(x.j ->> 'id', (x.j ->> 'year') || coalesce(':' || (x.j ->> 'contact_id'), '')),
                 'INSERT', NULL, x.j
            FROM (SELECT (to_jsonb(t) - haben_audit_omitted_columns())${hashes} AS j FROM %1$I t) x
           WHERE NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.table_name = %1$L)
        $q$, tbl);
      END LOOP;
    END $$`);
}

/**
 * globalSetup von Vitest: legt den Temp-Ordner des Laufs an und lenkt TMPDIR, TMP und TEMP dorthin (die Worker erben das),
 * dann migriert es mit TEST_DATABASE_URL einmal je Lauf die Vorlage und speichert ihren Zustand für schnelles Leeren.
 * Die zurückgegebene Funktion löscht den Temp-Ordner am Ende des Laufs.
 */
export async function setup(): Promise<() => void> {
  const { root, remove } = createRunDir();
  const restore = redirectTempDirs(root);
  // Vitest ruft im Watch-Modus nach einer Änderung der Konfiguration erst teardown, dann wieder setup im selben Prozess
  const teardown = () => {
    restore();
    remove();
  };
  if (!baseUrl) return teardown;
  try {
    const template = templateName(baseUrl);
    await recreateDatabase(baseUrl, template);
    const vorlageUrl = withDatabase(baseUrl, template);
    await migrateTestDb(vorlageUrl);
    const stand = await captureVorlage(vorlageUrl);
    writeFileSync(join(root, VORLAGE_DATEI), JSON.stringify(stand));
  } catch (error) {
    teardown();
    throw error;
  }
  return teardown;
}
