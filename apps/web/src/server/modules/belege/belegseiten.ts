import { createPdfReader } from "@speicherstadt/pdf";
import { eq } from "drizzle-orm";
import { SEITEN_HOECHSTENS, type SeitenAngaben } from "../../../lib/belegseiten.ts";
import { db, schema } from "../../db/index.ts";
import { env } from "../../env.ts";
import { loadFile } from "../../storage.ts";
import { type Belegseiten, belegseiten, type Seitentext } from "./belegseiten-merker.ts";

export type { Seitentext } from "./belegseiten-merker.ts";

/* Die Seiten eines Belegs aus der Ablage (#2155): Beleg → Prüfsumme → belegseiten-merker.ts. Die Rechte prüft, wer hier aufruft */

/** Mehr Wörter hat keine Belegseite; darüber fehlt der Rest in der Textebene */
const WOERTER_HOECHSTENS = 5000;

let geteilt: Belegseiten | undefined;

/** Ein Leser für den ganzen Server. Im Image steht der gebündelte Einstieg des Prozesses in PDF_WORKER_PATH, sonst startet der Baustein seinen eigenen */
function seiten(): Belegseiten {
  const einstieg = env().PDF_WORKER_PATH;
  geteilt ??= belegseiten(
    createPdfReader({ maxPages: SEITEN_HOECHSTENS, maxWords: WOERTER_HOECHSTENS, ...(einstieg ? { workerCommand: [process.execPath, einstieg] } : {}) }),
  );
  return geteilt;
}

/** Prüfsumme des Belegs, wenn er ein PDF ist; die Rechte prüft, wer hier aufruft */
async function pdfBeleg(id: string): Promise<string | null> {
  const [doc] = await db
    .select({ sha256: schema.documents.sha256, mimeType: schema.documents.mimeType })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return doc?.mimeType === "application/pdf" ? doc.sha256 : null;
}

/** Null: kein Beleg mit dieser ID oder kein PDF */
export async function belegSeitenAngaben(id: string): Promise<SeitenAngaben | null> {
  const sha256 = await pdfBeleg(id);
  return sha256 ? seiten().angaben(sha256, () => loadFile(sha256)) : null;
}

export async function belegSeitenbild(id: string, seite: number, breite: number): Promise<Uint8Array | null> {
  const sha256 = await pdfBeleg(id);
  return sha256 ? seiten().bild(sha256, () => loadFile(sha256), seite, breite) : null;
}

export async function belegSeitentext(id: string, seite: number): Promise<Seitentext | null> {
  const sha256 = await pdfBeleg(id);
  return sha256 ? seiten().text(sha256, () => loadFile(sha256), seite) : null;
}
