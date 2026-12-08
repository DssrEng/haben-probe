import type { FinTSClient, TransferResponse } from "lib-fints";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fintsClient, fintsKonten, fintsSynchronisieren, type FintsZugang } from "./sitzung.ts";
import { type FintsTestbank, startFintsTestbank } from "./testbank.ts";
import {
  fintsKannUeberweisen,
  fintsUeberweisen,
  fintsUeberweisungAngeboten,
  fintsUeberweisungAbbrechen,
  fintsUeberweisungMitTan,
  fintsUeberweisungsAntwort,
  type FintsUeberweisungsAuftrag,
} from "./ueberweisung.ts";

const PRODUKT = { id: "TESTPRODUKT0123456789ABCD", version: "0.9" };
const IBAN = "DE02120300000000202051";
const auftrag: FintsUeberweisungsAuftrag = {
  name: "Muster GmbH",
  iban: "DE89370400440532013000",
  betrag: 4231,
  zweck: "RE-2026-0042",
  endToEndId: "HABEN-0123456789ABCDEF",
};

describe("Überweisung über FinTS gegen die nachgebaute Bank (#2722)", () => {
  let bank: FintsTestbank;
  let zugang: FintsZugang;

  beforeAll(async () => {
    bank = await startFintsTestbank({ produktId: PRODUKT.id, konten: [{ iban: IBAN, nummer: "0000202051", name: "Girokonto" }] });
    zugang = { url: bank.url, blz: "12030000", benutzer: "max", pin: "12345" };
  });

  afterAll(async () => {
    await bank.schliessen();
  });

  beforeEach(() => {
    Object.assign(bank.zustand, { freigegeben: false, ueberweisungAblehnen: false, ueberweisungOhneAntwort: false, ueberweisungen: [], anfragen: [] });
  });

  /** Verbunden mit gewähltem Verfahren: chipTAN (912) oder pushTAN (921) */
  async function verbunden(verfahren: number): Promise<FinTSClient> {
    const client = fintsClient(PRODUKT, zugang);
    expect((await fintsSynchronisieren(client)).art).toBe("ok");
    client.selectTanMethod(verfahren);
    expect((await fintsSynchronisieren(client)).art).toBe("ok");
    return client;
  }

  it("überweist nach der TAN genau einmal, mit Betrag, Zweck und EndToEndId", async () => {
    const client = await verbunden(912);
    const konto = fintsKonten(client).abrufbar[0]!;
    expect(fintsUeberweisungAngeboten(client, konto)).toBe(true);
    expect(fintsKannUeberweisen(client, konto)).toBe(true);

    const erste = await fintsUeberweisen(client, konto, auftrag);
    if (erste.art !== "tan") throw new Error(`TAN erwartet, nicht ${erste.art}`);
    expect(erste.anfrage).toMatchObject({ text: "Bitte geben Sie die TAN ein.", entkoppelt: false });
    expect(bank.zustand.ueberweisungen).toEqual([]);

    const fertig = await fintsUeberweisungMitTan(client, { referenz: erste.anfrage.referenz, tan: "123456" });
    expect(fertig).toEqual({ art: "ausgefuehrt" });
    expect(bank.zustand.ueberweisungen).toEqual([
      { von: IBAN, name: "Muster GmbH", iban: "DE89370400440532013000", betrag: "42.31", zweck: "RE-2026-0042", endToEndId: "HABEN-0123456789ABCDEF" },
    ]);
  });

  it("wartet bei pushTAN auf die Freigabe in der App", async () => {
    const client = await verbunden(921);
    const konto = fintsKonten(client).abrufbar[0]!;
    const erste = await fintsUeberweisen(client, konto, auftrag);
    if (erste.art !== "tan") throw new Error("Freigabe erwartet");
    expect(erste.anfrage.entkoppelt).toBe(true);

    const noch = await fintsUeberweisungMitTan(client, { referenz: erste.anfrage.referenz });
    expect(noch.art).toBe("tan");
    expect(bank.zustand.ueberweisungen).toEqual([]);

    bank.zustand.freigegeben = true;
    expect(await fintsUeberweisungMitTan(client, { referenz: erste.anfrage.referenz })).toEqual({ art: "ausgefuehrt" });
    expect(bank.zustand.ueberweisungen).toHaveLength(1);
  });

  it("meldet eine Ablehnung der Bank als abgelehnt, mit ihrem Text", async () => {
    const client = await verbunden(912);
    bank.zustand.ueberweisungAblehnen = true;
    const antwort = await fintsUeberweisen(client, fintsKonten(client).abrufbar[0]!, auftrag);
    expect(antwort.art).toBe("abgelehnt");
    if (antwort.art === "abgelehnt") expect(antwort.meldung).toContain("Auftrag abgelehnt - Konto gesperrt. (9340)");
    expect(bank.zustand.ueberweisungen).toEqual([]);
  });

  it("meldet „unklar“, wenn die Antwort auf die TAN verloren geht, obwohl die Bank ausgeführt hat", async () => {
    const client = await verbunden(912);
    bank.zustand.ueberweisungOhneAntwort = true;
    const erste = await fintsUeberweisen(client, fintsKonten(client).abrufbar[0]!, auftrag);
    if (erste.art !== "tan") throw new Error("TAN erwartet");
    const antwort = await fintsUeberweisungMitTan(client, { referenz: erste.anfrage.referenz, tan: "123456" });
    expect(antwort.art).toBe("unklar");
    expect(bank.zustand.ueberweisungen).toHaveLength(1);
  });

  it("sendet nichts, wenn lib-fints die Angaben schon vorher ablehnt, und meldet das als abgelehnt", async () => {
    const client = await verbunden(912);
    const antwort = await fintsUeberweisen(client, fintsKonten(client).abrufbar[0]!, { ...auftrag, iban: "DE00000000000000000000" });
    expect(antwort.art).toBe("abgelehnt");
    expect(bank.zustand.anfragen.some((a) => a.segmente.includes("HKCCS"))).toBe(false);
  });

  it("bricht bei der TAN ab, ohne zu überweisen", async () => {
    const client = await verbunden(912);
    const erste = await fintsUeberweisen(client, fintsKonten(client).abrufbar[0]!, auftrag);
    if (erste.art !== "tan") throw new Error("TAN erwartet");
    const abbruch = await fintsUeberweisungAbbrechen(client, erste.ueberweisung);
    expect(abbruch?.art === "abgelehnt" || abbruch?.art === "unklar").toBe(true);
    expect(bank.zustand.ueberweisungen).toEqual([]);
  });
});

