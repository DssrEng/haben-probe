import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { textPdf } from "./test-text-pdf.ts";

/* Seiten eines Belegs aus der Ablage für die Vorschau (#2155). Alle Daten sind erfunden. */

const PNG = [0x89, 0x50, 0x4e, 0x47];

describe.skipIf(!testDatabaseUrl)("Seiten eines Belegs aus der Ablage (Postgres, #2155)", () => {
  let documents: typeof import("./documents.ts");
  let belege: typeof import("./belegseiten.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    belege = await import("./belegseiten.ts");
    await leeren(sql)`truncate journal_lines, journal_entries, document_splits, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("zeigt die Seiten eines PDF-Belegs; ein Bild oder ein unbekannter Beleg hat keine", async () => {
    const pdf = await documents.uploadDocument(actor, { bytes: textPdf(["Nordlicht Hosting\nRechnung NL-900123"]), filename: "nordlicht.pdf" });
    const jpeg = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 7, 7, 95]),
      filename: "quittung.jpg",
    });
    expect(await belege.belegSeitenAngaben(pdf.id)).toMatchObject({ ok: true, seiten: 1 });
    expect([...((await belege.belegSeitenbild(pdf.id, 1, 600)) ?? []).slice(0, 4)]).toEqual(PNG);
    expect((await belege.belegSeitentext(pdf.id, 1))?.lines.at(-1)?.words.map((wort) => wort.text)).toEqual(["Rechnung", "NL-900123"]);

    const unbekannt = "00000000-0000-4000-8000-000000000000";
    for (const id of [jpeg.id, unbekannt]) {
      expect(await belege.belegSeitenAngaben(id)).toBeNull();
      expect(await belege.belegSeitenbild(id, 1, 600)).toBeNull();
      expect(await belege.belegSeitentext(id, 1)).toBeNull();
    }
  }, 30_000);
});
