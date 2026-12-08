import type { Cents } from "@haben/core";
import { type BankAccount, type FinTSClient, SepaValidationError, type TransferResponse, type VopResult } from "lib-fints";
import { fintsBankMeldung, fintsChallengeText, fintsTanAnfrage, type FintsTanAnfrage, type FintsWeiter } from "./sitzung.ts";
import { mitEingetippterTan } from "./tan-eintippen.ts";

/*
 * Einzelüberweisung über FinTS (HKCCS) mit Prüfung des Empfängers (Verification of Payee, HKVPP), Speicherstadt/haben#2722.
 * lib-fints entscheidet, wie die Überweisung ausging, und schickt den Auftrag nie zweimal (README, „SEPA credit transfers“);
 * diese Schicht übersetzt nur die Antworten. Bestätigt wird nie von selbst: Weicht der Name ab, entscheidet die Person.
 */

/** Ergebnis der Empfängerprüfung (DK-Spezifikation VoP 1.02): passt, passt fast, passt nicht, nicht möglich */
export type FintsEmpfaengerErgebnis = VopResult["result"];

export interface FintsEmpfaengerPruefung {
  /** Kennung der Überweisung in lib-fints, für Bestätigen und Abbrechen */
  ueberweisung: string;
  ergebnis: FintsEmpfaengerErgebnis;
  /** Bei „passt fast“ der Name, den die Bank des Empfängers führt */
  vorschlag: string | null;
  /** Hinweise der Bank, die vor der Entscheidung zu zeigen sind (DK-Spezifikation; README von lib-fints) */
  hinweise: string[];
}

export type FintsUeberweisungsAntwort =
  | { art: "tan"; ueberweisung: string; anfrage: FintsTanAnfrage }
  | { art: "empfaenger"; pruefung: FintsEmpfaengerPruefung }
  | { art: "ausgefuehrt" }
  /** Die Bank hat nicht ausgeführt; erneut senden ist keine zweite Zahlung */
  | { art: "abgelehnt"; meldung: string }
  /** Die Bank kann ausgeführt haben: erst im Konto nachsehen */
  | { art: "unklar"; meldung: string };

export interface FintsUeberweisungsAuftrag {
  name: string;
  iban: string;
  betrag: Cents;
  zweck: string;
  endToEndId: string;
}

function hinweise(vop: VopResult): string[] {
  // Die Zeilen des pain.002 beginnen mit dem Code, auf den sie sich beziehen („RVNM …“)
  const zeilen = (vop.paymentStatusReport?.groupReasons ?? []).map((z) => z.replace(/^[A-Z]{4} /, ""));
  return [...zeilen, ...(vop.notice ? [vop.noticeStructured ? fintsChallengeText(vop.notice) : vop.notice] : [])].filter((z) => z.trim() !== "");
}

/** Übersetzt eine Antwort von lib-fints; ein Ausfall vor dem Senden des Auftrags ist „abgelehnt“ (nicht ausgeführt) */
export function fintsUeberweisungsAntwort(client: FinTSClient, response: TransferResponse): FintsUeberweisungsAntwort {
  if (response.success) {
    if (response.requiresVopConfirmation && response.vop) {
      const vop = response.vop;
      return {
        art: "empfaenger",
        pruefung: { ueberweisung: response.transferId, ergebnis: vop.result, vorschlag: vop.suggestedName ?? null, hinweise: hinweise(vop) },
      };
    }
    if (response.requiresTan) return { art: "tan", ueberweisung: response.transferId, anfrage: fintsTanAnfrage(client, response) };
    return { art: "ausgefuehrt" };
  }
  // Ohne Antworten der Bank nicht deren Standardsatz „abgelehnt“: Bei „unklar“ stimmte er nicht
  const teile = [response.failureReason, response.error?.message, response.bankAnswers.length > 0 ? fintsBankMeldung(response.bankAnswers) : ""];
  const meldung = [...new Set(teile.filter(Boolean))].join(" ");
  if (response.outcomeUncertain) return { art: "unklar", meldung };
  // retrySafe, auch nach einem Netzfehler vor dem Auftrag: Die Bank hat nicht ausgeführt. Anders als beim Abruf wirft das
  // nicht; so bleibt für den Aufrufer jede Ausnahme ein Fall, in dem der Ausgang offen ist
  return { art: "abgelehnt", meldung };
}

/**
 * Bietet die Bank HKCCS für dieses Konto an, laut gespeicherten BPD und UPD? Dann gibt es den Knopf. Ob lib-fints schon
 * überweisen kann, sagt fintsKannUeberweisen: In BPD, die ein älteres lib-fints gespeichert hat, fehlen die Parameter der
 * Prüfung des Empfängers (HIVPPS), bis eine Synchronisierung sie holt (README von lib-fints, „Synchronize once“).
 */
export function fintsUeberweisungAngeboten(client: FinTSClient, konto: BankAccount): boolean {
  return client.config.isAccountTransactionSupported(konto, "HKCCS");
}

/** Kann lib-fints von diesem Konto überweisen (ohne Anfrage an die Bank)? */
export function fintsKannUeberweisen(client: FinTSClient, konto: BankAccount): boolean {
  return client.canTransfer(konto);
}

/**
 * Startet die Überweisung; der erste Aufruf kann schon endgültig sein. lib-fints nimmt Euro als Zahl: Ein ganzzahliger
 * Cent-Betrag geteilt durch 100 hat höchstens zwei Nachkommastellen, die lib-fints prüft.
 */
export async function fintsUeberweisen(client: FinTSClient, konto: BankAccount, auftrag: FintsUeberweisungsAuftrag): Promise<FintsUeberweisungsAntwort> {
  let response: TransferResponse;
  try {
    response = await client.transfer(konto, {
      name: auftrag.name,
      iban: auftrag.iban,
      amount: auftrag.betrag / 100,
      purpose: auftrag.zweck,
      endToEndId: auftrag.endToEndId,
    });
  } catch (error) {
    // lib-fints prüft vor dem Senden und nennt nur das Feld, nie den Wert: Nichts ging an die Bank
    if (error instanceof SepaValidationError) return { art: "abgelehnt", meldung: `Haben konnte die Überweisung nicht senden: ${error.message}` };
    throw error;
  }
  return fintsUeberweisungsAntwort(client, response);
}

/** Überweist trotz abweichendem Empfänger, nachdem die Person die Prüfung gesehen und zugestimmt hat */
export async function fintsUeberweisungBestaetigen(client: FinTSClient, ueberweisung: string): Promise<FintsUeberweisungsAntwort> {
  return fintsUeberweisungsAntwort(client, await client.confirmTransfer(ueberweisung));
}

/** TAN oder Freigabe in der App */
export async function fintsUeberweisungMitTan(client: FinTSClient, weiter: FintsWeiter): Promise<FintsUeberweisungsAntwort> {
  const response = await mitEingetippterTan(client, weiter.tan, () => client.transferWithTan(weiter.referenz, weiter.tan));
  return fintsUeberweisungsAntwort(client, response);
}

/** Bricht ab; undefined, wenn lib-fints die Überweisung nicht mehr kennt */
export async function fintsUeberweisungAbbrechen(client: FinTSClient, ueberweisung: string): Promise<FintsUeberweisungsAntwort | undefined> {
  const response = await client.cancelTransfer(ueberweisung);
  return response && fintsUeberweisungsAntwort(client, response);
}
