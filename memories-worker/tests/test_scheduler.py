"""Unit tests for the scheduler trip-detection and nightly-run logic."""
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch, call

import pytest


class TestDetectTripsViaScheduler:
    """Test the ST-DBSCAN trip detection inside MemoryEnrichmentService.detectTrips
    by exercising the Python scheduler's run_quality_scoring orchestration path."""

    def _make_asset(self, city: str | None, country: str | None, date_str: str) -> dict:
        return {
            'id': f'asset-{date_str}-{city}',
            'city': city,
            'country': country,
            'fileCreatedAt': datetime.fromisoformat(date_str).replace(tzinfo=timezone.utc),
        }


class TestRunAll:
    """Test that run_all calls each sub-job and swallows errors independently."""

    def test_runs_all_four_jobs(self):
        with (
            patch('app.scheduler.run_quality_scoring') as mock_quality,
            patch('app.scheduler.run_collage_generation') as mock_collage,
            patch('app.scheduler.run_video_generation') as mock_video,
            patch('app.scheduler.notify.run_memory_notification') as mock_notify,
        ):
            from app.scheduler import run_all
            run_all()

        mock_quality.assert_called_once()
        mock_collage.assert_called_once()
        mock_video.assert_called_once()
        mock_notify.assert_called_once()

    def test_continues_after_quality_error(self):
        with (
            patch('app.scheduler.run_quality_scoring', side_effect=RuntimeError('db error')),
            patch('app.scheduler.run_collage_generation') as mock_collage,
            patch('app.scheduler.run_video_generation') as mock_video,
            patch('app.scheduler.notify.run_memory_notification') as mock_notify,
        ):
            from app.scheduler import run_all
            run_all()  # should not raise

        mock_collage.assert_called_once()
        mock_video.assert_called_once()
        mock_notify.assert_called_once()

    def test_continues_after_notify_error(self):
        with (
            patch('app.scheduler.run_quality_scoring'),
            patch('app.scheduler.run_collage_generation'),
            patch('app.scheduler.run_video_generation'),
            patch('app.scheduler.notify.run_memory_notification', side_effect=ConnectionError('ntfy down')),
        ):
            from app.scheduler import run_all
            run_all()  # should not raise


class TestRunMemoryNotification:
    def test_no_op_when_ntfy_url_blank(self):
        with (
            patch('app.notify.settings') as mock_settings,
            patch('app.notify.db') as mock_db,
            patch('app.notify.httpx') as mock_httpx,
        ):
            mock_settings.ntfy_url = ''
            from app.notify import run_memory_notification
            run_memory_notification()

        mock_httpx.post.assert_not_called()

    def test_no_op_when_no_memories_today(self):
        with (
            patch('app.notify.settings') as mock_settings,
            patch('app.notify._count_todays_memories', return_value=0),
            patch('app.notify.httpx') as mock_httpx,
        ):
            mock_settings.ntfy_url = 'https://ntfy.sh/test'
            from app.notify import run_memory_notification
            run_memory_notification()

        mock_httpx.post.assert_not_called()

    def test_sends_notification_when_memories_exist(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.raise_for_status.return_value = None

        with (
            patch('app.notify.settings') as mock_settings,
            patch('app.notify._count_todays_memories', return_value=3),
            patch('app.notify.httpx') as mock_httpx,
        ):
            mock_settings.ntfy_url = 'https://ntfy.sh/my-topic'
            mock_httpx.post.return_value = mock_resp
            from app.notify import run_memory_notification
            run_memory_notification()

        mock_httpx.post.assert_called_once()
        args, kwargs = mock_httpx.post.call_args
        assert args[0] == 'https://ntfy.sh/my-topic'
        assert b'3 memories' in kwargs['content']

    def test_singular_message_for_one_memory(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.raise_for_status.return_value = None

        with (
            patch('app.notify.settings') as mock_settings,
            patch('app.notify._count_todays_memories', return_value=1),
            patch('app.notify.httpx') as mock_httpx,
        ):
            mock_settings.ntfy_url = 'https://ntfy.sh/my-topic'
            mock_httpx.post.return_value = mock_resp
            from app.notify import run_memory_notification
            run_memory_notification()

        args, kwargs = mock_httpx.post.call_args
        assert b'1 new memory' in kwargs['content']
        assert b'memories' not in kwargs['content']
