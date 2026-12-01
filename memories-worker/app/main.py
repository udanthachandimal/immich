"""
Immich Memories Worker — FastAPI application.

Endpoints:
  GET  /health        — liveness probe
  GET  /api/status    — reports counts + last-run timestamps
  POST /api/run/quality      — trigger quality scoring immediately
  POST /api/run/collages     — trigger collage generation immediately
  POST /api/run/videos       — trigger video generation immediately
  POST /api/run/all          — trigger full nightly run immediately

Scheduled via APScheduler to run nightly at settings.schedule_hour:schedule_minute.
"""
import logging
import threading
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.responses import JSONResponse

from app.config import settings
from app.scheduler import run_all, run_collage_generation, run_quality_scoring, run_video_generation

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s %(levelname)-8s %(name)s %(message)s',
    datefmt='%Y-%m-%dT%H:%M:%S',
)
logger = logging.getLogger(__name__)

_lock = threading.Lock()
_last_run: dict[str, str] = {}
_running = False


def _run_with_lock(fn, label: str):
    global _running
    if not _lock.acquire(blocking=False):
        logger.info('%s skipped — another run in progress', label)
        return
    _running = True
    try:
        fn()
        _last_run[label] = datetime.now(timezone.utc).isoformat()
    finally:
        _running = False
        _lock.release()


@asynccontextmanager
async def lifespan(app: FastAPI):
    scheduler = BackgroundScheduler()
    scheduler.add_job(
        lambda: _run_with_lock(run_all, 'nightly'),
        'cron',
        hour=settings.schedule_hour,
        minute=settings.schedule_minute,
        id='nightly_run',
    )
    scheduler.start()
    logger.info(
        'Scheduler started — nightly run at %02d:%02d',
        settings.schedule_hour,
        settings.schedule_minute,
    )
    yield
    scheduler.shutdown(wait=False)


app = FastAPI(title='Immich Memories Worker', version='1.0.0', lifespan=lifespan)


@app.get('/health')
def health():
    return {'status': 'ok', 'running': _running}


@app.get('/api/status')
def status():
    from app import db
    try:
        unscored = len(db.get_unscored_asset_ids(limit=1))  # just 1 to check
        return {
            'running': _running,
            'has_unscored_assets': unscored > 0,
            'last_runs': _last_run,
            'schedule': f'{settings.schedule_hour:02d}:{settings.schedule_minute:02d} UTC',
        }
    except Exception as exc:
        return JSONResponse({'error': str(exc)}, status_code=500)


@app.post('/api/run/quality')
def trigger_quality(background_tasks: BackgroundTasks):
    if _running:
        raise HTTPException(409, 'A run is already in progress')
    background_tasks.add_task(_run_with_lock, run_quality_scoring, 'quality')
    return {'queued': True}


@app.post('/api/run/collages')
def trigger_collages(background_tasks: BackgroundTasks):
    if _running:
        raise HTTPException(409, 'A run is already in progress')
    background_tasks.add_task(_run_with_lock, run_collage_generation, 'collages')
    return {'queued': True}


@app.post('/api/run/videos')
def trigger_videos(background_tasks: BackgroundTasks):
    if _running:
        raise HTTPException(409, 'A run is already in progress')
    background_tasks.add_task(_run_with_lock, run_video_generation, 'videos')
    return {'queued': True}


@app.post('/api/run/all')
def trigger_all(background_tasks: BackgroundTasks):
    if _running:
        raise HTTPException(409, 'A run is already in progress')
    background_tasks.add_task(_run_with_lock, run_all, 'nightly')
    return {'queued': True}
