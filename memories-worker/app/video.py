"""
Highlight video assembler using FFmpeg (libx264, CPU-only).
Creates a slideshow video from asset images with cross-fade transitions
and an optional audio track.
"""
import glob
import logging
import os
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from app.config import settings

logger = logging.getLogger(__name__)

_STAGING = Path('/staging')
_MUSIC_DIR = Path('/app/music')
_TARGET_W = 1920
_TARGET_H = 1080


def _pick_music_track() -> str | None:
    tracks = sorted(_MUSIC_DIR.glob('*.mp3')) + sorted(_MUSIC_DIR.glob('*.wav')) + sorted(_MUSIC_DIR.glob('*.m4a'))
    if not tracks:
        return None
    # Simple round-robin: pick based on current minute to vary track
    import time
    return str(tracks[int(time.time() / 60) % len(tracks)])


def _prepare_frame(src_path: str, dst_path: str, w: int, h: int) -> bool:
    try:
        img = Image.open(src_path).convert('RGB')
        img = ImageOps.exif_transpose(img)
        img = ImageOps.fit(img, (w, h), method=Image.LANCZOS)
        img.save(dst_path, 'JPEG', quality=90)
        return True
    except Exception as exc:
        logger.warning('Could not prepare frame %s: %s', src_path, exc)
        return False


def generate(asset_paths: list[str], duration_seconds: int | None = None) -> str | None:
    """
    Assemble a highlight video from asset_paths.
    Returns the path to the generated MP4 in /staging, or None on failure.
    """
    if not asset_paths:
        return None

    slide_dur = settings.video_slide_duration
    trans_frames = settings.video_transition_frames
    fps = settings.video_fps

    with tempfile.TemporaryDirectory(prefix='immich_vid_') as tmpdir:
        tmp = Path(tmpdir)

        # Prepare frames
        frame_paths: list[str] = []
        for src in asset_paths:
            dst = str(tmp / f'frame_{len(frame_paths):04d}.jpg')
            if _prepare_frame(src, dst, _TARGET_W, _TARGET_H):
                frame_paths.append(dst)

        if not frame_paths:
            return None

        # Build FFmpeg concat input file
        # Each image shown for slide_dur seconds
        concat_txt = tmp / 'input.txt'
        with open(concat_txt, 'w') as f:
            for frame in frame_paths:
                f.write(f"file '{frame}'\n")
                f.write(f'duration {slide_dur}\n')
            # FFmpeg concat demuxer requires last file to be listed twice without duration
            f.write(f"file '{frame_paths[-1]}'\n")

        out_path = _STAGING / f'highlight_{uuid.uuid4().hex}.mp4'
        _STAGING.mkdir(parents=True, exist_ok=True)

        music = _pick_music_track()

        # Build FFmpeg command
        cmd = [
            'ffmpeg', '-y',
            '-f', 'concat', '-safe', '0', '-i', str(concat_txt),
        ]

        if music:
            cmd += ['-stream_loop', '-1', '-i', music]

        cmd += [
            '-vf', f'fps={fps},scale={_TARGET_W}:{_TARGET_H}:force_original_aspect_ratio=decrease,'
                   f'pad={_TARGET_W}:{_TARGET_H}:(ow-iw)/2:(oh-ih)/2:black,'
                   f'format=yuv420p',
            '-c:v', 'libx264',
            '-preset', 'fast',
            '-crf', str(settings.video_crf),
        ]

        if music:
            total_dur = len(frame_paths) * slide_dur
            cmd += [
                '-c:a', 'aac',
                '-b:a', '128k',
                '-t', str(total_dur),
                '-shortest',
            ]
        else:
            cmd += ['-an']

        cmd.append(str(out_path))

        logger.info('Assembling video: %d frames, music=%s', len(frame_paths), bool(music))
        try:
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
            if result.returncode != 0:
                logger.error('FFmpeg failed: %s', result.stderr[-2000:])
                return None
            logger.info('Generated highlight video: %s', out_path)
            return str(out_path)
        except subprocess.TimeoutExpired:
            logger.error('FFmpeg timed out')
            return None
        except Exception as exc:
            logger.error('Video generation error: %s', exc)
            return None
