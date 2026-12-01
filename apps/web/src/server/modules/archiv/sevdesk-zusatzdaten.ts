import {
  mapSevFeed,
  SEV_FEED_NOTE,
  sevContactFieldValues,
  SevdeskApiError,
  sevTagNamesByObject,
  type SevContactCustomField,
  type SevContactCustomFieldSetting,
  type SevContactFieldValue,
  type SevdeskClient,
  type SevTag,
  type SevTagRelation,
} from "@haben/import";
import { and, desc, eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { LexofficeImportProgress, SevdeskListEndpoint } from "../../db/schema.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

/*
 * Tags, eigene Kontaktfelder und Verlauf aus sevDesk ins Archiv (#2377, #2378). Haben hat dafür noch keine eigene Funktion;
 * die Antworten bleiben unverändert, damit ein späteres Feature sie über die Kennung in sevDesk nachziehen kann. Ohne
 * Buchungs- oder Steuerwirkung. Jeder Teil scheitert für sich: Ein Fehler steht im Fortschritt, der Umzug läuft weiter;
 * kennt sevDesk einen Endpunkt nicht (404), fehlt der Teil still wie bei den Bankumsätzen.
 */

/** Je Einfügen höchstens so viele Zeilen; Postgres erlaubt 65535 Parameter je Anweisung */
const BATCH = 500;

const LABELS: Record<SevdeskListEndpoint | "Feed", string> = {
  Tag: "Tags",
  TagRelation: "Zuordnungen der Tags",
  ContactCustomField: "Eigene Kontaktfelder",
  ContactCustomFieldSetting: "Namen der eigenen Kontaktfelder",
  Feed: "Verlauf",
};

function isFatal(error: unknown, signal: AbortSignal): boolean {
  if (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403)) return true;
  return signal.aborted || (error instanceof Error && error.name === "AbortError");
}

/** Liest einen Endpunkt ganz; null, wenn er fehlt (404) oder scheitert, dann mit Eintrag im Fortschritt */
async function fetchAll<T>(
  endpoint: SevdeskListEndpoint | "Feed",
  items: () => AsyncGenerator<T>,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<T[] | null> {
  try {
    const out: T[] = [];
    for await (const item of items()) out.push(item);
    return out;
  } catch (error) {
    if (isFatal(error, signal)) throw error;
    if (error instanceof SevdeskApiError && error.status === 404) return null;
    progress.failed.push({
      lexofficeId: endpoint.toLowerCase(),
      number: LABELS[endpoint],
      message: `${LABELS[endpoint]} nicht abgerufen: ${progressMessage(error)}`,
    });
    return null;
  }
}

export async function importSevdeskExtras(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  const lists: [SevdeskListEndpoint, () => AsyncGenerator<object>][] = [
    ["Tag", () => client.tags()],
    ["TagRelation", () => client.tagRelations()],
    ["ContactCustomField", () => client.contactCustomFields()],
    ["ContactCustomFieldSetting", () => client.contactCustomFieldSettings()],
  ];
  for (const [endpoint, items] of lists) {
    const raw = await fetchAll(endpoint, items, progress, signal);
    if (!raw) continue;
    await withActor(actor, (tx) =>
      tx
        .insert(schema.sevdeskListSnapshots)
        .values({ importId, endpoint, raw: raw as Record<string, unknown>[] })
        .onConflictDoNothing({ target: [schema.sevdeskListSnapshots.importId, schema.sevdeskListSnapshots.endpoint] }),
    );
    progress.sevdeskLists = { ...progress.sevdeskLists, [endpoint]: raw.length };
  }
  await importFeed(actor, importId, client, progress, signal);
}

/** Verlauf aller Objekte; je Eintrag und Stand eine Zeile, ein weiterer Abruf ergänzt nur neue Fassungen */
async function importFeed(actor: string, importId: string, client: SevdeskClient, progress: LexofficeImportProgress, signal: AbortSignal) {
  const raw = await fetchAll("Feed", () => client.feed(), progress, signal);
  if (!raw) return;
  const rows = raw.flatMap((entry) => {
    const mapped = mapSevFeed(entry);
    return mapped
      ? [
          {
            importId,
            source: "sevdesk" as const,
            externalId: mapped.externalId,
            sourceUpdated: mapped.sourceUpdated,
            objectName: mapped.objectName,
            objectId: mapped.objectId,
            typeId: mapped.typeId,
            date: mapped.date,
            text: mapped.text,
            raw: entry as Record<string, unknown>,
          },
        ]
      : [];
  });
  let imported = 0;
  await withActor(actor, async (tx) => {
    for (let i = 0; i < rows.length; i += BATCH) {
      const inserted = await tx
        .insert(schema.legacyFeedEntries)
        .values(rows.slice(i, i + BATCH))
        .onConflictDoNothing({ target: [schema.legacyFeedEntries.source, schema.legacyFeedEntries.externalId, schema.legacyFeedEntries.sourceUpdated] })
        .returning({ id: schema.legacyFeedEntries.id });
      imported += inserted.length;
    }
  });
  progress.sevdeskFeed = { imported, known: rows.length - imported, notes: rows.filter((r) => r.typeId === SEV_FEED_NOTE).length };
}

/** Antwort einer Liste aus dem jüngsten Abruf, der sie hat; leer, wenn nie abgerufen */
async function latestList<T>(endpoint: SevdeskListEndpoint, importId?: string): Promise<{ importId: string | null; raw: T[] }> {
  const [row] = await db
    .select({ importId: schema.sevdeskListSnapshots.importId, raw: schema.sevdeskListSnapshots.raw })
    .from(schema.sevdeskListSnapshots)
    .where(
      importId
        ? and(eq(schema.sevdeskListSnapshots.endpoint, endpoint), eq(schema.sevdeskListSnapshots.importId, importId))
        : eq(schema.sevdeskListSnapshots.endpoint, endpoint),
    )
    .orderBy(desc(schema.sevdeskListSnapshots.createdAt), desc(schema.sevdeskListSnapshots.id))
    .limit(1);
  return { importId: row?.importId ?? null, raw: (row?.raw ?? []) as T[] };
}

/** Tag-Namen je Objekt in sevDesk („Voucher/123“) aus dem jüngsten Abruf der Zuordnungen und den Tags desselben Abrufs */
export async function legacyTagsByObject(): Promise<Map<string, string[]>> {
  const relations = await latestList<SevTagRelation>("TagRelation");
  if (!relations.importId || relations.raw.length === 0) return new Map();
  const tags = await latestList<SevTag>("Tag", relations.importId);
  return sevTagNamesByObject(tags.raw, relations.raw);
}

/** Werte der eigenen Kontaktfelder aus dem jüngsten Abruf, mit dem Feldnamen desselben Abrufs */
export async function legacyContactFields(): Promise<SevContactFieldValue[]> {
  const fields = await latestList<SevContactCustomField>("ContactCustomField");
  if (!fields.importId || fields.raw.length === 0) return [];
  const settings = await latestList<SevContactCustomFieldSetting>("ContactCustomFieldSetting", fields.importId);
  return sevContactFieldValues(fields.raw, settings.raw);
}
