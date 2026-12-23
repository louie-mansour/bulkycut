ALTER TABLE "incoming_messages" ADD COLUMN "text" text;--> statement-breakpoint
ALTER TABLE "incoming_messages" ADD COLUMN "reply" jsonb;