import { describe, expect, it } from "vitest";
import { SevdeskApiError, SevdeskClient } from "./client.ts";

/*
 * Blättern bei gleichem Sortierwert: sevDesk sortiert Listen wie GET /Voucher nach Datum und reicht bei gleichem Datum
 * an der Seitengrenze je Abfrage eine andere Reihenfolge aus. Ein Eintrag kommt dann auf zwei Seiten, ein anderer auf
 * keiner (Buchhaltungsversion 1.0 belegt: 939 Belege laut `total`, 937 über Seiten zu 100). Erfundene Einträge.
 */

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** 150 Belege; über Seiten zu 100 fehlt Nr. 100, Nr. 101 steht doppelt. Eine Seite über alles ist vollständig. */
function wackelndeListe(options: { total?: boolean; ganzeListe?: number } = {}) {
  const alle = Array.from({ length: 150 }, (_, i) => ({ id: String(i + 1), voucherDate: "2026-05-12" }));
  const calls: URL[] = [];
  const fetchFn = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit"));
    const total = url.searchParams.get("countAll") === "true" && options.total !== false ? { total: alle.length } : {};
    if (limit >= alle.length) return json({ objects: alle.slice(0, options.ganzeListe ?? alle.length), ...total });
    const seite = alle.slice(offset, offset + limit);
    if (offset === 0) seite[99] = alle[100]!;
    return json({ objects: seite, ...total });
  }) as typeof fetch;
  const client = new SevdeskClient({ apiKey: "token", fetch: fetchFn, minIntervalMs: 0, sleep: async () => {} });
  return { client, calls };
}

async function ids(gen: AsyncGenerator<{ id: string | number }>): Promise<string[]> {
  const out: string[] = [];
  for await (const v of gen) out.push(String(v.id));
  return out;
}

describe("SevdeskClient: Seiten bei gleichem Sortierwert", () => {
  it("holt fehlende Einträge mit einer Abfrage über die ganze Liste nach", async () => {
    const { client, calls } = wackelndeListe();
    const gefunden = await ids(client.vouchers());
    expect(gefunden).toHaveLength(150);
    expect(new Set(gefunden).size).toBe(150);
    expect(gefunden).toContain("100");
    expect(calls[0]!.searchParams.get("countAll")).toBe("true");
    expect(calls.at(-1)!.searchParams.get("limit")).toBe("150");
  });

  it("fragt nicht nach, wenn die Seiten alles enthalten", async () => {
    const alle = Array.from({ length: 120 }, (_, i) => ({ id: String(i + 1) }));
    const calls: URL[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      calls.push(url);
      const offset = Number(url.searchParams.get("offset"));
      return json({ objects: alle.slice(offset, offset + Number(url.searchParams.get("limit"))), total: alle.length });
    }) as typeof fetch;
    const client = new SevdeskClient({ apiKey: "token", fetch: fetchFn, minIntervalMs: 0, sleep: async () => {} });
    expect(await ids(client.vouchers())).toHaveLength(120);
    expect(calls).toHaveLength(2);
  });

  it("ohne total wie bisher: keine Nachfrage", async () => {
    const { client, calls } = wackelndeListe({ total: false });
    expect(await ids(client.vouchers())).toHaveLength(149);
    expect(calls).toHaveLength(2);
  });

  it("bricht ab, statt still Einträge zu verlieren, wenn auch die ganze Liste nicht vollständig kommt", async () => {
    const { client } = wackelndeListe({ ganzeListe: 120 });
    await expect(ids(client.vouchers())).rejects.toThrow(SevdeskApiError);
    await expect(ids(wackelndeListe({ ganzeListe: 120 }).client.vouchers())).rejects.toThrow(/120 von 150/);
  });
});
