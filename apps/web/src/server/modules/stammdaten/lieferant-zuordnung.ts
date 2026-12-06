import { ustIdVergleichbar } from "@haben/core";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { withActor } from "../../db/actor.ts";
import { UserError } from "../../errors.ts";

export interface SupplierAssignmentSuggestion {
  id: string;
  number: string | null;
  supplierName: string;
  date: string | null;
  gross: number;
}

/** Gebuchte, noch nicht zugeordnete Belege mit gleicher USt-ID oder gleichem Namen vorschlagen. */
export async function supplierAssignmentSuggestions(contactId: string): Promise<SupplierAssignmentSuggestion[]> {
  const [contact] = await db
    .select({ name: schema.contacts.name, ustId: schema.contacts.ustId, isSupplier: schema.contacts.isSupplier })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, contactId));
  if (!contact?.isSupplier) return [];
  const nameMatch = sql`lower(btrim(${schema.documents.supplierName})) = lower(btrim(${contact.name}))`;
  const vat = ustIdVergleichbar(contact.ustId);
  const vatMatch = vat ? eq(schema.documents.supplierUstId, vat) : sql`false`;
  return db
    .select({
      id: schema.documents.id,
      number: schema.documents.invoiceNumber,
      supplierName: schema.documents.supplierName,
      date: schema.documents.documentDate,
      gross: schema.documents.gross,
    })
    .from(schema.documents)
    .where(
      and(
        eq(schema.documents.status, "gebucht"),
        sql`${schema.documents.lockedAt} is not null`,
        isNull(schema.documents.supplierContactId),
        or(nameMatch, vatMatch),
        sql`not exists (select 1 from document_supplier_assignments a where a.document_id = ${schema.documents.id})`,
      ),
    )
    .orderBy(schema.documents.documentDate, schema.documents.invoiceNumber);
}

/** Zuordnung an gebuchte Belege ausschliesslich als neue Audit-Ereignisse anhaengen. */
export async function appendSupplierAssignments(actor: string, contactId: string, documentIds: string[]): Promise<number> {
  const uniqueIds = [...new Set(documentIds)];
  if (uniqueIds.length === 0) return 0;
  return withActor(actor, async (tx) => {
    const [contact] = await tx.select({ isSupplier: schema.contacts.isSupplier }).from(schema.contacts).where(eq(schema.contacts.id, contactId));
    if (!contact?.isSupplier) throw new UserError("Der Kontakt ist kein Lieferant.");
    let added = 0;
    for (const documentId of uniqueIds) {
      const [document] = await tx
        .select({ id: schema.documents.id })
        .from(schema.documents)
        .where(
          and(
            eq(schema.documents.id, documentId),
            eq(schema.documents.status, "gebucht"),
            sql`${schema.documents.lockedAt} is not null`,
            isNull(schema.documents.supplierContactId),
            sql`not exists (select 1 from document_supplier_assignments a where a.document_id = ${schema.documents.id})`,
          ),
        );
      if (!document) continue;
      await tx.insert(schema.documentSupplierAssignments).values({ documentId, supplierContactId: contactId, createdBy: actor });
      added++;
    }
    return added;
  });
}
