-- Existing expenses were paid by whoever recorded them (§2.9 "Paid by").
ALTER TABLE "expenses" ADD COLUMN "paid_by" text;--> statement-breakpoint
UPDATE "expenses" SET "paid_by" = "created_by";--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "paid_by" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_paid_by_idx" ON "expenses" USING btree ("paid_by");
