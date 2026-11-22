CREATE TABLE "order_customisation_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customisation_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	CONSTRAINT "order_customisation_photos_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "order_customisation_photos_position" CHECK ("order_customisation_photos"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "order_customisation_photos" ADD CONSTRAINT "order_customisation_photos_customisation_id_order_item_customisations_id_fk" FOREIGN KEY ("customisation_id") REFERENCES "public"."order_item_customisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_customisation_photos" ADD CONSTRAINT "order_customisation_photos_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_customisation_photos" ADD CONSTRAINT "order_customisation_photos_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_customisation_photos_customisation_idx" ON "order_customisation_photos" USING btree ("customisation_id");