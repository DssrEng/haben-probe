/*
 * Liest aus einer OTF- oder TTF-Datei, was Haben beim Hochladen eigener Schriften (#1376) braucht: Familie und Schnitt
 * aus der Tabelle „name“ und das Einbettungsrecht aus „OS/2“ (fsType). Aufbau nach OpenType 1.9.1, Kapitel „Font file“,
 * „name“ und „OS/2“ (https://learn.microsoft.com/typography/opentype/spec/).
 */

export interface SchriftInfo {
  /** Familie, unter der eine Vorlage die Schrift nennt, etwa „Hausschrift Pro“ */
  family: string;
  /** Schnitt, etwa „Bold Italic“ */
  style: string;
  /** fsType „Restricted License embedding“: Der Hersteller verbietet das Einbetten in Dokumente */
  embeddingRestricted: boolean;
}

export class SchriftFehler extends Error {}

const SFNT = new Set([0x00010000, 0x74727565 /* true */, 0x4f54544f /* OTTO */]);
const WOFF = new Set([0x774f4646 /* wOFF */, 0x774f4632 /* wOF2 */]);
const TTC = 0x74746366; /* ttcf */

/** Familie und Schnitt: die typografischen Namen (16, 17), wenn die Datei sie hat, sonst die alten (1, 2) */
const NAME_IDS = { family: [16, 1], style: [17, 2] } as const;
/** Restricted License embedding (fsType Bits 0 bis 3 = 2) */
const RESTRICTED = 0x0002;

export function schriftInfo(bytes: Uint8Array): SchriftInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 12) throw new SchriftFehler("Die Datei ist keine Schrift.");
  const magic = view.getUint32(0);
  if (WOFF.has(magic)) throw new SchriftFehler("WOFF ist ein Format für Webseiten. Lade die Schrift als OTF oder TTF hoch.");
  if (magic === TTC) throw new SchriftFehler("Schriftsammlungen (.ttc) gehen nicht. Lade jeden Schnitt als eigene OTF- oder TTF-Datei hoch.");
  if (!SFNT.has(magic)) throw new SchriftFehler("Die Datei ist keine OTF- oder TTF-Schrift.");
  const tables = tabellen(view);
  const name = tables.get("name");
  if (!name) throw new SchriftFehler("Die Schrift hat keine Namen (Tabelle „name“ fehlt).");
  const names = namen(view, name);
  const pick = (ids: readonly number[]) =>
    ids
      .map((id) => names.get(id))
      .find((text) => text?.trim())
      ?.trim();
  const family = pick(NAME_IDS.family);
  if (!family) throw new SchriftFehler("Die Schrift nennt keinen Familiennamen.");
  const os2 = tables.get("OS/2");
  const fsType = os2 && os2.length >= 10 ? view.getUint16(os2.offset + 8) : 0;
  return { family, style: pick(NAME_IDS.style) ?? "Regular", embeddingRestricted: (fsType & 0x000f) === RESTRICTED };
}

/** Tabellenverzeichnis: Tag, Beginn und Länge je Tabelle; was über das Dateiende reicht, fehlt */
function tabellen(view: DataView): Map<string, { offset: number; length: number }> {
  const count = view.getUint16(4);
  const result = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < count; i++) {
    const record = 12 + i * 16;
    if (record + 16 > view.byteLength) break;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((k) => view.getUint8(record + k)));
    const offset = view.getUint32(record + 8);
    const length = view.getUint32(record + 12);
    if (offset + length <= view.byteLength) result.set(tag, { offset, length });
  }
  return result;
}

/**
 * Namen nach ID: zuerst Windows Unicode (Plattform 3, Kodierung 1 oder 10) in US-Englisch, dann in jeder Sprache, zuletzt
 * Macintosh Roman (Plattform 1, Kodierung 0), das für ASCII-Namen wie Latin-1 lesbar ist
 */
function namen(view: DataView, table: { offset: number; length: number }): Map<number, string> {
  const count = view.getUint16(table.offset + 2);
  const strings = table.offset + view.getUint16(table.offset + 4);
  const found = new Map<number, { rank: number; text: string }>();
  for (let i = 0; i < count; i++) {
    const record = table.offset + 6 + i * 12;
    if (record + 12 > table.offset + table.length) break;
    const [platform, encoding, language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((k) => view.getUint16(record + k)) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const start = strings + offset;
    if (start + length > view.byteLength) continue;
    const raw = new Uint8Array(view.buffer, view.byteOffset + start, length);
    const windows = platform === 3 && (encoding === 1 || encoding === 10);
    const rank = windows ? (language === 0x0409 ? 0 : 1) : platform === 1 && encoding === 0 ? 2 : -1;
    if (rank < 0 || (found.get(id)?.rank ?? 3) <= rank) continue;
    found.set(id, { rank, text: windows ? new TextDecoder("utf-16be").decode(raw) : new TextDecoder("latin1").decode(raw) });
  }
  return new Map([...found].map(([id, { text }]) => [id, text]));
}
