"""
Optional Ollama-powered title generation for memory cards.
Falls back to a template-based title if Ollama is unavailable.
"""
import logging

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

_TIMEOUT = httpx.Timeout(30.0, connect=5.0)


def _fallback_title(memory_type: str, data: dict) -> str:
    if memory_type == 'then_and_now':
        name = data.get('personName', 'Someone')
        then = data.get('thenYear', '')
        now = data.get('nowYear', '')
        return f'{name}: Then ({then}) & Now ({now})'
    if memory_type == 'trip':
        loc = data.get('locationLabel', 'a trip')
        year = data.get('startYear', '')
        return f'Your trip to {loc}{f" ({year})" if year else ""}'
    if memory_type == 'year_highlight':
        year = data.get('year', 'the year')
        return f'The best of {year}'
    if memory_type == 'collage':
        loc = data.get('locationLabel')
        year = data.get('year')
        if loc:
            return f'Memories from {loc}'
        if year:
            return f'{year} highlights'
        return 'A collage of memories'
    if memory_type == 'video_highlight':
        loc = data.get('locationLabel')
        year = data.get('year')
        if loc:
            return f'Your {loc} adventure'
        if year:
            return f'{year} in motion'
        return 'Your highlight reel'
    return 'A memory'


def generate_title(memory_type: str, data: dict) -> str:
    """Generate a title string; always returns something (never raises)."""
    if not settings.ollama_enabled:
        return _fallback_title(memory_type, data)

    prompt = _build_prompt(memory_type, data)
    if not prompt:
        return _fallback_title(memory_type, data)

    try:
        resp = httpx.post(
            f'{settings.ollama_url}/api/generate',
            json={'model': settings.ollama_model, 'prompt': prompt, 'stream': False, 'options': {'num_predict': 20}},
            timeout=_TIMEOUT,
        )
        resp.raise_for_status()
        title = resp.json().get('response', '').strip().strip('"').strip("'")
        if title and len(title) < 80:
            return title
    except Exception as exc:
        logger.debug('Ollama title generation failed (%s), using fallback', exc)

    return _fallback_title(memory_type, data)


def _build_prompt(memory_type: str, data: dict) -> str | None:
    if memory_type == 'then_and_now':
        name = data.get('personName', 'someone')
        then = data.get('thenYear', '')
        now = data.get('nowYear', '')
        return (
            f'Write a short, warm, 5-10 word title for a photo comparison showing '
            f'{name} in {then} vs {now}. Output only the title, no quotes.'
        )
    if memory_type == 'trip':
        loc = data.get('locationLabel', 'a place')
        year = data.get('startYear', '')
        return (
            f'Write a short, evocative 5-8 word title for a travel memory from '
            f'{loc}{f" in {year}" if year else ""}. Output only the title, no quotes.'
        )
    if memory_type == 'year_highlight':
        year = data.get('year', 'the year')
        return (
            f'Write a short, nostalgic 4-7 word title for a photo highlight reel '
            f'from {year}. Output only the title, no quotes.'
        )
    return None
