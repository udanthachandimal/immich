"""
Aesthetic quality and blur scoring for Immich assets.

Scores:
  nima_score  — 0.0–1.0 proxy for aesthetic quality (resolution + exposure + sharpness composite)
  blur_score  — Laplacian variance; lower = blurrier (threshold ~50)

A proper NIMA model (MobileNetV2 fine-tuned on AVA dataset) can be dropped in
by replacing _nima_proxy() with an actual torch inference call once weights are
available, without changing the rest of the pipeline.
"""
import logging
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

logger = logging.getLogger(__name__)

_MAX_SIDE = 1024  # downsample for fast processing


def _load_rgb(path: str) -> Image.Image | None:
    try:
        img = Image.open(path).convert('RGB')
        # Downsample large images for speed
        w, h = img.size
        scale = min(1.0, _MAX_SIDE / max(w, h))
        if scale < 1.0:
            img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
        return img
    except Exception as exc:
        logger.warning('Could not open %s: %s', path, exc)
        return None


def laplacian_variance(img: Image.Image) -> float:
    """Blur detection: higher = sharper."""
    gray = np.array(img.convert('L'), dtype=np.float32)
    kernel = np.array([[0, 1, 0], [1, -4, 1], [0, 1, 0]], dtype=np.float32)
    from PIL import ImageFilter
    laplacian = img.convert('L').filter(ImageFilter.Kernel(size=3, kernel=[0, 1, 0, 1, -4, 1, 0, 1, 0], scale=1))
    return float(np.var(np.array(laplacian, dtype=np.float32)))


def exposure_score(img: Image.Image) -> float:
    """
    Histogram-based exposure quality: 0–1.
    Penalises highly over- or under-exposed images by measuring how far the
    mean luminance is from the ideal mid-grey (128/255 ≈ 0.5).
    """
    gray = np.array(img.convert('L'), dtype=np.float32) / 255.0
    mean = float(gray.mean())
    # 1 at mean=0.5, decays toward 0 at extremes
    return 1.0 - abs(mean - 0.5) * 2.0


def resolution_score(img: Image.Image, min_px: int = 800) -> float:
    """1.0 if both dims ≥ min_px, fractional otherwise (soft penalty)."""
    w, h = img.size
    return min(1.0, min(w, h) / min_px)


def _nima_proxy(img: Image.Image) -> float:
    """
    Lightweight NIMA proxy combining sharpness, exposure, and resolution.
    Replace with actual NIMA inference when model weights are available.
    """
    blur = laplacian_variance(img)
    # Normalise blur: cap at 2000, sigmoid-ish mapping
    blur_norm = min(1.0, blur / 2000.0) ** 0.5

    exp = exposure_score(img)
    res = resolution_score(img)

    # Weighted composite (blur has highest weight)
    return 0.5 * blur_norm + 0.3 * exp + 0.2 * res


def score_asset(original_path: str) -> tuple[float | None, float | None]:
    """
    Returns (nima_score, blur_score) for the asset at original_path.
    Returns (None, None) on error.
    """
    img = _load_rgb(original_path)
    if img is None:
        return None, None

    blur_score = laplacian_variance(img)
    nima_score = _nima_proxy(img)

    return round(nima_score, 4), round(blur_score, 2)
