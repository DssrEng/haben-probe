ALTER TABLE "company" ADD COLUMN "beleg_adresszusatz" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "beleg_strasse" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "beleg_plz" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "beleg_ort" text DEFAULT '' NOT NULL;