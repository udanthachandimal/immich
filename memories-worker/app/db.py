"""Thin psycopg2 helpers for direct asset_quality writes."""
import contextlib
import logging
from datetime import datetime, timezone
from typing import Generator

import psycopg2
import psycopg2.extras

from app.config import settings

logger = logging.getLogger(__name__)


@contextlib.contextmanager
def get_conn() -> Generator[psycopg2.extensions.connection, None, None]:
    conn = psycopg2.connect(settings.database_url)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def upsert_quality(asset_id: str, nima_score: float | None, blur_score: float | None, is_duplicate: bool | None) -> None:
    sql = """
        INSERT INTO asset_quality ("assetId", "nimaScore", "blurScore", "isDuplicate", "scoredAt")
        VALUES (%s, %s, %s, %s, %s)
        ON CONFLICT ("assetId") DO UPDATE SET
            "nimaScore" = EXCLUDED."nimaScore",
            "blurScore" = EXCLUDED."blurScore",
            "isDuplicate" = EXCLUDED."isDuplicate",
            "scoredAt"   = EXCLUDED."scoredAt"
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (asset_id, nima_score, blur_score, is_duplicate, datetime.now(timezone.utc)))


def get_unscored_asset_ids(limit: int = 500) -> list[str]:
    sql = """
        SELECT a.id
        FROM asset a
        LEFT JOIN asset_quality aq ON aq."assetId" = a.id
        WHERE a.visibility = 'timeline'
          AND a."deletedAt" IS NULL
          AND a."isSystemGenerated" = FALSE
          AND a.type = 'IMAGE'
          AND aq."assetId" IS NULL
        LIMIT %s
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (limit,))
            return [row[0] for row in cur.fetchall()]


def get_ungenerated_memories(memory_type: str) -> list[dict]:
    """Return memories that need a generated asset (collage or video)."""
    sql = """
        SELECT m.id, m.data, m."ownerId",
               array_agg(ma."assetId") AS asset_ids
        FROM memory m
        JOIN memory_asset ma ON ma."memoriesId" = m.id
        WHERE m.type = %s
          AND m."generatedAssetId" IS NULL
          AND m."deletedAt" IS NULL
        GROUP BY m.id, m.data, m."ownerId"
    """
    with get_conn() as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(sql, (memory_type,))
            return [dict(row) for row in cur.fetchall()]


def set_generated_asset(memory_id: str, asset_id: str) -> None:
    sql = 'UPDATE memory SET "generatedAssetId" = %s WHERE id = %s'
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (asset_id, memory_id))


def get_asset_original_paths(asset_ids: list[str]) -> dict[str, str]:
    """Return {asset_id: originalPath} for the given IDs."""
    if not asset_ids:
        return {}
    sql = 'SELECT id, "originalPath" FROM asset WHERE id = ANY(%s)'
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (asset_ids,))
            return {row[0]: row[1] for row in cur.fetchall()}
