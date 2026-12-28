ALTER TABLE "food_entries" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "food_entries" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;