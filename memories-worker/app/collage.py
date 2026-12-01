"""
Grid collage generator using Pillow.
Produces a JPEG collage from a list of source image paths.
"""
import logging
import os
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from app.config import settings

logger = logging.getLogger(__name__)

_STAGING = Path('/staging')


def _thumbnail(path: str, size: int) -> Image.Image | None:
    try:
        img = Image.open(path).convert('RGB')
        img = ImageOps.exif_transpose(img)
        img = ImageOps.fit(img, (size, size), method=Image.LANCZOS)
        return img
    except Exception as exc:
        logger.warning('Could not load %s for collage: %s', path, exc)
        return None


def generate(asset_paths: list[str], label: str | None = None) -> str | None:
    """
    Build a grid collage from asset_paths.
    Returns the path to the generated JPEG in /staging, or None on failure.
    """
    thumbnails = [t for p in asset_paths if (t := _thumbnail(p, settings.collage_cell_px)) is not None]
    if not thumbnails:
        logger.warning('No valid images for collage')
        return None

    cols = settings.collage_cols
    rows = (len(thumbnails) + cols - 1) // cols
    gap = settings.collage_gap_px
    cell = settings.collage_cell_px
    bg = settings.collage_bg_color

    canvas_w = cols * cell + (cols + 1) * gap
    canvas_h = rows * cell + (rows + 1) * gap

    canvas = Image.new('RGB', (canvas_w, canvas_h), bg)

    for idx, thumb in enumerate(thumbnails):
        col = idx % cols
        row = idx // cols
        x = gap + col * (cell + gap)
        y = gap + row * (cell + gap)
        canvas.paste(thumb, (x, y))

    out_path = _STAGING / f'collage_{uuid.uuid4().hex}.jpg'
    _STAGING.mkdir(parents=True, exist_ok=True)
    canvas.save(str(out_path), 'JPEG', quality=92, optimize=True)
    logger.info('Generated collage: %s (%dx%d, %d photos)', out_path, canvas_w, canvas_h, len(thumbnails))
    return str(out_path)
