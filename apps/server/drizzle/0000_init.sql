CREATE TYPE "public"."role" AS ENUM('fan', 'admin');--> statement-breakpoint
CREATE TABLE "balls" (
	"match_id" text NOT NULL,
	"seq" integer NOT NULL,
	"edition" integer NOT NULL,
	"innings" integer NOT NULL,
	"over" integer NOT NULL,
	"ball_in_over" integer NOT NULL,
	"striker" text NOT NULL,
	"non_striker" text NOT NULL,
	"bowler" text NOT NULL,
	"runs_bat" integer DEFAULT 0 NOT NULL,
	"extra_type" text,
	"extra_runs" integer DEFAULT 0 NOT NULL,
	"wicket" jsonb,
	"is_legal" boolean NOT NULL,
	"score" jsonb NOT NULL,
	"commentary" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "balls_match_id_seq_pk" PRIMARY KEY("match_id","seq")
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "innings_summaries" (
	"match_id" text NOT NULL,
	"edition" integer NOT NULL,
	"innings" integer NOT NULL,
	"summary" text NOT NULL,
	"highlights" jsonb NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "innings_summaries_match_id_edition_innings_pk" PRIMARY KEY("match_id","edition","innings")
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"team_a" text NOT NULL,
	"team_b" text NOT NULL,
	"format_overs" integer DEFAULT 20 NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"edition" integer DEFAULT 1 NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "overs" (
	"match_id" text NOT NULL,
	"edition" integer NOT NULL,
	"innings" integer NOT NULL,
	"over" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"runs" integer,
	"locked_at" timestamp with time zone,
	"scored_at" timestamp with time zone,
	CONSTRAINT "overs_match_id_edition_innings_over_pk" PRIMARY KEY("match_id","edition","innings","over")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" text PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"team" text NOT NULL,
	"name" text NOT NULL,
	"batting_position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "predictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"edition" integer NOT NULL,
	"innings" integer NOT NULL,
	"over" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"bucket" text NOT NULL,
	"points" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "predictions_one_per_over" UNIQUE("match_id","edition","innings","over","user_id")
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"role" "role" DEFAULT 'fan' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings_summaries" ADD CONSTRAINT "innings_summaries_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overs" ADD CONSTRAINT "overs_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_match_created_idx" ON "chat_messages" USING btree ("match_id","created_at");--> statement-breakpoint
CREATE INDEX "predictions_match_user_idx" ON "predictions" USING btree ("match_id","user_id");