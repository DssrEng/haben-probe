ALTER TABLE "company" ADD COLUMN "beleg_adresszusatz" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "beleg_strasse" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "beleg_plz" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "beleg_ort" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD CONSTRAINT "company_beleg_anschrift_ganz" CHECK (("company"."beleg_strasse" = '') = ("company"."beleg_plz" = '') and ("company"."beleg_plz" = '') = ("company"."beleg_ort" = ''));