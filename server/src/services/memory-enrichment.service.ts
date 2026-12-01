import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { OnJob } from 'src/decorators.js';
import { DatabaseLock, JobName, MemoryType, QueueName, SystemMetadataKey } from 'src/enum.js';
import { BaseService } from 'src/services/base.service.js';

/** Minimum years between "then" and "now" for a Then & Now memory */
const THEN_AND_NOW_MIN_GAP_YEARS = 2;
/** Person must have a confirmed name (non-empty) */
const THEN_AND_NOW_REQUIRE_NAMED = true;
/** Max assets in a year highlight */
const YEAR_HIGHLIGHT_ASSET_LIMIT = 40;
/** Minimum assets required to create a year highlight */
const YEAR_HIGHLIGHT_MIN_ASSETS = 5;
/** ST-DBSCAN: max time gap within one trip in days */
const TRIP_MAX_GAP_DAYS = 3;
/** ST-DBSCAN: min photos to form a trip cluster */
const TRIP_MIN_PHOTOS = 5;
/** Only generate trips from years ending before this year (at least 1 year old) */
const TRIP_MIN_AGE_YEARS = 1;

@Injectable()
export class MemoryEnrichmentService extends BaseService {
  // ─── Then & Now ───────────────────────────────────────────────────────────

  @OnJob({ name: JobName.MemoryEnrichThenAndNow, queue: QueueName.BackgroundTask })
  async onEnrichThenAndNow() {
    const users = await this.userRepository.getList({ withDeleted: false });

    const acquired = await this.databaseRepository.tryLock(DatabaseLock.MemoryEnrichment);
    if (!acquired) {
      this.logger.log('MemoryEnrichThenAndNow: lock busy, skipping');
      return;
    }

    try {
      for (const user of users) {
        await this.createThenAndNowMemories(user.id);
      }
      await this.systemMetadataRepository.set(SystemMetadataKey.MemoriesState, {
        ...(await this.systemMetadataRepository.get(SystemMetadataKey.MemoriesState)),
        lastThenAndNowDate: DateTime.utc().toISO(),
      });
    } finally {
      await this.databaseRepository.unlock(DatabaseLock.MemoryEnrichment);
    }
  }

  private async createThenAndNowMemories(ownerId: string) {
    const people = await this.memoryEnrichmentRepository.getNamedPeopleWithMultiYearPhotos(
      ownerId,
      THEN_AND_NOW_MIN_GAP_YEARS,
      THEN_AND_NOW_REQUIRE_NAMED,
    );

    const currentYear = DateTime.utc().year;

    for (const person of people) {
      // Check if a Then & Now memory already exists for this person this year
      const existing = await this.memoryEnrichmentRepository.getThenAndNowMemory(ownerId, person.personGroupId, currentYear);
      if (existing) {
        continue;
      }

      const thenAsset = await this.memoryEnrichmentRepository.getBestPersonAssetForYear(
        ownerId,
        person.personGroupId,
        person.oldestYear,
      );
      const nowAsset = await this.memoryEnrichmentRepository.getBestPersonAssetForYear(
        ownerId,
        person.personGroupId,
        currentYear - 1, // "now" = last year (complete year with photos)
      );

      if (!thenAsset || !nowAsset) {
        continue;
      }

      const showAt = DateTime.utc().startOf('day').toISO();
      const hideAt = DateTime.utc().plus({ days: 7 }).endOf('day').toISO();

      await this.memoryRepository.create(
        {
          ownerId,
          type: MemoryType.ThenAndNow,
          data: {
            personId: person.personGroupId,
            personName: person.name,
            thenYear: person.oldestYear,
            nowYear: currentYear - 1,
          },
          memoryAt: DateTime.utc().toISO()!,
          showAt,
          hideAt,
        },
        new Set([thenAsset.id, nowAsset.id]),
      );

      this.logger.debug(`Created Then & Now memory for ${person.name} (${person.oldestYear} → ${currentYear - 1})`);
    }
  }

  // ─── Trip Detection ───────────────────────────────────────────────────────

  @OnJob({ name: JobName.MemoryEnrichTrip, queue: QueueName.BackgroundTask })
  async onEnrichTrips() {
    const users = await this.userRepository.getList({ withDeleted: false });

    const acquired = await this.databaseRepository.tryLock(DatabaseLock.MemoryEnrichment);
    if (!acquired) {
      this.logger.log('MemoryEnrichTrip: lock busy, skipping');
      return;
    }

    try {
      for (const user of users) {
        await this.createTripMemories(user.id);
      }
      await this.systemMetadataRepository.set(SystemMetadataKey.MemoriesState, {
        ...(await this.systemMetadataRepository.get(SystemMetadataKey.MemoriesState)),
        lastTripEnrichDate: DateTime.utc().toISO(),
      });
    } finally {
      await this.databaseRepository.unlock(DatabaseLock.MemoryEnrichment);
    }
  }

