import { formatEuro } from "@haben/core";
import {
  type FintsClient,
  type FintsKonto,
  fintsKannUeberweisen,
  fintsSynchronisieren,
  fintsUeberweisen,
  fintsUeberweisungAbbrechen,
  fintsUeberweisungBestaetigen,
  fintsUeberweisungMitTan,
  type FintsUeberweisungsAntwort,
} from "@haben/import";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { BankError } from "./bank-error.ts";
import { fintsGeheimnisVerschluesseln } from "./fints-geheim.ts";
import {
  ergebnisAnhaengen,
  type FestgehalteneUeberweisung,
  fintsUeberweisungsKonten,
  gespeicherterClient,
  ueberweisungFesthalten,
  updKonto,
} from "./fints-ueberweisung.ts";
import { type FintsSchritt, mitTan, vorgangMerken } from "./fints-vorgang.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { today as todayInGermany } from "../../today.ts";

/*
 * Ablauf einer Überweisung über FinTS (#2722), zwischen Browser und Bank: festhalten, senden, Prüfung des Empfängers,
 * TAN, Ergebnis anhängen. Jede Ausnahme nach dem Festhalten gilt als „unklar“: Dann kann die Bank den Auftrag haben.
 */

/** betrag: was die Rückfrage gezeigt hat, in Cent; weicht der offene Betrag inzwischen ab, überweist Haben nicht */
export const fintsUeberweisenSchema = z.object({
  documentId: z.uuid(),
  bankAccountId: z.uuid(),
  skonto: z.boolean().default(false),
  betrag: z.number().int().positive(),
});

interface Sitzung {
  actor: string;
  connectionId: string;
  client: FintsClient;
  pin: string;
  konto: FintsKonto;
}

type Pruefung = "match" | "closeMatch" | "noMatch" | "notApplicable" | null;

const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

const fertig = (ok: boolean, meldung: string): FintsSchritt => ({ art: "fertig", ok, meldung, hinweise: [], neu: 0 });

/** BPD, UPD und Kundensystem-ID kann jede Antwort der Bank ändern; sie gehen verschlüsselt mit der PIN zurück in die Verbindung */
async function bankdatenSpeichern(s: Sitzung) {
  await withActor(s.actor, (tx) =>
    tx
      .update(schema.fintsConnections)
      .set({ ciphertext: fintsGeheimnisVerschluesseln({ pin: s.pin, bankdaten: s.client.config.bankingInformation }) })
      .where(eq(schema.fintsConnections.id, s.connectionId)),
  );
}

/** Hängt das Ergebnis an und sagt der Person, was es heißt */
async function ende(s: Sitzung, fest: FestgehalteneUeberweisung, antwort: FintsUeberweisungsAntwort, pruefung: Pruefung): Promise<FintsSchritt> {
  await bankdatenSpeichern(s).catch(() => undefined);
  const betrag = `${formatEuro(fest.amount)} an ${fest.name}`;
  if (antwort.art === "ausgefuehrt") {
    await ergebnisAnhaengen(s.actor, fest.itemId, "ausgefuehrt", pruefung);
    return fertig(true, `Die Bank hat die Überweisung über ${betrag} ausgeführt. Bezahlt ist der Beleg, sobald der Bankabgleich die Abbuchung zuordnet.`);
  }
  if (antwort.art === "abgelehnt") {
    await ergebnisAnhaengen(s.actor, fest.itemId, "abgelehnt", pruefung, antwort.meldung || null);
    return fertig(false, `Die Bank hat die Überweisung über ${betrag} nicht ausgeführt. ${antwort.meldung}`.trim());
  }
  const meldung = antwort.art === "unklar" ? antwort.meldung : "Unerwartete Antwort der Bank.";
  await ergebnisAnhaengen(s.actor, fest.itemId, "unklar", pruefung, meldung || null);
  return fertig(
    false,
    `Ob die Bank die Überweisung über ${betrag} ausgeführt hat, ist unklar. ${meldung} Sieh im Online-Banking nach, bevor du noch einmal überweist.`.replace(
      /\s+/g,
      " ",
    ),
  );
}

/** Ein Schritt der Bank, der nach der Antwort ausgeführt wird; eine Ausnahme heißt „unklar“ */
async function schritt(
  s: Sitzung,
  fest: FestgehalteneUeberweisung,
  pruefung: Pruefung,
  senden: () => Promise<FintsUeberweisungsAntwort>,
  hinweis: string | null = null,
) {
  let antwort: FintsUeberweisungsAntwort;
  try {
    antwort = await senden();
  } catch (error) {
    return ende(s, fest, { art: "unklar", meldung: text(error) }, pruefung);
  }
  return weiter(s, fest, antwort, pruefung, hinweis);
}

/** Abbrechen bei der Bank; ohne Antwort von lib-fints bleibt „gesendet“ stehen und sperrt weiter */
function abbrecher(s: Sitzung, fest: FestgehalteneUeberweisung, ueberweisung: string, pruefung: Pruefung) {
  return async (): Promise<FintsSchritt> => {
    let antwort: FintsUeberweisungsAntwort | undefined;
    try {
      antwort = await fintsUeberweisungAbbrechen(s.client, ueberweisung);
    } catch (error) {
      return ende(s, fest, { art: "unklar", meldung: text(error) }, pruefung);
    }
    if (!antwort) return fertig(false, "Die Überweisung war bei der Bank nicht mehr offen. Sieh im Online-Banking nach, ob sie ausgeführt wurde.");
    // Abgebrochen und nicht ausgeführt heißt für die Person: nicht überwiesen, kein Fehler der Bank
    if (antwort.art === "abgelehnt") {
      await ergebnisAnhaengen(s.actor, fest.itemId, "abgelehnt", pruefung, "Abgebrochen");
      return fertig(true, "Abgebrochen. Die Bank hat nichts überwiesen.");
    }
    return ende(s, fest, antwort, pruefung);
  };
}

