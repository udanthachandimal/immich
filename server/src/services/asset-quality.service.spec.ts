import { JobStatus } from 'src/enum.js';
import { AssetQualityService } from 'src/services/asset-quality.service.js';
import { newUuid } from 'test/small.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

describe(AssetQualityService.name, () => {
  let sut: AssetQualityService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AssetQualityService));
  });

  it('should be defined', () => {
    expect(sut).toBeDefined();
  });

  describe('handleQueueAssetQuality', () => {
    it('returns Skipped when no unscored assets exist', async () => {
      mocks.assetJob.getForAssetQualityScoring.mockResolvedValue([]);

      await expect(sut.handleQueueAssetQuality({ force: false })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.job.queueAll).not.toHaveBeenCalled();
    });

    it('queues all unscored assets and returns Success', async () => {
      const ids = [newUuid(), newUuid(), newUuid()];
      mocks.assetJob.getForAssetQualityScoring.mockResolvedValue(ids.map((id) => ({ id })));
      mocks.job.queueAll.mockResolvedValue(undefined);

      await expect(sut.handleQueueAssetQuality({ force: false })).resolves.toBe(JobStatus.Success);

      expect(mocks.job.queueAll).toHaveBeenCalledOnce();
      expect(mocks.job.queueAll.mock.calls[0][0]).toHaveLength(3);
    });

    it('passes force flag through to repository query', async () => {
      mocks.assetJob.getForAssetQualityScoring.mockResolvedValue([]);

      await sut.handleQueueAssetQuality({ force: true });

      expect(mocks.assetJob.getForAssetQualityScoring).toHaveBeenCalledWith(true);
    });
  });

  describe('handleScoreAssetQuality', () => {
    it('returns Success immediately (sidecar handles scoring)', async () => {
      await expect(sut.handleScoreAssetQuality({ id: newUuid() })).resolves.toBe(JobStatus.Success);
    });
  });
});
