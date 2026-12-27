CREATE TYPE "public"."input_type" AS ENUM('voice', 'text');--> statement-breakpoint
ALTER TABLE "incoming_messages" ADD COLUMN "input_type" "input_type";