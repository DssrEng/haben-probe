import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, rechnung, umgebung, umsatz, type Umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";

/*
 * Gegenrechnung für #1853 je Kontenrahmen und Versteuerung: Ein Bankkonto auf dem Bank-Sachkonto 1201 bzw. 1801 und PayPal
 * auf 1204 bzw. 1804 statt auf dem Verrechnungskonto buchen dieselben Sätze wie mit der Bank 1200 bzw. 1800, nur auf ihrem
 * Sachkonto. Konten nach den DATEV-Kontenrahmen SKR03/SKR04 (Erlöse 19 %, Umsatzsteuer 19 %, Forderungen, Nebenkosten des
 * Geldverkehrs), wie in ACCOUNTS (`packages/core/src/accounts.ts`).
 */

type Zeile = { source: string; account: string; debit: number; credit: number };

async function journal(u: Umgebung): Promise<Zeile[]> {
  return u.sql<Zeile[]>`
    select e.source_type as source, l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
     order by e.created_at, l.account, l.debit`;
}

async function umsatzAuf(u: Umgebung, kontoId: string, betrag: number, name: string): Promise<string> {
  u.zaehler += 1;
  const [imp] = await u.sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
    values (${kontoId}, ${`paypal${u.zaehler}.csv`}, ${String(u.zaehler).padStart(64, "p")}, 'paypal', 1, 0) returning id`;
  const [zeile] = await u.sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, dedup_hash)
    values (${kontoId}, ${imp!.id}, '2026-10-01', ${betrag}, ${name}, ${`p${u.zaehler}`}) returning id`;
  return zeile!.id as string;
}

// Erlöse 19 %, Umsatzsteuer nicht fällig und fällig 19 %, Forderungen, Nebenkosten des Geldverkehrs
const konten = {
  SKR03: { forderung: "1400", erloese: "8400", ustOffen: "1766", ust: "1776", gebuehr: "4970", bank: "1201", paypal: "1204" },
  SKR04: { forderung: "1200", erloese: "4400", ustOffen: "3816", ust: "3806", gebuehr: "6855", bank: "1801", paypal: "1804" },
} as const;

/** Rechnung über `netto` + 19 %, auf `geld` bezahlt, danach `gebuehr` vom selben Konto */
function erwartet(k: (typeof konten)[keyof typeof konten], geld: string, netto: number, gebuehr: number): Zeile[] {
  const steuer = (netto * 19) / 100;
  return [
    { source: "invoice", account: k.forderung, debit: netto + steuer, credit: 0 },
    { source: "invoice", account: k.erloese, debit: 0, credit: netto },
    { source: "invoice", account: k.ustOffen, debit: 0, credit: steuer },
    { source: "invoice", account: k.ustOffen, debit: steuer, credit: 0 },
    { source: "invoice", account: k.ust, debit: 0, credit: steuer },
    { source: "allocation", account: geld, debit: netto + steuer, credit: 0 },
    { source: "allocation", account: k.forderung, debit: 0, credit: netto + steuer },
    { source: "allocation", account: geld, debit: 0, credit: gebuehr },
    { source: "allocation", account: k.gebuehr, debit: gebuehr, credit: 0 },
  ];
}

const sortiert = (zeilen: Zeile[]) =>
  [...zeilen].sort((a, b) => `${a.source}${a.account}${a.debit}${a.credit}`.localeCompare(`${b.source}${b.account}${b.debit}${b.credit}`));

describe.skipIf(!testDatabaseUrl)("Gegenrechnung Bank-Sachkonto (Postgres, #1853)", () => {
  const u = umgebung();

  it.each([
    ["SKR03", "ist"],
    ["SKR03", "soll"],
    ["SKR04", "ist"],
    ["SKR04", "soll"],
  ] as const)("%s, %s: Zahlung und Gebühr auf dem Bankkonto 1201/1801 und auf PayPal 1204/1804", async (kontenrahmen, versteuerung) => {
    await firma(u, { kontenrahmen, versteuerung });
    await u.bank.updateAccount(actor, { id: u.kontoId, name: "Geschäftskonto", purpose: "geschaeft", bankLedgerIndex: 1 });
    const paypal = await u.bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal", bankLedgerIndex: 4 });

    const r1 = await rechnung(u, [{ netto: 100_000, satz: 1900 }]);
    await u.bank.allocate(actor, { kind: "invoice", transactionId: await umsatz(u, 119_000), invoiceId: r1.id, amount: 119_000 });
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatz(u, -500), amount: -500 });

    const r2 = await rechnung(u, [{ netto: 10_000, satz: 1900 }]);
    await u.bank.allocate(actor, { kind: "invoice", transactionId: await umsatzAuf(u, paypal.id, 11_900, "Kundin"), invoiceId: r2.id, amount: 11_900 });
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatzAuf(u, paypal.id, -350, "PayPal"), amount: -350 });

    const k = konten[kontenrahmen];
    const zeilen = await journal(u);
    expect(sortiert(zeilen)).toEqual(sortiert([...erwartet(k, k.bank, 100_000, 500), ...erwartet(k, k.paypal, 10_000, 350)]));
    // Bank und Verrechnungskonto bleiben leer: 1200/1361 bzw. 1800/1461
    const leer = kontenrahmen === "SKR03" ? ["1200", "1361"] : ["1800", "1461"];
    expect(zeilen.filter((z) => leer.includes(z.account))).toEqual([]);
    // Fällig wird die Umsatzsteuer bei Ist mit der Zahlung (§ 13 Abs. 1 Nr. 1 Buchst. b UStG), bei Soll mit der Rechnung (Buchst. a)
    const faellig = zeilen.findIndex((z) => z.account === k.ust);
    const bezahlt = zeilen.findIndex((z) => z.account === k.bank);
    expect(faellig > bezahlt).toBe(versteuerung === "ist");
    // Salden: 1.190,00 − 5,00 auf dem Bankkonto, 119,00 − 3,50 bei PayPal
    const saldo = (konto: string) => zeilen.filter((z) => z.account === konto).reduce((s, z) => s + z.debit - z.credit, 0);
    expect([saldo(k.bank), saldo(k.paypal)]).toEqual([118_500, 11_550]);
  });
});
