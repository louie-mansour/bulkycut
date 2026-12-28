CREATE TYPE "public"."activity_level" AS ENUM('sedentary', 'light', 'moderate', 'very_active');--> statement-breakpoint
CREATE TYPE "public"."goal" AS ENUM('bulk', 'cut', 'maintain');--> statement-breakpoint
CREATE TYPE "public"."sex" AS ENUM('male', 'female');--> statement-breakpoint
CREATE TYPE "public"."weekday" AS ENUM('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday');--> statement-breakpoint
CREATE TABLE "weigh_ins" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "weigh_ins_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"log_date" date NOT NULL,
	"weight_lb" double precision NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weigh_ins_user_id_log_date_unique" UNIQUE("user_id","log_date")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "sex" "sex";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "birth_date" date;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "height_cm" double precision;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "activity_level" "activity_level";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "goal" "goal";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "target_rate_pct_per_week" double precision;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "eod_summary_time" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "checkin_weekday" "weekday";--> statement-breakpoint
ALTER TABLE "weigh_ins" ADD CONSTRAINT "weigh_ins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;