import { describe, expect, it } from "vitest";
import { abrufen, beschreibe } from "./abruf.ts";
import { ausSpiegel } from "./spiegel.ts";

const HEUTE = new Date("2026-12-07T04:23:00Z");
const URL_13B = "https://www.gesetze-im-internet.de/ustg_1980/__13b.html";
const URL_SV = "https://www.gesetze-im-internet.de/svbezgrv_2027/";
const DATEI_13B = "www.gesetze-im-internet.de/ustg_1980/__13b.html";

const stand = (seiten: object, abgerufen = "2026-12-06T04:00:00Z") => JSON.stringify({ version: 1, abgerufen, seiten });
const BYTES = new Uint8Array([0x42, 0xfc, 0x72]); // "Bür" in ISO-8859-1

/** Spiegel aus einer Liste von Dateien; `netz` merkt sich, was am Spiegel vorbei abgerufen wurde */
function spiegel(dateien: Record<string, string | Uint8Array>) {
  const netz: string[] = [];
  const lesen = (pfad: string) => {
    const d = dateien[pfad];
    return d === undefined ? null : typeof d === "string" ? new TextEncoder().encode(d) : d;
  };
  const holen = ausSpiegel(lesen, HEUTE, async (url) => {
    netz.push(url);
    return new Response("aus dem Netz");
  });
  return { holen, netz };
}

const SEITEN = {
  [URL_13B]: { status: 200, content_type: "text/html", datei: DATEI_13B },
  [URL_SV]: { status: 404, content_type: "text/html; charset=iso-8859-1" },
};

describe("Spiegel von gesetze-im-internet.de", () => {
  it("liefert die Bytes, den Status und den Content-Type aus dem Spiegel, ohne das Netz", async () => {
    const { holen, netz } = spiegel({ "stand.json": stand(SEITEN), [DATEI_13B]: BYTES });
    const a = await abrufen(holen, URL_13B);
    expect(a).toMatchObject({ art: "antwort", status: 200, typ: "text/html", inhalt: BYTES });
    expect(await abrufen(holen, URL_SV)).toMatchObject({ art: "antwort", status: 404 });
    expect(netz).toEqual([]);
  });

  it("gibt eine Weiterleitung mit ihrem Ziel weiter", async () => {
    const { holen } = spiegel({ "stand.json": stand({ [URL_13B]: { status: 302, location: "https://www.gesetze-im-internet.de/fehler.html" } }) });
    expect(await abrufen(holen, URL_13B)).toMatchObject({ art: "antwort", status: 302, ort: "https://www.gesetze-im-internet.de/fehler.html" });
  });

  it("ruft andere Hosts weiter aus dem Netz ab", async () => {
    const { holen, netz } = spiegel({ "stand.json": stand(SEITEN) });
    const url = "https://download.elster.de/download/eric/";
    expect(await abrufen(holen, url)).toMatchObject({ art: "antwort", status: 200 });
    expect(netz).toEqual([url]);
  });

  // Jeder dieser Fälle muss als Netzwerkfehler ankommen: Dann zählt die Norm als unerreichbar (unerreichbar.ts)
  it.each([
    ["ohne stand.json", {}, URL_13B, "Spiegel ohne lesbares stand.json"],
    ["mit kaputtem stand.json", { "stand.json": "{" }, URL_13B, "Spiegel ohne lesbares stand.json"],
    [
      "mit fremder Version",
      { "stand.json": JSON.stringify({ version: 2, abgerufen: "2026-12-06T04:00:00Z", seiten: {} }) },
      URL_13B,
      "Spiegel ohne lesbares stand.json",
    ],
    [
      "älter als drei Tage",
      { "stand.json": stand(SEITEN, "2026-12-04T04:00:00Z"), [DATEI_13B]: BYTES },
      URL_13B,
      "Spiegel vom 2026-12-04 ist älter als drei Tage",
    ],
    ["ohne die URL", { "stand.json": stand({}) }, URL_13B, "nicht im Spiegel"],
    [
      "wenn die Seite beim Spiegeln nicht antwortete",
      { "stand.json": stand({ [URL_13B]: { fehler: "TimeoutError: timed out" } }) },
      URL_13B,
      "beim Spiegeln nicht erreichbar: TimeoutError: timed out",
    ],
    ["wenn die Datei fehlt", { "stand.json": stand(SEITEN) }, URL_13B, `${DATEI_13B} fehlt im Spiegel`],
    [
      "mit einem Pfad außerhalb des Spiegels",
      { "stand.json": stand({ [URL_13B]: { status: 200, datei: "www.gesetze-im-internet.de/../../etc/passwd" } }) },
      URL_13B,
      "Pfad außerhalb des Spiegels: www.gesetze-im-internet.de/../../etc/passwd",
    ],
    // Sonst würde etwa die README des Spiegels als Seite gelesen
    [
      "mit einem Pfad neben dem Host",
      { "stand.json": stand({ [URL_13B]: { status: 200, datei: "README.md" } }), "README.md": "# Spiegel" },
      URL_13B,
      "Pfad außerhalb des Spiegels: README.md",
    ],
    // Sonst würde daraus „200 mit leerem Körper“, also „keine Einzelnorm erkannt“ statt einer unerreichbaren Norm
    [
      "ohne Status",
      { "stand.json": stand({ [URL_13B]: { content_type: "text/html", datei: DATEI_13B } }), [DATEI_13B]: BYTES },
      URL_13B,
      "Spiegel ohne Status",
    ],
  ])("meldet einen Ausfall %s", async (_fall, dateien, url, meldung) => {
    const { holen, netz } = spiegel(dateien);
    const a = await abrufen(holen, url);
    expect(a.art).toBe("fehler");
    expect(beschreibe(a)).toBe(meldung);
    expect(netz).toEqual([]);
  });

  it("nimmt einen Stand von knapp drei Tagen noch an", async () => {
    const { holen } = spiegel({ "stand.json": stand(SEITEN, "2026-12-04T04:24:00Z"), [DATEI_13B]: BYTES });
    expect(await abrufen(holen, URL_13B)).toMatchObject({ art: "antwort", status: 200 });
  });
});
