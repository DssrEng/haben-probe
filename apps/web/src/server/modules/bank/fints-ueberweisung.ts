import { type Cents, pain001, sepaText, skontoOffer } from "@haben/core";
import { fintsClient, type FintsClient, type FintsKonto, fintsUeberweisungAngeboten } from "@haben/import";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { BankError } from "./bank-error.ts";
import { fintsGeheimnisLesen } from "./fints-geheim.ts";
import { fintsConfigured, fintsProduktOderFehler } from "./fints-produkt.ts";
import { berlinTime, newId, transferCandidates, ueberweisung } from "./sepa-transfers.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";

/*
 * Überweisung eines Belegs über FinTS (#2722): welche Konten es anbieten, was vor dem Auftrag festgehalten wird und was
 * die Bank meldete. Die Überweisung steht wie eine aus der SEPA-Datei in sepa_transfers und sepa_transfer_items, mit der
 * pain.001, die sie beschreibt; so findet der Bankabgleich sie über die EndToEndId, und der Vermerk am Beleg nennt sie.
 * Was die Bank meldete, steht in fints_transfer_results, nur angehängt; es gilt die letzte Zeile je Überweisung.
 */

export type FintsUeberweisungStatus = (typeof schema.fintsTransferResults.$inferSelect)["status"];
type Pruefung = (typeof schema.fintsTransferResults.$inferSelect)["payeeCheck"];

/** Nach diesen Ergebnissen kann die Bank das Geld schon abgebucht haben: Eine weitere Überweisung erst nach Freigabe */
const SPERREND: FintsUeberweisungStatus[] = ["gesendet", "bestaetigt", "unklar", "ausgefuehrt"];

export interface FintsUeberweisungsKonto {
  bankAccountId: string;
  name: string;
  iban: string;
}

/** Warum der Beleg gerade nicht über FinTS überwiesen werden kann: eine Überweisung, deren Abbuchung noch aussteht oder offen ist */
export interface FintsUeberweisungSperre {
  status: FintsUeberweisungStatus;
  am: Date;
  amount: Cents;
  meldung: string | null;
}

/** Was die Belegseite zum Überweisen über FinTS braucht; null, wenn es den Weg nicht gibt */
export interface BelegFintsUeberweisung {
  konten: FintsUeberweisungsKonto[];
  sperre: FintsUeberweisungSperre | null;
}

/** Eine gespeicherte Verbindung als Client, ohne Anfrage an die Bank */
export function gespeicherterClient(c: typeof schema.fintsConnections.$inferSelect): { client: FintsClient; pin: string } {
  const { pin, bankdaten } = fintsGeheimnisLesen(c.ciphertext);
  const client = fintsClient(
    fintsProduktOderFehler(),
    { url: c.url, blz: c.bankCode, benutzer: c.login, kundenId: c.customerId, pin },
    { bankingInformation: bankdaten, tanVerfahren: c.tanMethod, tanMedium: c.tanMedium },
  );
  return { client, pin };
}

/** Konto in den UPD der Verbindung zur IBAN */
export function updKonto(client: FintsClient, iban: string): FintsKonto | undefined {
  return client.config.bankingInformation.upd?.bankAccounts.find((k) => k.iban?.replace(/\s/g, "").toUpperCase() === iban);
}

/** Bankkonten mit FinTS-Verbindung, deren Bank für sie Überweisungen (HKCCS) anbietet; ausgeschlossene nicht */
export async function fintsUeberweisungsKonten(): Promise<(FintsUeberweisungsKonto & { connectionId: string })[]> {
  if (!fintsConfigured()) return [];
  const verbindungen = await db.select().from(schema.fintsConnections);
  const konten = await db
    .select({ id: schema.bankAccounts.id, name: schema.bankAccounts.name, iban: schema.bankAccounts.iban })
    .from(schema.bankAccounts)
    // Wie bei der SEPA-Datei: jedes Bankkonto außer Zahlungsdienstleistern
    .where(and(isNull(schema.bankAccounts.excludedAt), ne(schema.bankAccounts.purpose, "zahlungsdienstleister")));
  const namen = new Map(konten.map((k) => [k.id, k]));
  return verbindungen.flatMap((c) => {
    const { client } = gespeicherterClient(c);
    return c.accounts.flatMap((a) => {
      const konto = namen.get(a.bankAccountId);
      const upd = updKonto(client, a.iban);
      return konto && upd && fintsUeberweisungAngeboten(client, upd) ? [{ bankAccountId: konto.id, name: konto.name, iban: a.iban, connectionId: c.id }] : [];
    });
  });
}

