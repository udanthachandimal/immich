import { Injectable } from '@nestjs/common';
import { type Kysely, sql } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { AssetVisibility, MemoryType } from 'src/enum.js';
import { DB } from 'src/schema/index.js';

@Injectable()
export class MemoryEnrichmentRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  // ─── Then & Now ────────────────────────────────────────────────────────────

  /**
   * Returns named people who have photos spanning at least minGapYears apart.
   * Requires non-empty name when requireNamed is true.
   */
  @GenerateSql({ params: [DummyValue.UUID, 2, true] })
  async getNamedPeopleWithMultiYearPhotos(ownerId: string, minGapYears: number, requireNamed: boolean) {
    const rows = await this.db
      .selectFrom('person')
      .innerJoin('person_group', 'person_group.id', 'person.personGroupId')
      .innerJoin('asset_face', 'asset_face.personGroupId', 'person.personGroupId')
      .innerJoin('asset', 'asset.id', 'asset_face.assetId')
      .where('person.ownerId', '=', ownerId)
      .where('person.isHidden', '=', false)
      .$if(requireNamed, (qb) => qb.where('person.name', '!=', '').where('person.name', 'is not', null))
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset_face.deletedAt', 'is', null)
      .where('asset_face.isVisible', '=', true)
      .groupBy(['person.personGroupId', 'person.name'])
      .having(
        sql<number>`MAX(date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date)::int) - MIN(date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date)::int)`,
        '>=',
        minGapYears,
      )
      .select([
        'person.personGroupId',
        'person.name',
        sql<number>`MIN(date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date)::int)`.as('oldestYear'),
        sql<number>`MAX(date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date)::int)`.as('latestYear'),
      ])
      .execute();

    return rows;
  }

  /**
   * Returns the best-quality asset of a person for a given year.
   * Prefers: favorites → highest NIMA score → largest face bounding box → most recent.
   */
  @GenerateSql({ params: [DummyValue.UUID, DummyValue.UUID, 2020] })
  getBestPersonAssetForYear(ownerId: string, personGroupId: string, year: number) {
    return this.db
      .selectFrom('asset')
      .innerJoin('asset_face', 'asset_face.assetId', 'asset.id')
      .leftJoin('asset_quality', 'asset_quality.assetId', 'asset.id')
      .where('asset.ownerId', '=', ownerId)
      .where('asset_face.personGroupId', '=', personGroupId)
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset_face.deletedAt', 'is', null)
      .where('asset_face.isVisible', '=', true)
      .where(
        sql<number>`date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date)::int`,
        '=',
        year,
      )
      .select(['asset.id'])
      .orderBy('asset.isFavorite', 'desc')
      .orderBy(sql`COALESCE("asset_quality"."nimaScore", 0.5)`, 'desc')
      .orderBy(
        sql`(asset_face."boundingBoxX2" - asset_face."boundingBoxX1") * (asset_face."boundingBoxY2" - asset_face."boundingBoxY1")`,
        'desc',
      )
      .orderBy('asset.fileCreatedAt', 'desc')
      .limit(1)
      .executeTakeFirst();
  }

  /** Check if a Then & Now memory already exists for this person + year */
  @GenerateSql({ params: [DummyValue.UUID, DummyValue.UUID, 2024] })
  getThenAndNowMemory(ownerId: string, personGroupId: string, currentYear: number) {
    return this.db
      .selectFrom('memory')
      .select(['id'])
      .where('ownerId', '=', ownerId)
      .where('type', '=', MemoryType.ThenAndNow)
      .where(sql`"data"->>'personId'`, '=', personGroupId)
      .where(
        sql<number>`EXTRACT(YEAR FROM "memoryAt")::int`,
        '=',
        currentYear,
      )
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
  }

  // ─── Trip Detection ────────────────────────────────────────────────────────

  /**
   * Returns geo-tagged timeline assets up to cutoffYear.
   * Excludes assets from the user's most frequent location (home heuristic:
   * the location that appears in the most distinct years is likely home).
   */
  @GenerateSql({ params: [DummyValue.UUID, 2024] })
  async getGeoTaggedAssets(ownerId: string, cutoffYear: number) {
    // Find the user's home location label (most distinct years)
    const homeRow = await this.db
      .selectFrom('asset')
      .innerJoin('asset_exif', 'asset_exif.assetId', 'asset.id')
      .where('asset.ownerId', '=', ownerId)
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset_exif.city', 'is not', null)
      .where('asset_exif.country', 'is not', null)
      .select([
        sql<string>`CONCAT("asset_exif"."city", ', ', "asset_exif"."country")`.as('locationLabel'),
        sql<number>`COUNT(DISTINCT date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date))`.as(
          'distinctYears',
        ),
      ])
      .groupBy(sql`CONCAT("asset_exif"."city", ', ', "asset_exif"."country")`)
      .orderBy('distinctYears', 'desc')
      .limit(1)
      .executeTakeFirst();

    const homeLabel = homeRow?.locationLabel ?? null;

    // Return all geo-tagged assets excluding home, before cutoffYear
    return this.db
      .selectFrom('asset')
      .innerJoin('asset_exif', 'asset_exif.assetId', 'asset.id')
      .where('asset.ownerId', '=', ownerId)
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset_exif.city', 'is not', null)
      .where('asset_exif.country', 'is not', null)
      .where(
        sql<number>`date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date)::int`,
        '<',
        cutoffYear,
      )
      .$if(homeLabel !== null, (qb) =>
        qb.where(
          sql<string>`CONCAT("asset_exif"."city", ', ', "asset_exif"."country")`,
          '!=',
          homeLabel!,
        ),
      )
      .select(['asset.id', 'asset_exif.city', 'asset_exif.country', 'asset.fileCreatedAt'])
      .orderBy('asset.fileCreatedAt', 'asc')
      .execute();
  }

  /** Check if a trip memory already exists for this location + year */
  @GenerateSql({ params: [DummyValue.UUID, 'Ella, Sri Lanka', 2023] })
  getTripMemory(ownerId: string, locationLabel: string, year: number) {
    return this.db
      .selectFrom('memory')
      .select(['id'])
      .where('ownerId', '=', ownerId)
      .where('type', '=', MemoryType.Trip)
      .where(sql`"data"->>'locationLabel'`, '=', locationLabel)
      .where(
        sql<number>`EXTRACT(YEAR FROM "memoryAt")::int`,
        '=',
        year,
      )
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
  }

  // ─── Year Highlight ────────────────────────────────────────────────────────

  /** Check if a year highlight memory already exists for this year */
  @GenerateSql({ params: [DummyValue.UUID, 2023] })
  getYearHighlightMemory(ownerId: string, year: number) {
    return this.db
      .selectFrom('memory')
      .select(['id'])
      .where('ownerId', '=', ownerId)
      .where('type', '=', MemoryType.YearHighlight)
      .where(sql`("data"->>'year')::int`, '=', year)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
  }

  /**
   * Returns the best assets from a given year for the year highlight.
   * Scoring priority: favorites → NIMA score → has face → recency.
   * Deduplicates by perceptual hash (isDuplicate from asset_quality).
   */
  @GenerateSql({ params: [DummyValue.UUID, 2023, 40] })
  getYearHighlightAssets(ownerId: string, year: number, limit: number) {
    return this.db
      .selectFrom('asset')
      .leftJoin('asset_quality', 'asset_quality.assetId', 'asset.id')
      .where('asset.ownerId', '=', ownerId)
      .where('asset.visibility', '=', AssetVisibility.Timeline)
      .where('asset.deletedAt', 'is', null)
      .where('asset.isSystemGenerated', '=', false)
      .where(
        sql<number>`date_part('year', (asset."localDateTime" AT TIME ZONE 'UTC')::date)::int`,
        '=',
        year,
      )
      // Exclude known duplicates if quality data exists
      .where((eb) =>
        eb.or([
          eb('asset_quality.isDuplicate', 'is', null),
          eb('asset_quality.isDuplicate', '=', false),
        ]),
      )
      .select(['asset.id'])
      .orderBy('asset.isFavorite', 'desc')
      .orderBy(sql`COALESCE("asset_quality"."nimaScore", 0.5)`, 'desc')
      .orderBy('asset.fileCreatedAt', 'desc')
      .limit(limit)
      .execute();
  }
}
