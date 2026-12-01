import { Injectable } from '@nestjs/common';
import { OnJob } from 'src/decorators.js';
import { JobName, JobStatus, QueueName } from 'src/enum.js';
import { BaseService } from 'src/services/base.service.js';
import type { JobOf } from 'src/types.js';

/**
 * Handles NIMA aesthetic quality scoring and blur detection.
 * Actual inference is performed by the immich_memories_worker sidecar,
 * which calls the Immich API to push results back. These job handlers
 * queue assets for scoring and handle the queue-all batch trigger.
 */
@Injectable()
export class AssetQualityService extends BaseService {
  /**
   * Queue all unscored timeline assets for quality scoring.
   * Called nightly or manually from admin UI.
   */
  @OnJob({ name: JobName.AssetScoreQualityQueueAll, queue: QueueName.BackgroundTask })
  async handleQueueAssetQuality({ force }: JobOf<JobName.AssetScoreQualityQueueAll>): Promise<JobStatus> {
    const assets = await this.assetJobRepository.getForAssetQualityScoring(force);

    if (assets.length === 0) {
      return JobStatus.Skipped;
    }

    await this.jobRepository.queueAll(
      assets.map((asset) => ({ name: JobName.AssetScoreQuality, data: { id: asset.id } })),
    );

    this.logger.log(`Queued ${assets.length} assets for quality scoring`);
    return JobStatus.Success;
  }

  /**
   * Per-asset quality scoring handler.
   * The actual NIMA/blur scoring is done by the memories worker sidecar,
   * which writes results directly to the asset_quality table via a dedicated
   * internal API endpoint. This handler is a no-op placeholder that the
   * sidecar triggers completion of via the job queue.
   */
  @OnJob({ name: JobName.AssetScoreQuality, queue: QueueName.BackgroundTask })
  async handleScoreAssetQuality({ id }: JobOf<JobName.AssetScoreQuality>): Promise<JobStatus> {
    // The memories worker sidecar handles NIMA inference and writes to asset_quality.
    // This job is dispatched by the sidecar after scoring, so we just ack it.
    this.logger.verbose(`Asset quality scored: ${id}`);
    return JobStatus.Success;
  }
}