/** Führt eine Antwort der Bank weiter: TAN oder Entscheidung als Schritt für den Browser, sonst das Ergebnis */
function weiter(
  s: Sitzung,
  fest: FestgehalteneUeberweisung,
  antwort: FintsUeberweisungsAntwort,
  pruefung: Pruefung,
  hinweis: string | null,
): Promise<FintsSchritt> | FintsSchritt {
  if (antwort.art === "tan") {
    const { anfrage } = antwort;
    const vorgang = vorgangMerken(
      s.actor,
      "tan",
      async ({ tan }) => {
        if (!anfrage.entkoppelt && !tan?.trim()) return weiter(s, fest, antwort, pruefung, "Bitte die TAN eingeben.");
        const ausstehend = anfrage.entkoppelt ? "Noch nicht freigegeben. Bitte in der App der Bank bestätigen und dann weiter." : null;
        return schritt(
          s,
          fest,
          pruefung,
          () => fintsUeberweisungMitTan(s.client, { referenz: anfrage.referenz, tan: anfrage.entkoppelt ? undefined : tan?.trim() }),
          ausstehend,
        );
      },
      Date.now(),
      abbrecher(s, fest, antwort.ueberweisung, pruefung),
    );
    return { art: "tan", vorgang, text: anfrage.text, entkoppelt: anfrage.entkoppelt, bild: anfrage.bild ?? null, hinweis };
  }
  if (antwort.art === "empfaenger") {
    const { pruefung: p } = antwort;
    // Passt der Name und will die Bank trotzdem eine Bestätigung, bestätigt Haben ohne Rückfrage (README von lib-fints)
    if (p.ergebnis === "match") return schritt(s, fest, "match", () => fintsUeberweisungBestaetigen(s.client, p.ueberweisung));
    const abbrechen = abbrecher(s, fest, p.ueberweisung, p.ergebnis);
    const vorgang = vorgangMerken(
      s.actor,
      "empfaenger",
      async ({ bestaetigen }) => {
        if (!bestaetigen) return abbrechen();
        await ergebnisAnhaengen(s.actor, fest.itemId, "bestaetigt", p.ergebnis);
        return schritt(s, fest, p.ergebnis, () => fintsUeberweisungBestaetigen(s.client, p.ueberweisung));
      },
      Date.now(),
      abbrechen,
    );
    return { art: "empfaenger", vorgang, ergebnis: p.ergebnis, name: fest.name, iban: fest.iban, vorschlag: p.vorschlag, hinweise: p.hinweise };
  }
  return ende(s, fest, antwort, pruefung);
}

async function senden(s: Sitzung, input: z.infer<typeof fintsUeberweisenSchema>, heute: string): Promise<FintsSchritt> {
  const fest = await ueberweisungFesthalten(s.actor, input, heute);
  const auftrag = { name: fest.name, iban: fest.iban, betrag: fest.amount, zweck: fest.remittance, endToEndId: fest.endToEndId };
  return schritt(s, fest, null, () => fintsUeberweisen(s.client, s.konto, auftrag));
}

/**
 * „Über die Bank überweisen“ am Beleg. Fehlen in den gespeicherten BPD die Parameter, die lib-fints zum Überweisen
 * braucht (von einem älteren lib-fints gespeichert), synchronisiert Haben einmal, mit TAN, falls die Bank eine will.
 */
export async function fintsUeberweisungStarten(
  actor: string,
  rolle: string,
  input: z.input<typeof fintsUeberweisenSchema>,
  heute = todayInGermany(),
): Promise<FintsSchritt> {
  if (rolle !== "inhaber") throw new BankError("Nur der Inhaber kann überweisen.");
  const daten = fintsUeberweisenSchema.parse(input);
  const eintrag = (await fintsUeberweisungsKonten()).find((k) => k.bankAccountId === daten.bankAccountId);
  if (!eintrag) throw new BankError("Von diesem Konto kann Haben nicht über FinTS überweisen.");
  const [c] = await db.select().from(schema.fintsConnections).where(eq(schema.fintsConnections.id, eintrag.connectionId));
  if (!c) throw new BankError("Verbindung nicht gefunden.");
  const { client, pin } = gespeicherterClient(c);
  const sitzung = (konto: FintsKonto): Sitzung => ({ actor, connectionId: c.id, client, pin, konto });
  const konto = updKonto(client, eintrag.iban);
  if (konto && fintsKannUeberweisen(client, konto)) return senden(sitzung(konto), daten, heute);

  const nachher = async (): Promise<FintsSchritt> => {
    const neu = updKonto(client, eintrag.iban);
    if (!neu) return fertig(false, "Die Bank meldet das Konto nicht mehr. Bitte die Verbindung neu einrichten.");
    await bankdatenSpeichern(sitzung(neu));
    if (!fintsKannUeberweisen(client, neu))
      return fertig(false, "Die Bank erlaubt über FinTS keine Überweisung von diesem Konto, oder das gewählte TAN-Verfahren reicht dafür nicht.");
    return senden(sitzung(neu), daten, heute);
  };
  let antwort: Awaited<ReturnType<typeof fintsSynchronisieren>>;
  try {
    antwort = await fintsSynchronisieren(client);
  } catch (error) {
    return fertig(false, `Die Bank ist nicht erreichbar: ${text(error)}`);
  }
  return mitTan(actor, antwort, {
    weiter: (w) => fintsSynchronisieren(client, w),
    fertig: nachher,
    abgelehnt: async (meldung) => fertig(false, meldung),
    ausfall: async (error) => fertig(false, `Die Bank ist nicht erreichbar: ${text(error)}`),
  });
}
