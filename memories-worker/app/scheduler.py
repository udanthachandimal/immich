"""Nightly jobs: quality scoring + memory media generation."""
import logging
import os
import uuid
from datetime import datetime, timezone

from app import collage, db, immich_client, notify, quality, video
from app.config import settings
from app.titles import generate_title

logger = logging.getLogger(__name__)

_BATCH_SIZE = 200


def run_quality_scoring() -> None:
    """Score unscored assets in batches."""
    logger.info('Starting quality scoring run')
    scored = 0
    errors = 0

    while True:
        asset_ids = db.get_unscored_asset_ids(limit=_BATCH_SIZE)
        if not asset_ids:
            break

        paths = db.get_asset_original_paths(asset_ids)
        for asset_id in asset_ids:
            path = paths.get(asset_id)
            if not path or not os.path.exists(path):
                # Mark with nulls so we don't retry indefinitely
                db.upsert_quality(asset_id, None, None, None)
                errors += 1
                continue

            nima, blur = quality.score_asset(path)
            db.upsert_quality(asset_id, nima, blur, None)
            scored += 1

    logger.info('Quality scoring complete: %d scored, %d errors', scored, errors)


def run_collage_generation() -> None:
    """Generate collage images for memories that need them."""
    memories = db.get_ungenerated_memories('collage')
    logger.info('Generating collages for %d memories', len(memories))

    for mem in memories:
        try:
            _generate_collage_for_memory(mem)
        except Exception as exc:
            logger.error('Collage generation failed for memory %s: %s', mem['id'], exc)


def _generate_collage_for_memory(mem: dict) -> None:
    asset_ids: list[str] = mem['asset_ids'] or []
    if not asset_ids:
        return

    paths = db.get_asset_original_paths(asset_ids)
    asset_paths = [p for p in (paths.get(aid) for aid in asset_ids) if p and os.path.exists(p)]

    if len(asset_paths) < 2:
        return

    out_path = collage.generate(asset_paths[:9])  # max 9 tiles (3×3)
    if not out_path:
        return

    now = datetime.now(timezone.utc).isoformat()
    asset_id = immich_client.upload_asset(
        file_path=out_path,
        device_asset_id=f'collage-{mem["id"]}',
        file_created_at=now,
        file_modified_at=now,
        is_system_generated=True,
    )

    if asset_id:
        db.set_generated_asset(mem['id'], asset_id)
        logger.info('Collage uploaded for memory %s → asset %s', mem['id'], asset_id)
        # Clean up staging file
        try:
            os.unlink(out_path)
        except OSError:
            pass


def run_video_generation() -> None:
    """Generate highlight videos for memories that need them."""
    memories = db.get_ungenerated_memories('video_highlight')
    logger.info('Generating videos for %d memories', len(memories))

    for mem in memories:
        try:
            _generate_video_for_memory(mem)
        except Exception as exc:
            logger.error('Video generation failed for memory %s: %s', mem['id'], exc)


def _generate_video_for_memory(mem: dict) -> None:
    asset_ids: list[str] = mem['asset_ids'] or []
    if not asset_ids:
        return

    paths = db.get_asset_original_paths(asset_ids)
    asset_paths = [p for p in (paths.get(aid) for aid in asset_ids) if p and os.path.exists(p)]

    if len(asset_paths) < 3:
        return

    # Limit to 20 photos for a ~80 second video at 4s/slide
    out_path = video.generate(asset_paths[:20])
    if not out_path:
        return

    now = datetime.now(timezone.utc).isoformat()
    asset_id = immich_client.upload_asset(
        file_path=out_path,
        device_asset_id=f'video-{mem["id"]}',
        file_created_at=now,
        file_modified_at=now,
        is_system_generated=True,
    )

    if asset_id:
        db.set_generated_asset(mem['id'], asset_id)
        logger.info('Video uploaded for memory %s → asset %s', mem['id'], asset_id)
        try:
            os.unlink(out_path)
        except OSError:
            pass


def run_all() -> None:
    logger.info('=== Memories worker nightly run starting ===')
    try:
        run_quality_scoring()
    except Exception as exc:
        logger.error('Quality scoring run failed: %s', exc)
    try:
        run_collage_generation()
    except Exception as exc:
        logger.error('Collage generation run failed: %s', exc)
    try:
        run_video_generation()
    except Exception as exc:
        logger.error('Video generation run failed: %s', exc)
    try:
        notify.run_memory_notification()
    except Exception as exc:
        logger.error('ntfy notification run failed: %s', exc)
    logger.info('=== Memories worker nightly run complete ===')
