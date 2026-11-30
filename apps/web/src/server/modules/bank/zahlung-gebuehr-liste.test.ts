import { gruppiereGebuehren } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Zähler „Offen“ bei Zahlung und Gebühr eines Zahlungsdienstleisters (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
  });

  /** `anzahl` Umsätze ohne Referenz neben der Auszahlung, wie viele Umsätze eines Monats */
  const masse = (betrag: number, anzahl: number, kennung = "masse") =>
    sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, dedup_hash)
      select bank_account_id, import_id, booking_date, 100, 'Masse', 'Verkauf', ${kennung} || '-' || g
      from bank_transactions, generate_series(1, ${anzahl}::int) g where amount = ${betrag}`;
  const sortierung = { feld: "datum", richtung: "ab" } as const;

  it("zählt Zahlung und Gebühr einer Bewegung einmal, wie die Liste sie in einer Zeile zeigt", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_1,2026-10-01 10:00:00,2026-10-08 00:00:00,eur,59.50,1.50,58.00,charge,Rechnung",
      "txn_2,2026-10-02 10:00:00,2026-10-09 00:00:00,eur,10.00,0.50,9.50,charge,Spende",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-67.50,0.00,-67.50,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    const zaehler = async () => (await bank.listAccounts()).find((a) => a.id === stripe.id)?.openCount;

    // Fünf Umsätze, drei Zeilen: zwei Zahlungen mit ihrer Gebühr und die Auszahlung
    expect(await zaehler()).toBe(3);
    // Der Zähler der Filterleiste zählt alle Zeilen der Liste ebenso
    expect((await bank.listAccounts()).find((a) => a.id === stripe.id)).toMatchObject({ transactionCount: 3, hasTransactions: true });
  }, 30_000);

  it("zählt die Treffer jenseits der Grenze der Liste nur, wenn die Liste voll ist, und nicht beim Filter „Vorschlag“", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_1,2026-10-01 10:00:00,2026-10-08 00:00:00,eur,59.50,1.50,58.00,charge,Rechnung",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-58.00,0.00,-58.00,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    const voll = bank.UMSATZ_LISTENLIMIT;

    expect(await bank.listenGrenze([stripe.id], "alle", "", 3)).toBeNull();
    // Erst mit mehr Treffern als die Liste fasst: 504 Umsätze, Zahlung und Gebühr in einer Zeile
    await masse(-5800, 501);
    expect(await bank.listenGrenze([stripe.id], "alle", "", voll)).toEqual({ treffer: 503 });
    expect(await bank.listenGrenze([stripe.id], "offen", "Masse", voll)).toEqual({ treffer: 501 });
    expect(await bank.listenGrenze([stripe.id], "zugeordnet", "", voll)).toBeNull();
    expect(await bank.listenGrenze([stripe.id], "vorschlag", "", voll)).toEqual({ treffer: null });
  }, 30_000);

  it("zählt an der Grenze Zahlung und Gebühr einer Bewegung einmal, wie der Zähler der Filterleiste alle Umsätze (#1974)", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_1,2026-10-01 10:00:00,2026-10-08 00:00:00,eur,59.50,1.50,58.00,charge,Rechnung",
      "txn_2,2026-10-02 10:00:00,2026-10-09 00:00:00,eur,10.00,0.50,9.50,charge,Spende",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-67.50,0.00,-67.50,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    // 503 Umsätze in 501 Zeilen: zwei Zahlungen mit ihrer Gebühr, die Auszahlung und 498 weitere
    await masse(-6750, 498);
    const liste = await bank.umsatzauswahl([{ id: stripe.id, purpose: "zahlungsdienstleister" }], "alle", "", sortierung);
    // Fällt die Grenze zwischen Zahlung und Gebühr, lässt die Liste die geladene Hälfte weg
    expect(liste.length).toBeGreaterThanOrEqual(bank.UMSATZ_LISTENLIMIT - 1);
    const gesamt = (await bank.listAccounts()).find((a) => a.id === stripe.id)?.transactionCount;
    expect(gesamt).toBe(501);

    expect(await bank.listenGrenze([stripe.id], "alle", "", liste.length)).toEqual({ treffer: gesamt });
  }, 30_000);

  it("nennt bei genau 500 Treffern keine Grenze, ab 501 alle Treffer (#1974)", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-67.50,0.00,-67.50,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    await masse(-6750, 499);
    const genau = await bank.umsatzauswahl(konto, "offen", "", sortierung);
    expect(genau).toHaveLength(500);
    expect(await bank.listenGrenze([stripe.id], "offen", "", genau.length)).toBeNull();

    await masse(-6750, 1, "noch-einer");
    const mehr = await bank.umsatzauswahl(konto, "offen", "", sortierung);
    expect(mehr).toHaveLength(500);
    expect(await bank.listenGrenze([stripe.id], "offen", "", mehr.length)).toEqual({ treffer: 501 });
  }, 30_000);

  it("fasst an der Grenze auf einem Bankkonto nichts zusammen, auch wenn eine Referenz wie die einer Gebühr endet (#1974)", async () => {
    const konto = await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE02120300000000202051" });
    const [einfuhr] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto.id}, 'konto.csv', 'konto', 'csv', 502, 0) returning id`;
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, bank_reference, dedup_hash)
      values (${konto.id}, ${einfuhr!.id}, '2026-10-01', 5950, 'Kunde', 'Rechnung', 'r-1', 'r-1'),
             (${konto.id}, ${einfuhr!.id}, '2026-10-01', -150, 'Bank', 'Entgelt', 'r-1-gebuehr', 'r-1-gebuehr')`;
    await masse(5950, 500);

    // Wie die Liste (gruppiereGebuehren nur für Zahlungsdienstleister) bleiben beide eigene Zeilen
    expect(await bank.listenGrenze([konto.id], "alle", "", bank.UMSATZ_LISTENLIMIT)).toEqual({ treffer: 502 });
    // Auf einem Bankkonto lässt die Liste an der Grenze nichts weg, auch nach Betrag
    for (const feld of ["datum", "betrag"] as const) {
      expect(await bank.umsatzauswahl([{ id: konto.id, purpose: "geschaeft" }], "alle", "", { feld, richtung: "auf" })).toHaveLength(bank.UMSATZ_LISTENLIMIT);
    }
  }, 30_000);

  /** Stripe-Konto mit 260 Zahlungen samt Gebühr, je an einem eigenen Tag, und einer Auszahlung: 521 Umsätze in 261 Zeilen */
  const stripeMitPaaren = async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const tag = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    const zahlungen = Array.from(
      { length: 260 },
      (_, i) => `txn_${i},${tag(i)} 10:00:00,${tag(i)} 12:00:00,eur,${100 + i}.00,1.50,${98 + i}.50,charge,Rechnung ${i}`,
    );
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      ...zahlungen,
      "payout_1,2025-12-30 06:00:00,2025-12-30 08:00:00,eur,-9999.00,0.00,-9999.00,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    return stripe;
  };

  /** Zeilen der Liste wie auf der Bankseite: keine Gebühr und keine Zahlung ohne ihren Partner, weniger Zeilen als Treffer */
  const pruefeGrenze = async (stripe: { id: string }, sortierung: Parameters<typeof bank.umsatzauswahl>[3]) => {
    const liste = await bank.umsatzauswahl([{ id: stripe.id, purpose: "zahlungsdienstleister" }], "alle", "", sortierung);
    const zeilen = gruppiereGebuehren(liste, new Set([stripe.id]));
    const grenze = await bank.listenGrenze([stripe.id], "alle", "", liste.length);
    expect(
      zeilen.filter((z) => z.umsatz.amount === -150),
      `${sortierung.feld} ${sortierung.richtung}: Gebühr ohne Zahlung`,
    ).toHaveLength(0);
    expect(
      zeilen.filter((z) => z.umsatz.amount > 0 && !z.gebuehr),
      `${sortierung.feld} ${sortierung.richtung}: Zahlung ohne Gebühr`,
    ).toHaveLength(0);
    expect(grenze?.treffer).toBe(261);
    expect(zeilen.length).toBeLessThan(261);
    return zeilen.length;
  };

  it("lässt an der Grenze Zahlung oder Gebühr weg, deren Partner dahinter liegt, nach Betrag und Gegenpartei (#1974)", async () => {
    const stripe = await stripeMitPaaren();
    for (const sortierung of [
      { feld: "betrag", richtung: "auf" },
      { feld: "betrag", richtung: "ab" },
      { feld: "gegenpartei", richtung: "auf" },
      { feld: "gegenpartei", richtung: "ab" },
    ] as const)
      await pruefeGrenze(stripe, sortierung);
  }, 120_000);

  it("verliert nach Datum, wo Zahlung und Gebühr nebeneinander stehen, an der Grenze höchstens ein halbes Paar (#1974)", async () => {
    const stripe = await stripeMitPaaren();
    // 500 Umsätze: die Auszahlung und 249 Paare, ein halbes Paar an der Grenze fällt weg
    expect(await pruefeGrenze(stripe, { feld: "datum", richtung: "ab" })).toBe(250);
    expect(await pruefeGrenze(stripe, { feld: "datum", richtung: "auf" })).toBe(250);
  }, 120_000);
});
