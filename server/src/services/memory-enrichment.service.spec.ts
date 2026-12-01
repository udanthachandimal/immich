import { DatabaseLock, MemoryType } from 'src/enum.js';
import { MemoryEnrichmentService } from 'src/services/memory-enrichment.service.js';
import { UserFactory } from 'test/factories/user.factory.js';
import { newUuid } from 'test/small.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

describe(MemoryEnrichmentService.name, () => {
  let sut: MemoryEnrichmentService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(MemoryEnrichmentService));
  });

  it('should be defined', () => {
    expect(sut).toBeDefined();
  });

  // ─── onEnrichThenAndNow ────────────────────────────────────────────────────

  describe('onEnrichThenAndNow', () => {
    it('skips when lock is busy', async () => {
      mocks.user.getList.mockResolvedValue([]);
      mocks.database.tryLock.mockResolvedValue(false);

      await sut.onEnrichThenAndNow();

      expect(mocks.memory.create).not.toHaveBeenCalled();
      expect(mocks.database.unlock).not.toHaveBeenCalled();
    });

    it('creates no memories when no users exist', async () => {
      mocks.user.getList.mockResolvedValue([]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);

      await sut.onEnrichThenAndNow();

      expect(mocks.memory.create).not.toHaveBeenCalled();
      expect(mocks.database.unlock).toHaveBeenCalledWith(DatabaseLock.MemoryEnrichment);
    });

    it('skips person when no best assets are found', async () => {
      const userId = newUuid();
      const person = { personGroupId: newUuid(), name: 'Alice', oldestYear: 2015 };

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getNamedPeopleWithMultiYearPhotos.mockResolvedValue([person]);
      mocks.memoryEnrichment.getThenAndNowMemory.mockResolvedValue(null);
      mocks.memoryEnrichment.getBestPersonAssetForYear.mockResolvedValue(null); // no assets

      await sut.onEnrichThenAndNow();

      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('creates a Then & Now memory when assets exist for both years', async () => {
      const userId = newUuid();
      const personGroupId = newUuid();
      const person = { personGroupId, name: 'Alice', oldestYear: 2015 };
      const thenAsset = { id: newUuid() };
      const nowAsset = { id: newUuid() };

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getNamedPeopleWithMultiYearPhotos.mockResolvedValue([person]);
      mocks.memoryEnrichment.getThenAndNowMemory.mockResolvedValue(null);
      mocks.memoryEnrichment.getBestPersonAssetForYear
        .mockResolvedValueOnce(thenAsset)
        .mockResolvedValueOnce(nowAsset);
      mocks.memory.create.mockResolvedValue(undefined);

      await sut.onEnrichThenAndNow();

      expect(mocks.memory.create).toHaveBeenCalledOnce();
      const [dto] = mocks.memory.create.mock.calls[0];
      expect(dto.type).toBe(MemoryType.ThenAndNow);
      expect(dto.ownerId).toBe(userId);
    });

    it('skips person when Then & Now memory already exists', async () => {
      const userId = newUuid();
      const person = { personGroupId: newUuid(), name: 'Bob', oldestYear: 2018 };

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getNamedPeopleWithMultiYearPhotos.mockResolvedValue([person]);
      mocks.memoryEnrichment.getThenAndNowMemory.mockResolvedValue({ id: newUuid() }); // existing

      await sut.onEnrichThenAndNow();

      expect(mocks.memoryEnrichment.getBestPersonAssetForYear).not.toHaveBeenCalled();
      expect(mocks.memory.create).not.toHaveBeenCalled();
    });
  });

  // ─── onEnrichTrips ─────────────────────────────────────────────────────────

  describe('onEnrichTrips', () => {
    it('skips when lock is busy', async () => {
      mocks.user.getList.mockResolvedValue([]);
      mocks.database.tryLock.mockResolvedValue(false);

      await sut.onEnrichTrips();

      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('creates no trips when no geo-tagged assets exist', async () => {
      const userId = newUuid();

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getGeoTaggedAssets.mockResolvedValue([]);

      await sut.onEnrichTrips();

      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('creates a trip memory when enough geo-tagged assets cluster', async () => {
      const userId = newUuid();
      // 6 assets in Ella, Sri Lanka within 3 days → forms a valid trip
      const baseDate = new Date('2023-07-10T08:00:00Z');
      const assets = Array.from({ length: 6 }, (_, i) => ({
        id: newUuid(),
        city: 'Ella',
        country: 'Sri Lanka',
        fileCreatedAt: new Date(baseDate.getTime() + i * 24 * 60 * 60 * 1000),
      }));

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getGeoTaggedAssets.mockResolvedValue(assets);
      mocks.memoryEnrichment.getTripMemory.mockResolvedValue(null);
      mocks.memory.create.mockResolvedValue(undefined);

      await sut.onEnrichTrips();

      expect(mocks.memory.create).toHaveBeenCalledOnce();
      const [dto] = mocks.memory.create.mock.calls[0];
      expect(dto.type).toBe(MemoryType.Trip);
      expect((dto.data as any).locationLabel).toBe('Ella, Sri Lanka');
    });

    it('does not create a trip when fewer than min photos exist', async () => {
      const userId = newUuid();
      // Only 3 assets — below TRIP_MIN_PHOTOS=5
      const assets = Array.from({ length: 3 }, (_, i) => ({
        id: newUuid(),
        city: 'Colombo',
        country: 'Sri Lanka',
        fileCreatedAt: new Date(`2023-06-0${i + 1}T10:00:00Z`),
      }));

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getGeoTaggedAssets.mockResolvedValue(assets);

      await sut.onEnrichTrips();

      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('splits assets separated by a gap > maxGapDays into separate trips', async () => {
      const userId = newUuid();
      // First run: 6 assets in July, second run: 6 assets in August (10+ day gap)
      const run1 = Array.from({ length: 6 }, (_, i) => ({
        id: newUuid(),
        city: 'Kandy',
        country: 'Sri Lanka',
        fileCreatedAt: new Date(`2023-07-0${i + 1}T10:00:00Z`),
      }));
      const run2 = Array.from({ length: 6 }, (_, i) => ({
        id: newUuid(),
        city: 'Kandy',
        country: 'Sri Lanka',
        fileCreatedAt: new Date(`2023-08-0${i + 1}T10:00:00Z`),
      }));

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getGeoTaggedAssets.mockResolvedValue([...run1, ...run2]);
      mocks.memoryEnrichment.getTripMemory.mockResolvedValue(null);
      mocks.memory.create.mockResolvedValue(undefined);

      await sut.onEnrichTrips();

      expect(mocks.memory.create).toHaveBeenCalledTimes(2);
    });
  });

  // ─── onEnrichYearHighlights ────────────────────────────────────────────────

  describe('onEnrichYearHighlights', () => {
    it('skips when lock is busy', async () => {
      mocks.user.getList.mockResolvedValue([]);
      mocks.database.tryLock.mockResolvedValue(false);

      await sut.onEnrichYearHighlights();

      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('creates no highlights when assets are below the minimum', async () => {
      const userId = newUuid();

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getYearHighlightMemory.mockResolvedValue(null);
      mocks.memoryEnrichment.getYearHighlightAssets.mockResolvedValue([]); // empty → below min

      await sut.onEnrichYearHighlights();

      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('creates a year highlight when enough assets exist', async () => {
      const userId = newUuid();
      const assets = Array.from({ length: 10 }, () => ({ id: newUuid() }));

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getYearHighlightMemory.mockResolvedValue(null);
      mocks.memoryEnrichment.getYearHighlightAssets.mockResolvedValue(assets);
      mocks.memory.create.mockResolvedValue(undefined);

      await sut.onEnrichYearHighlights();

      expect(mocks.memory.create).toHaveBeenCalled();
      const [dto] = mocks.memory.create.mock.calls[0];
      expect(dto.type).toBe(MemoryType.YearHighlight);
      expect(dto.ownerId).toBe(userId);
    });

    it('skips years that already have a highlight', async () => {
      const userId = newUuid();

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      // All 5 years already have highlights
      mocks.memoryEnrichment.getYearHighlightMemory.mockResolvedValue({ id: newUuid() });

      await sut.onEnrichYearHighlights();

      expect(mocks.memoryEnrichment.getYearHighlightAssets).not.toHaveBeenCalled();
      expect(mocks.memory.create).not.toHaveBeenCalled();
    });

    it('unlocks even if an error is thrown during processing', async () => {
      mocks.user.getList.mockResolvedValue([]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockRejectedValue(new Error('DB error'));

      await expect(sut.onEnrichYearHighlights()).rejects.toThrow('DB error');

      expect(mocks.database.unlock).toHaveBeenCalledWith(DatabaseLock.MemoryEnrichment);
    });
  });

  // ─── detectTrips (via onEnrichTrips) ─────────────────────────────────────

  describe('detectTrips (edge cases)', () => {
    it('ignores assets with no location label (null city and country)', async () => {
      const userId = newUuid();
      const assets = Array.from({ length: 8 }, (_, i) => ({
        id: newUuid(),
        city: null,
        country: null,
        fileCreatedAt: new Date(`2023-05-0${i + 1}T10:00:00Z`),
      }));

      mocks.user.getList.mockResolvedValue([UserFactory.create({ id: userId })]);
      mocks.database.tryLock.mockResolvedValue(true);
      mocks.database.unlock.mockResolvedValue(undefined);
      mocks.systemMetadata.get.mockResolvedValue(undefined);
      mocks.systemMetadata.set.mockResolvedValue(undefined);
      mocks.memoryEnrichment.getGeoTaggedAssets.mockResolvedValue(assets);

      await sut.onEnrichTrips();

      expect(mocks.memory.create).not.toHaveBeenCalled();
    });
  });
});