/** Die letzte Überweisung über FinTS zum Beleg, deren Ergebnis eine weitere sperrt; null ohne */
export async function fintsSperre(documentId: string, tx: Tx | typeof db = db): Promise<(FintsUeberweisungSperre & { itemId: string }) | null> {
  const letzte = tx
    .selectDistinctOn([schema.fintsTransferResults.transferItemId], {
      itemId: schema.fintsTransferResults.transferItemId,
      status: schema.fintsTransferResults.status,
      message: schema.fintsTransferResults.message,
    })
    .from(schema.fintsTransferResults)
    .orderBy(schema.fintsTransferResults.transferItemId, desc(schema.fintsTransferResults.createdAt))
    .as("letzte");
  const rows = await tx
    .select({
      itemId: letzte.itemId,
      status: letzte.status,
      meldung: letzte.message,
      am: schema.sepaTransfers.createdAt,
      amount: schema.sepaTransferItems.amount,
    })
    .from(letzte)
    .innerJoin(schema.sepaTransferItems, eq(schema.sepaTransferItems.id, letzte.itemId))
    .innerJoin(schema.sepaTransfers, eq(schema.sepaTransfers.id, schema.sepaTransferItems.transferId))
    .where(and(eq(schema.sepaTransferItems.documentId, documentId), inArray(letzte.status, SPERREND)))
    .orderBy(desc(schema.sepaTransfers.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

/** Bereich an der Belegseite: nur für den Inhaber, nur solange der Beleg über die Bank offen ist und sich überweisen lässt */
export async function belegFintsUeberweisungFuer(rolle: string, documentId: string): Promise<BelegFintsUeberweisung | null> {
  if (rolle !== "inhaber") return null;
  const konten = await fintsUeberweisungsKonten();
  if (konten.length === 0) return null;
  const [c] = await transferCandidates([documentId]);
  if (!c || c.problem || !c.iban) return null;
  const sperre = await fintsSperre(documentId);
  return {
    konten: konten.map(({ connectionId: _, ...k }) => k),
    sperre: sperre && { status: sperre.status, am: sperre.am, amount: sperre.amount, meldung: sperre.meldung },
  };
}

/** Was vor dem Auftrag an die Bank feststeht */
export interface FestgehalteneUeberweisung {
  itemId: string;
  name: string;
  iban: string;
  amount: Cents;
  remittance: string;
  endToEndId: string;
}

/**
 * Hält die Überweisung fest, bevor sie an die Bank geht, mit „gesendet“ als Ergebnis. Unter einer Sperre je Beleg: Ein
 * zweiter Klick, ein zweiter Tab oder ein Neustart finden die erste und überweisen nicht noch einmal.
 */
export async function ueberweisungFesthalten(
  actor: string,
  input: { documentId: string; bankAccountId: string; skonto: boolean },
  heute: string,
  now = new Date(),
): Promise<FestgehalteneUeberweisung> {
  const [account] = await db.select().from(schema.bankAccounts).where(eq(schema.bankAccounts.id, input.bankAccountId));
  const debtorIban = account?.iban;
  if (!account || !debtorIban) throw new BankError("Das Konto hat keine IBAN.");
  const company = await loadCompany();
  const debtorName = (company.kontoinhaber || company.name).trim();
  if (debtorName === "") throw new BankError("Der Firmenname fehlt in den Einstellungen; er steht als Auftraggeber in der Überweisung.");
  return withActor(actor, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`fints-ueberweisung:${input.documentId}`}, 0))`);
    if (await fintsSperre(input.documentId, tx)) throw new BankError("Für diesen Beleg läuft schon eine Überweisung über die Bank oder ist ausgeführt.");
    const [c] = await transferCandidates([input.documentId]);
    if (!c) throw new BankError("Der Beleg ist nicht mehr offen.");
    const iban = c.iban;
    if (c.problem || !iban) throw new BankError(c.problem ?? "IBAN fehlt");
    const offer = input.skonto && c.documentDate ? skontoOffer(c.skontoTerms, c.documentDate, heute, c.open) : null;
    if (input.skonto && !offer) throw new BankError("Skonto ist heute nicht mehr möglich.");
    const skonto = offer ? { percent: offer.term.percent, amount: offer.amount } : null;
    const { amount, remittance } = ueberweisung(c, skonto);
    // Wie die Bank es bekommt: im SEPA-Zeichensatz, ohne dass lib-fints etwas ändert
    const name = sepaText(c.supplierName, 70);
    const zweck = sepaText(remittance, 140);
    const endToEndId = newId();
    const messageId = newId();
    const pain = pain001({
      messageId,
      paymentInfoId: `${messageId}-1`,
      createdAt: berlinTime.format(now).replace(" ", "T"),
      executionDate: heute,
      debtor: { name: debtorName, iban: debtorIban },
      transactions: [{ endToEndId, amount, creditor: { name, iban }, remittance: zweck }],
    });
    if (!pain.ok) throw new BankError(pain.problems.join("; "));
    const [transfer] = await tx
      .insert(schema.sepaTransfers)
      .values({ bankAccountId: account.id, messageId, executionDate: heute, numberOfTransactions: 1, controlSum: amount, xml: pain.xml })
      .returning({ id: schema.sepaTransfers.id });
    const [item] = await tx
      .insert(schema.sepaTransferItems)
      .values({
        transferId: transfer!.id,
        documentId: c.documentId,
        endToEndId,
        amount,
        skonto: skonto?.amount ?? 0,
        creditorName: name,
        creditorIban: iban,
        remittance: zweck,
      })
      .returning({ id: schema.sepaTransferItems.id });
    await tx.insert(schema.fintsTransferResults).values({ transferItemId: item!.id, status: "gesendet" });
    return { itemId: item!.id, name, iban, amount, remittance: zweck, endToEndId };
  });
}

/** Hängt an, was die Bank meldete oder die Person entschied */
export async function ergebnisAnhaengen(
  actor: string,
  itemId: string,
  status: FintsUeberweisungStatus,
  payeeCheck: Pruefung = null,
  message: string | null = null,
) {
  await withActor(actor, (tx) => tx.insert(schema.fintsTransferResults).values({ transferItemId: itemId, status, payeeCheck, message }));
}

/** Gibt den Beleg nach einer unklaren oder ausgeführten Überweisung für eine weitere frei; nur der Inhaber */
export async function fintsUeberweisungFreigeben(actor: string, rolle: string, documentId: string): Promise<void> {
  if (rolle !== "inhaber") throw new BankError("Nur der Inhaber kann überweisen.");
  const sperre = await fintsSperre(documentId);
  if (!sperre) throw new BankError("Für diesen Beleg ist keine Überweisung gesperrt.");
  await ergebnisAnhaengen(actor, sperre.itemId, "freigegeben");
}
