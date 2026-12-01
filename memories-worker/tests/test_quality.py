"""Unit tests for quality scoring helpers (no DB, no Immich)."""
import io
from unittest.mock import MagicMock, patch

import numpy as np
import pytest
from PIL import Image

from app.quality import exposure_score, laplacian_variance, _nima_proxy


def _make_image(w: int = 100, h: int = 100, mode: str = 'RGB', value: int = 128) -> Image.Image:
    arr = np.full((h, w, 3), value, dtype=np.uint8)
    return Image.fromarray(arr, mode)


class TestLaplacianVariance:
    def test_flat_image_scores_low(self):
        img = _make_image(value=200)  # uniform grey → no edges
        score = laplacian_variance(img)
        assert score < 100, f'Expected low blur score for flat image, got {score}'

    def test_sharp_checkerboard_scores_high(self):
        arr = np.zeros((100, 100, 3), dtype=np.uint8)
        for i in range(100):
            for j in range(100):
                if (i // 10 + j // 10) % 2 == 0:
                    arr[i, j] = 255
        img = Image.fromarray(arr)
        score = laplacian_variance(img)
        assert score > 500, f'Expected high blur score for checkerboard, got {score}'


class TestExposureScore:
    def test_very_dark_image_scores_low(self):
        img = _make_image(value=5)
        score = exposure_score(img)
        assert score < 0.5, f'Expected low exposure for dark image, got {score}'

    def test_very_bright_image_scores_low(self):
        img = _make_image(value=250)
        score = exposure_score(img)
        assert score < 0.5, f'Expected low exposure for overexposed image, got {score}'

    def test_mid_tone_image_scores_well(self):
        img = _make_image(value=128)
        score = exposure_score(img)
        assert score >= 0.5, f'Expected decent exposure for mid-tone image, got {score}'

    def test_returns_float_between_0_and_1(self):
        for value in [0, 64, 128, 192, 255]:
            img = _make_image(value=value)
            score = exposure_score(img)
            assert 0.0 <= score <= 1.0, f'Score out of range for value={value}: {score}'


class TestNimaProxy:
    def test_returns_float_between_0_and_1(self):
        img = _make_image(value=128)
        score = _nima_proxy(img)
        assert 0.0 <= score <= 1.0, f'NIMA proxy score out of range: {score}'

    def test_small_image_penalised(self):
        small = _make_image(w=50, h=50, value=128)
        normal = _make_image(w=1000, h=800, value=128)
        assert _nima_proxy(small) < _nima_proxy(normal), 'Small image should score lower than large'
