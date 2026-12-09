import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { secretsAusDateien } from "./secret-dateien.ts";

describe("Secrets aus Dateien (<NAME>_FILE)", () => {
  let ordner: string;
  const datei = (name: string, inhalt: string) => {
    const pfad = join(ordner, name);
    writeFileSync(pfad, inhalt);
    return pfad;
  };
  beforeEach(() => {
    ordner = mkdtempSync(join(tmpdir(), "haben-secrets-"));
  });
  afterEach(() => rmSync(ordner, { recursive: true, force: true }));

  it("liest den Wert aus der Datei, ohne den Zeilenumbruch am Ende", () => {
    const umgebung: NodeJS.ProcessEnv = { BETTER_AUTH_SECRET_FILE: datei("auth", `${"a".repeat(32)}\n`) };
    secretsAusDateien({ umgebung });
    expect(umgebung.BETTER_AUTH_SECRET).toBe("a".repeat(32));
  });

  it("behält Zeilenumbrüche mitten im Wert und entfernt nur einen am Ende (auch CRLF)", () => {
    const umgebung: NodeJS.ProcessEnv = { EXTRACTION_API_KEY_FILE: datei("key", "zeile1\nzeile2\r\n") };
    secretsAusDateien({ umgebung });
    expect(umgebung.EXTRACTION_API_KEY).toBe("zeile1\nzeile2");
  });

  it("lässt Variablen ohne _FILE und leere _FILE unverändert", () => {
    const umgebung: NodeJS.ProcessEnv = { DATABASE_URL: "postgres://db/haben", HABEN_ENCRYPTION_KEY_FILE: "" };
    secretsAusDateien({ umgebung });
    expect(umgebung).toEqual({ DATABASE_URL: "postgres://db/haben", HABEN_ENCRYPTION_KEY_FILE: "" });
  });

  it("nimmt die Datei, wenn die Variable selbst leer gesetzt ist (Compose ohne Wert in .env)", () => {
    const umgebung: NodeJS.ProcessEnv = { DATABASE_URL: "", DATABASE_URL_FILE: datei("url", "postgres://db/haben") };
    secretsAusDateien({ umgebung });
    expect(umgebung.DATABASE_URL).toBe("postgres://db/haben");
  });

  it("bricht ab, wenn Variable und Datei beide gesetzt sind", () => {
    const umgebung: NodeJS.ProcessEnv = { HABEN_ENCRYPTION_KEY: "x", HABEN_ENCRYPTION_KEY_FILE: datei("k", "y") };
    expect(() => secretsAusDateien({ umgebung })).toThrow("HABEN_ENCRYPTION_KEY und HABEN_ENCRYPTION_KEY_FILE sind beide gesetzt");
  });

  it("nennt bei einer fehlenden Datei Variable und Pfad", () => {
    const pfad = join(ordner, "fehlt");
    expect(() => secretsAusDateien({ umgebung: { BETTER_AUTH_SECRET_FILE: pfad } })).toThrow(
      `BETTER_AUTH_SECRET_FILE: ${pfad} lässt sich nicht lesen (ENOENT)`,
    );
  });

  it("bricht bei einer leeren Datei ab", () => {
    expect(() => secretsAusDateien({ umgebung: { ANTHROPIC_API_KEY_FILE: datei("leer", "\n") } })).toThrow("ANTHROPIC_API_KEY_FILE");
  });

  it("verrät den Inhalt der Datei in keiner Fehlermeldung", () => {
    const geheim = "streng-geheim-123";
    const umgebung: NodeJS.ProcessEnv = { OIDC_CLIENT_SECRET: geheim, OIDC_CLIENT_SECRET_FILE: datei("s", geheim) };
    expect(() => secretsAusDateien({ umgebung })).toThrow(expect.objectContaining({ message: expect.not.stringContaining(geheim) }));
  });

  it("liest keine Datei für Variablen außerhalb der Liste", () => {
    const lesen = vi.fn(() => "x");
    secretsAusDateien({ umgebung: { LEXOFFICE_API_URL_FILE: "/etc/passwd", ENABLE_BANKING_KEY_FILE: "/run/secrets/enablebanking.pem" }, lesen });
    expect(lesen).not.toHaveBeenCalled();
  });
});

describe("env() mit Secrets aus Dateien", () => {
  let ordner: string;
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    ordner = mkdtempSync(join(tmpdir(), "haben-secrets-env-"));
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    vi.stubEnv("HABEN_ENCRYPTION_KEY", "");
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(ordner, { recursive: true, force: true });
  });

  it("startet nur mit Dateien für Datenbank und Schlüssel", async () => {
    const schreiben = (name: string, inhalt: string) => {
      writeFileSync(join(ordner, name), `${inhalt}\n`);
      return join(ordner, name);
    };
    const schluessel = Buffer.alloc(32, 7).toString("base64");
    vi.stubEnv("DATABASE_URL_FILE", schreiben("db", "postgres://haben:pw@db:5432/haben"));
    vi.stubEnv("BETTER_AUTH_SECRET_FILE", schreiben("auth", "s".repeat(40)));
    vi.stubEnv("HABEN_ENCRYPTION_KEY_FILE", schreiben("enc", schluessel));
    const e = (await import("./env.ts")).env();
    expect(e.DATABASE_URL).toBe("postgres://haben:pw@db:5432/haben");
    expect(e.BETTER_AUTH_SECRET).toBe("s".repeat(40));
    expect(e.HABEN_ENCRYPTION_KEY).toBe(schluessel);
  });

  it("lädt die Eigentümerverbindung nicht in den Server", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://haben:pw@db:5432/haben");
    vi.stubEnv("BETTER_AUTH_SECRET", "s".repeat(40));
    vi.stubEnv("HABEN_ENCRYPTION_KEY", Buffer.alloc(32).toString("base64"));
    vi.stubEnv("MIGRATION_DATABASE_URL", "");
    writeFileSync(join(ordner, "owner"), "postgres://owner:geheim@db:5432/haben");
    vi.stubEnv("MIGRATION_DATABASE_URL_FILE", join(ordner, "owner"));
    (await import("./env.ts")).env();
    expect(process.env.MIGRATION_DATABASE_URL).toBe("");
  });

  it("nennt bei fehlendem Schlüssel Variable, .env-Name und _FILE", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://haben:pw@db:5432/haben");
    vi.stubEnv("HABEN_ENCRYPTION_KEY", Buffer.alloc(32).toString("base64"));
    await expect((async () => (await import("./env.ts")).env())()).rejects.toThrow("fehlt: AUTH_SECRET in .env oder BETTER_AUTH_SECRET_FILE");
  });
});