  private async createTripMemories(ownerId: string) {
    const cutoffYear = DateTime.utc().year - TRIP_MIN_AGE_YEARS;

    // Pull geo-tagged assets grouped by location (city + country already populated by Immich metadata)
    const geoAssets = await this.memoryEnrichmentRepository.getGeoTaggedAssets(ownerId, cutoffYear);
    if (geoAssets.length === 0) {
      return;
    }

    // Run ST-DBSCAN: cluster by location label + temporal proximity
    const trips = this.detectTrips(geoAssets, TRIP_MAX_GAP_DAYS, TRIP_MIN_PHOTOS);

    for (const trip of trips) {
      const locationLabel = trip.locationLabel;
      const tripYear = trip.startDate.year;

      // Skip if memory already exists for this trip
      const existing = await this.memoryEnrichmentRepository.getTripMemory(ownerId, locationLabel, tripYear);
      if (existing) {
        continue;
      }

      const showAt = DateTime.utc().startOf('day').toISO();
      const hideAt = DateTime.utc().plus({ days: 30 }).endOf('day').toISO();

      await this.memoryRepository.create(
        {
          ownerId,
          type: MemoryType.Trip,
          data: {
            locationLabel,
            city: trip.city ?? undefined,
            country: trip.country ?? undefined,
            startYear: tripYear,
            endYear: trip.endDate.year,
          },
          memoryAt: trip.startDate.toISO()!,
          showAt,
          hideAt,
        },
        new Set(trip.assetIds),
      );

      this.logger.debug(`Created Trip memory: "${locationLabel}" (${trip.assetIds.length} photos)`);
    }
  }

  /**
   * Spatio-temporal DBSCAN: groups assets into trips by location label + date proximity.
   * Uses the already-populated city/country columns (no Nominatim needed).
   * Two assets are "neighbors" if they share the same city+country AND their dates are
   * within maxGapDays of each other within that location run.
   */
  private detectTrips(
    assets: Array<{ id: string; city: string | null; country: string | null; fileCreatedAt: Date }>,
    maxGapDays: number,
    minPhotos: number,
  ) {
    // Group by location label (city + country)
    const byLocation = new Map<string, typeof assets>();
    for (const asset of assets) {
      const label = [asset.city, asset.country].filter(Boolean).join(', ');
      if (!label) {
        continue;
      }
      const group = byLocation.get(label) ?? [];
      group.push(asset);
      byLocation.set(label, group);
    }

    const trips: Array<{
      locationLabel: string;
      city: string | null;
      country: string | null;
      startDate: DateTime;
      endDate: DateTime;
      assetIds: string[];
    }> = [];

    for (const [locationLabel, locationAssets] of byLocation) {
      // Sort by date
      const sorted = [...locationAssets].sort(
        (a, b) => a.fileCreatedAt.getTime() - b.fileCreatedAt.getTime(),
      );

      // Split into runs separated by gaps larger than maxGapDays
      const runs: typeof sorted[] = [];
      let current: typeof sorted = [sorted[0]];

      for (let i = 1; i < sorted.length; i++) {
        const prev = DateTime.fromJSDate(sorted[i - 1].fileCreatedAt);
        const curr = DateTime.fromJSDate(sorted[i].fileCreatedAt);
        const gapDays = curr.diff(prev, 'days').days;

        if (gapDays > maxGapDays) {
          runs.push(current);
          current = [sorted[i]];
        } else {
          current.push(sorted[i]);
        }
      }
      runs.push(current);

      for (const run of runs) {
        if (run.length < minPhotos) {
          continue;
        }

        const startDate = DateTime.fromJSDate(run[0].fileCreatedAt);
        const endDate = DateTime.fromJSDate(run[run.length - 1].fileCreatedAt);

        // Skip if this overlaps with the user's home location (no temporal constraint on home)
        // We identify home as a location appearing across multiple non-contiguous years
        // — that check is done at the repository level (getGeoTaggedAssets excludes home)

        trips.push({
          locationLabel,
          city: run[0].city,
          country: run[0].country,
          startDate,
          endDate,
          assetIds: run.map((a) => a.id),
        });
      }
    }

    return trips;
  }

  // ─── Year Highlight ────────────────────────────────────────────────────────

  @OnJob({ name: JobName.MemoryEnrichYearHighlight, queue: QueueName.BackgroundTask })
  async onEnrichYearHighlights() {
    const users = await this.userRepository.getList({ withDeleted: false });

    const acquired = await this.databaseRepository.tryLock(DatabaseLock.MemoryEnrichment);
    if (!acquired) {
      this.logger.log('MemoryEnrichYearHighlight: lock busy, skipping');
      return;
    }

    try {
      for (const user of users) {
        await this.createYearHighlights(user.id);
      }
      await this.systemMetadataRepository.set(SystemMetadataKey.MemoriesState, {
        ...(await this.systemMetadataRepository.get(SystemMetadataKey.MemoriesState)),
        lastYearHighlightDate: DateTime.utc().toISO(),
      });
    } finally {
      await this.databaseRepository.unlock(DatabaseLock.MemoryEnrichment);
    }
  }

  private async createYearHighlights(ownerId: string) {
    const currentYear = DateTime.utc().year;

    // Generate highlights for completed past years, up to 5 years back
    for (let year = currentYear - 1; year >= currentYear - 5; year--) {
      const existing = await this.memoryEnrichmentRepository.getYearHighlightMemory(ownerId, year);
      if (existing) {
        continue;
      }

      const assets = await this.memoryEnrichmentRepository.getYearHighlightAssets(
        ownerId,
        year,
        YEAR_HIGHLIGHT_ASSET_LIMIT,
      );

      if (assets.length < YEAR_HIGHLIGHT_MIN_ASSETS) {
        continue;
      }

      const showAt = DateTime.utc().startOf('day').toISO();
      const hideAt = DateTime.utc().plus({ days: 30 }).endOf('day').toISO();

      await this.memoryRepository.create(
        {
          ownerId,
          type: MemoryType.YearHighlight,
          data: { year },
          memoryAt: DateTime.utc().set({ year }).endOf('year').toISO()!,
          showAt,
          hideAt,
        },
        new Set(assets.map((a) => a.id)),
      );

      this.logger.debug(`Created Year Highlight memory for ${year} (${assets.length} photos)`);
    }
  }
}
