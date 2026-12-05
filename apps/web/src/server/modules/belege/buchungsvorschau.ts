import { zeilenFuersJournal, type Cents, type Kontenrahmen } from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { userMessage } from "../../errors.ts";
import { accountName, openBooks } from "../buchhaltung/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { betraegeDerEingabe, positionenDerEingabe } from "./beleg-eingabe.ts";
import { euroAmounts } from "./belegbetraege.ts";
import { belegbuchungPlanen, belegBuchungstagIn, totalsOf, wirksameVorsteuer } from "./belegbuchung.ts";
import { pruefeBuchungsreife } from "./buchungsreife.ts";
import { documentInputSchema, type DocumentInput } from "./documents.ts";
import { resolveRate } from "./kurs.ts";
import { belegKategorie } from "./positionen.ts";

/*
 * „So wird gebucht“ (#1975): die Zeilen, mit denen Haben den Beleg buchen würde, aus dem Stand des Formulars, ohne zu
 * speichern. Dieselbe Prüfung und Rechnung wie beim Buchen (pruefeBuchungsreife, belegbuchungPlanen), mit den Konten des
 * Buchungsjahrs; lässt sich so nicht buchen, kommt der Grund statt der Zeilen.
 */

export interface VorschauZeile {
  account: string;
  name: string;
  debit: Cents;
  credit: Cents;
}

export type Buchungsvorschau = { kontenrahmen: Kontenrahmen; zeilen: VorschauZeile[] } | { problem: string };

export async function buchungsvorschau(id: string, input: DocumentInput): Promise<Buchungsvorschau> {
  const parsed = documentInputSchema.safeParse(input);
  if (!parsed.success) return { problem: parsed.error.issues[0]?.message ?? "Die Angaben lassen sich so nicht buchen." };
  try {
    return await db.transaction(async (tx) => {
      const [previous] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id));
      if (!previous) return { problem: "Beleg nicht gefunden." };
      const {
        amounts: _amounts,
        splits: _splits,
        positions: _positions,
        asset,
        category: _category,
        ownAccountId: _konto,
        kost1Id: _kost1,
        kost2Id: _kost2,
        privateShare: _privat,
        averageTaxRate: _satz,
        lautBelegVerworfen: _verworfen,
        statedGross: _gesamt,
        ...fields
      } = parsed.data;
      const rate = await resolveRate(tx, parsed.data, previous, (await loadCompany(tx)).tageskurs);
      const amounts = euroAmounts({ ...parsed.data, amounts: betraegeDerEingabe(parsed.data), exchangeRate: rate.exchangeRate });
      const positionen = positionenDerEingabe(parsed.data, amounts).map((p, i) => ({ ...p, position: i + 1 }));
      const doc = {
        ...previous,
        ...fields,
        ...rate,
        asset: belegKategorie(positionen) === "anlage" ? (asset ?? null) : null,
        ...totalsOf(amounts, fields.reverseCharge),
      };
      const firma = await openBooks(tx);
      const tag = await belegBuchungstagIn(tx, doc, firma);
      // Was das Buchen ablehnt, nennt die Vorschau als Grund; die Zeilen mit den Konten des Buchungsjahrs wie post()
      const satzzeilen = amounts.map((a) => ({ ...a, id: "", documentId: id, vorsteuerAnteil: a.vorsteuerAnteil ?? null }));
      await pruefeBuchungsreife(tx, doc, satzzeilen, positionen, firma, wirksameVorsteuer(firma, doc, satzzeilen).wirksameBetraege, tag);
      const { lines } = await belegbuchungPlanen(tx, doc, amounts, positionen, firma, tag);
      const imJahr = zeilenFuersJournal(firma.kontenrahmen, { jahr: Number(tag!.slice(0, 4)), herkunft: "document", ursprungsjahr: null, zeilen: lines });
      return {
        kontenrahmen: firma.kontenrahmen,
        zeilen: imJahr
          .filter((l) => l.debit !== 0 || l.credit !== 0)
          .map((l) => ({ account: l.account, name: accountName(firma.kontenrahmen, l.account), debit: l.debit, credit: l.credit })),
      };
    });
  } catch (error) {
    // Nur ein Fachfehler wird zum Grund; ein Programmfehler soll nicht als Grund in der Vorschau verschwinden
    const problem = userMessage(error);
    if (problem === undefined) throw error;
    return { problem };
  }
}
