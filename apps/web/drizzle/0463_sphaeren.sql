ALTER TABLE "company" ADD COLUMN "sphaeren" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cost_centers" ADD COLUMN "sphaere" text;--> statement-breakpoint
ALTER TABLE "cost_centers" ADD CONSTRAINT "cost_centers_sphaere" CHECK ("cost_centers"."sphaere" is null or ("cost_centers"."dimension" = 'kost1' and (
        ("cost_centers"."sphaere" = 'ideell' and "cost_centers"."code" = '1') or ("cost_centers"."sphaere" = 'vermoegensverwaltung' and "cost_centers"."code" = '2')
        or ("cost_centers"."sphaere" = 'zweckbetrieb' and "cost_centers"."code" ~ '^3[1-9]?$') or ("cost_centers"."sphaere" = 'wirtschaftlich' and "cost_centers"."code" ~ '^4[1-9]?$'))));