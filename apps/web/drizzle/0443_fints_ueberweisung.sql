CREATE TABLE "fints_transfer_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transfer_item_id" uuid NOT NULL,
	"status" text NOT NULL,
	"payee_check" text,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fints_transfer_results_status" CHECK ("fints_transfer_results"."status" in ('gesendet', 'bestaetigt', 'ausgefuehrt', 'abgelehnt', 'unklar', 'freigegeben')),
	CONSTRAINT "fints_transfer_results_payee_check" CHECK ("fints_transfer_results"."payee_check" is null or "fints_transfer_results"."payee_check" in ('match', 'closeMatch', 'noMatch', 'notApplicable'))
);
--> statement-breakpoint
ALTER TABLE "fints_transfer_results" ADD CONSTRAINT "fints_transfer_results_transfer_item_id_sepa_transfer_items_id_fk" FOREIGN KEY ("transfer_item_id") REFERENCES "public"."sepa_transfer_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fints_transfer_results_item" ON "fints_transfer_results" USING btree ("transfer_item_id");