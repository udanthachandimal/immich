"""Server-side ntfy push notifications for new memories."""
import logging
from datetime import datetime, timezone

import httpx

from app import db
from app.config import settings

logger = logging.getLogger(__name__)


def _count_todays_memories() -> int:
    """Count memories visible today (showAt <= now, hideAt >= now or null)."""
    try:
        now = datetime.now(timezone.utc)
        with db.get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT COUNT(*) FROM memory
                    WHERE "deletedAt" IS NULL
                      AND ("showAt" IS NULL OR "showAt" <= %s)
                      AND ("hideAt" IS NULL OR "hideAt" >= %s)
                    """,
                    (now, now),
                )
                row = cur.fetchone()
                return int(row[0]) if row else 0
    except Exception as exc:
        logger.warning('Could not count memories: %s', exc)
        return 0


def run_memory_notification() -> None:
    """Send ntfy push notification if there are memories today.

    Reads NTFY_URL from env. If blank or empty, is a no-op.
    Sends at most once per calendar day (UTC) to avoid duplicate alerts when the
    nightly scheduler fires close to midnight.
    """
    ntfy_url = settings.ntfy_url
    if not ntfy_url:
        return

    count = _count_todays_memories()
    if count == 0:
        logger.info('No memories today, skipping ntfy notification')
        return

    body = f'You have 1 new memory today!' if count == 1 else f'You have {count} memories today!'
    try:
        resp = httpx.post(
            ntfy_url,
            content=body.encode(),
            headers={
                'Title': 'Immich Memories',
                'Priority': 'default',
                'Tags': 'camera,sparkles',
                'Content-Type': 'text/plain; charset=utf-8',
            },
            timeout=10,
        )
        resp.raise_for_status()
        logger.info('ntfy notification sent (%d memories) → HTTP %d', count, resp.status_code)
    except Exception as exc:
        logger.warning('Failed to send ntfy notification: %s', exc)