describe("Antworten von lib-fints zur Überweisung", () => {
  const client = { config: { selectedTanMethod: { isDecoupled: false } } } as unknown as FinTSClient;
  const basis = { dialogId: "D1", bankingInformationUpdated: false, bankAnswers: [], requiresTan: false, transferId: "T1", endToEndId: "E1" };

  it("zeigt bei abweichendem Namen das Ergebnis, den Vorschlag und die Hinweise der Bank, statt zu bestätigen", () => {
    const response = {
      ...basis,
      success: true,
      outcomeUncertain: false,
      retrySafe: false,
      requiresVopConfirmation: true,
      vop: {
        result: "closeMatch",
        suggestedName: "Muster GmbH & Co. KG",
        notice: "Wenn Sie den Auftrag trotzdem freigeben, haftet Ihre Bank nicht.",
        noticeStructured: false,
        reasons: [],
        paymentStatusReport: { groupReasons: ["RVMC Name weicht leicht ab."] },
      },
    } as unknown as TransferResponse;
    expect(fintsUeberweisungsAntwort(client, response)).toEqual({
      art: "empfaenger",
      pruefung: {
        ueberweisung: "T1",
        ergebnis: "closeMatch",
        vorschlag: "Muster GmbH & Co. KG",
        hinweise: ["Name weicht leicht ab.", "Wenn Sie den Auftrag trotzdem freigeben, haftet Ihre Bank nicht."],
      },
    });
  });

  it("unterscheidet „unklar“ von „abgelehnt“; ein Netzfehler vor dem Auftrag ist „abgelehnt“ mit seinem Text", () => {
    const unklar = { ...basis, success: false, outcomeUncertain: true, retrySafe: false, requiresVopConfirmation: false, failureReason: "Antwort verloren." };
    expect(fintsUeberweisungsAntwort(client, unklar as unknown as TransferResponse)).toEqual({ art: "unklar", meldung: "Antwort verloren." });
    const netz = { ...unklar, outcomeUncertain: false, retrySafe: true, error: { message: "fetch failed" } };
    expect(fintsUeberweisungsAntwort(client, netz as unknown as TransferResponse)).toEqual({ art: "abgelehnt", meldung: "Antwort verloren. fetch failed" });
  });
});
