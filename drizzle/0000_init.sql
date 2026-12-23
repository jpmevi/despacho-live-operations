CREATE TABLE "cities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_hash" text NOT NULL,
	"seed" integer NOT NULL,
	"started_at" bigint NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"last_at" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cities_session_hash_unique" UNIQUE("session_hash")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"city_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"at" integer NOT NULL,
	"wall" bigint NOT NULL,
	"action" jsonb NOT NULL,
	CONSTRAINT "events_city_id_seq_pk" PRIMARY KEY("city_id","seq")
);
--> statement-breakpoint
CREATE TABLE "limits" (
	"key" text NOT NULL,
	"slot" bigint NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "limits_key_slot_pk" PRIMARY KEY("key","slot")
);
--> statement-breakpoint
CREATE TABLE "tracks" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"city_id" uuid NOT NULL,
	"order_id" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cities_expires_idx" ON "cities" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "tracks_city_idx" ON "tracks" USING btree ("city_id");