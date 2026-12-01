"""Immich HTTP API client."""
import logging
import mimetypes
from pathlib import Path

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

_TIMEOUT = httpx.Timeout(60.0, connect=10.0)


def _headers() -> dict[str, str]:
    return {'x-api-key': settings.immich_api_key}


def upload_asset(
    file_path: str,
    device_asset_id: str,
    file_created_at: str,
    file_modified_at: str,
    is_system_generated: bool = True,
) -> str | None:
    """Upload a file to Immich as an asset. Returns the new asset ID or None on failure."""
    path = Path(file_path)
    mime, _ = mimetypes.guess_type(str(path))
    mime = mime or 'application/octet-stream'

    with open(file_path, 'rb') as f:
        files = {'assetData': (path.name, f, mime)}
        data = {
            'deviceAssetId': device_asset_id,
            'deviceId': 'memories-worker',
            'fileCreatedAt': file_created_at,
            'fileModifiedAt': file_modified_at,
            'isFavorite': 'false',
        }
        try:
            resp = httpx.post(
                f'{settings.immich_api_url}/api/assets',
                headers=_headers(),
                files=files,
                data=data,
                timeout=_TIMEOUT,
            )
            resp.raise_for_status()
            asset_id = resp.json().get('id')

            if asset_id and is_system_generated:
                # Mark as system-generated so face detection + CLIP skip it
                _patch_asset(asset_id, {'isSystemGenerated': True})

            return asset_id
        except Exception as exc:
            logger.error('Failed to upload asset %s: %s', file_path, exc)
            return None


def _patch_asset(asset_id: str, updates: dict) -> None:
    try:
        resp = httpx.put(
            f'{settings.immich_api_url}/api/assets/{asset_id}',
            headers=_headers(),
            json=updates,
            timeout=_TIMEOUT,
        )
        resp.raise_for_status()
    except Exception as exc:
        logger.warning('Failed to patch asset %s: %s', asset_id, exc)


def get_asset_thumbnail_url(asset_id: str) -> str:
    return f'{settings.immich_api_url}/api/assets/{asset_id}/thumbnail?size=preview'


def get_server_version() -> str | None:
    try:
        resp = httpx.get(f'{settings.immich_api_url}/api/server/version', timeout=5.0)
        resp.raise_for_status()
        v = resp.json()
        return f"{v['major']}.{v['minor']}.{v['patch']}"
    except Exception:
        return None
