ALTER TABLE "invoice_lines" ADD COLUMN "confirmation_position" smallint;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "order_confirmation_id" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_order_confirmation_id_order_confirmations_id_fk" FOREIGN KEY ("order_confirmation_id") REFERENCES "public"."order_confirmations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoices_order_confirmation" ON "invoices" USING btree ("order_confirmation_id");