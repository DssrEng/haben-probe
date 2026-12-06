import { type PageText, PdfError, type PdfReader } from "@speicherstadt/pdf";
import { bildbreite, type SeitenAngaben, type SeitenGrund } from "../../../lib/belegseiten.ts";

/*
 * Seiten eines PDF-Belegs für die Vorschau (#2155): je Seite ein Bild und die Wörter mit ihrer Lage, aus dem Baustein
 * @speicherstadt/pdf. Das PDF liest dort ein eigener Prozess mit Zeit- und Speichergrenze (MuPDF als WebAssembly), nie
 * der Server; der Browser bekommt nur Bilder und Text. Fertiges bleibt im Speicher: Der Schlüssel ist die Prüfsumme,
 * die Datei dazu ändert sich nicht.
 */

const BILDER_BYTES = 64 * 1024 * 1024;
const TEXTE_HOECHSTENS = 300;
const ANGABEN_HOECHSTENS = 500;

export type Seitentext = PageText;

type Leser = Pick<PdfReader, "info" | "pageImage" | "pageText">;
type Laden = () => Promise<Uint8Array>;

const GRUENDE: Partial<Record<PdfError["code"], SeitenGrund>> = {
  unreadable: "unlesbar",
  page: "unlesbar",
  password: "passwort",
  "too-large": "aufwand",
  timeout: "aufwand",
  memory: "aufwand",
};

/** Die Meldung eines PdfError nennt nie Inhalt der Datei; alles andere (Datei fehlt im Speicher) gilt als Störung */
const grundVon = (fehler: unknown): SeitenGrund => (fehler instanceof PdfError ? (GRUENDE[fehler.code] ?? "stoerung") : "stoerung");

/** Zuletzt Benutztes bleibt, bis `grenze` überschritten ist (Anzahl oder Summe von `gewicht`); das Älteste fällt weg */
function merker<T>(grenze: number, gewicht: (wert: T) => number = () => 1) {
  const eintraege = new Map<string, T>();
  let summe = 0;
  return {
    hat: (schluessel: string) => eintraege.has(schluessel),
    lesen(schluessel: string): T | undefined {
      const wert = eintraege.get(schluessel);
      if (wert !== undefined) {
        eintraege.delete(schluessel);
        eintraege.set(schluessel, wert);
      }
      return wert;
    },
    merken(schluessel: string, wert: T) {
      const alt = eintraege.get(schluessel);
      if (alt !== undefined) summe -= gewicht(alt);
      eintraege.delete(schluessel);
      eintraege.set(schluessel, wert);
      summe += gewicht(wert);
      for (const [aeltester, eintrag] of eintraege) {
        if (summe <= grenze || aeltester === schluessel) break;
        eintraege.delete(aeltester);
        summe -= gewicht(eintrag);
      }
    },
  };
}

export interface Belegseiten {
  angaben: (sha256: string, laden: Laden) => Promise<SeitenAngaben>;
  /** PNG der Seite in einer der BILDBREITEN; null, wenn sich die Seite nicht darstellen lässt */
  bild: (sha256: string, laden: Laden, seite: number, breite: number) => Promise<Uint8Array | null>;
  /** Null, wenn sich die Seite nicht lesen lässt; eine Seite ohne Text (Scan) hat keine Zeilen */
  text: (sha256: string, laden: Laden, seite: number) => Promise<Seitentext | null>;
}

export function belegseiten(leser: Leser): Belegseiten {
  const angaben = merker<SeitenAngaben>(ANGABEN_HOECHSTENS);
  // Auch was sich nicht darstellen ließ (null): Ein PDF, das an einer Grenze scheitert, scheitert wieder daran
  const bilder = merker<Uint8Array | null>(BILDER_BYTES, (bild) => bild?.byteLength ?? 0);
  const texte = merker<Seitentext | null>(TEXTE_HOECHSTENS);
  /** Was gerade läuft; eine zweite Anfrage nach demselben wartet mit, statt den Prozess noch einmal zu beschäftigen */
  const unterwegs = new Map<string, Promise<unknown>>();

  function einmal<T>(schluessel: string, arbeit: () => Promise<T>): Promise<T> {
    const laeuft = unterwegs.get(schluessel) as Promise<T> | undefined;
    if (laeuft) return laeuft;
    const neu = arbeit().finally(() => unterwegs.delete(schluessel));
    unterwegs.set(schluessel, neu);
    return neu;
  }

  /** Eine Seite: aus dem Merker, sonst vom Leser. Eine Störung merkt sich niemand, der nächste Aufruf versucht es neu */
  async function seite<T>(gemerkt: ReturnType<typeof merker<T | null>>, schluessel: string, lesen: () => Promise<T>): Promise<T | null> {
    if (gemerkt.hat(schluessel)) return gemerkt.lesen(schluessel) ?? null;
    return einmal(schluessel, async () => {
      try {
        const wert = await lesen();
        gemerkt.merken(schluessel, wert);
        return wert;
      } catch (fehler) {
        if (grundVon(fehler) !== "stoerung") gemerkt.merken(schluessel, null);
        return null;
      }
    });
  }

  return {
    async angaben(sha256, laden) {
      const gemerkt = angaben.lesen(sha256);
      if (gemerkt) return gemerkt;
      return einmal(`angaben:${sha256}`, async (): Promise<SeitenAngaben> => {
        try {
          const { pages, sizes } = await leser.info({ key: sha256, load: laden });
          const ergebnis: SeitenAngaben = { ok: true, seiten: pages, groessen: sizes.map((s) => ({ breite: s.width, hoehe: s.height })) };
          angaben.merken(sha256, ergebnis);
          return ergebnis;
        } catch (fehler) {
          const ergebnis: SeitenAngaben = { ok: false, grund: grundVon(fehler) };
          if (ergebnis.grund !== "stoerung") angaben.merken(sha256, ergebnis);
          return ergebnis;
        }
      });
    },
    bild: (sha256, laden, nr, breite) =>
      seite(
        bilder,
        `bild:${sha256}:${nr}:${bildbreite(breite)}`,
        async () => (await leser.pageImage({ key: sha256, load: laden }, nr, bildbreite(breite))).png,
      ),
    text: (sha256, laden, nr) => seite(texte, `text:${sha256}:${nr}`, () => leser.pageText({ key: sha256, load: laden }, nr)),
  };
}
