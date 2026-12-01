import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  // 1. Add is_system_generated flag to asset — gates ML pipeline for generated collages/videos
  await sql`ALTER TABLE "asset" ADD COLUMN IF NOT EXISTS "isSystemGenerated" boolean NOT NULL DEFAULT false`.execute(db);

  // 2. Add generated_asset_id FK to memory — links Collage/VideoHighlight memories to their asset
  await sql`ALTER TABLE "memory" ADD COLUMN IF NOT EXISTS "generatedAssetId" uuid REFERENCES asset(id) ON DELETE SET NULL ON UPDATE CASCADE`.execute(db);

  // 3. Extend memory_type enum with new types
  await sql`ALTER TYPE "memory_type" ADD VALUE IF NOT EXISTS 'then_and_now'`.execute(db);
  await sql`ALTER TYPE "memory_type" ADD VALUE IF NOT EXISTS 'trip'`.execute(db);
  await sql`ALTER TYPE "memory_type" ADD VALUE IF NOT EXISTS 'year_highlight'`.execute(db);
  await sql`ALTER TYPE "memory_type" ADD VALUE IF NOT EXISTS 'collage'`.execute(db);
  await sql`ALTER TYPE "memory_type" ADD VALUE IF NOT EXISTS 'video_highlight'`.execute(db);

  // 4. Create asset_quality table for NIMA + blur scores
  await sql`
    CREATE TABLE IF NOT EXISTS "asset_quality" (
      "assetId"      uuid        NOT NULL PRIMARY KEY REFERENCES asset(id) ON DELETE CASCADE ON UPDATE CASCADE,
      "nimaScore"    real,
      "blurScore"    real,
      "isDuplicate"  boolean,
      "scoredAt"     timestamp with time zone
    )
  `.execute(db);

  await sql`CREATE INDEX IF NOT EXISTS "asset_quality_nimaScore_idx" ON "asset_quality" ("nimaScore") WHERE "nimaScore" IS NOT NULL`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP INDEX IF EXISTS "asset_quality_nimaScore_idx"`.execute(db);
  await sql`DROP TABLE IF EXISTS "asset_quality"`.execute(db);
  await sql`ALTER TABLE "memory" DROP COLUMN IF EXISTS "generatedAssetId"`.execute(db);
  await sql`ALTER TABLE "asset" DROP COLUMN IF EXISTS "isSystemGenerated"`.execute(db);
  // Note: PostgreSQL does not support removing enum values; new MemoryType values remain.
}
