from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file='.env', env_file_encoding='utf-8', extra='ignore')

    database_url: str
    immich_api_url: str = 'http://immich-server:2283'
    immich_api_key: str = ''
    ollama_url: str = 'http://host.docker.internal:11434'
    ollama_model: str = 'llama3.2:3b'
    ollama_enabled: bool = True

    # Quality scoring thresholds
    min_resolution_px: int = 800
    blur_threshold: float = 50.0

    # Collage settings
    collage_cols: int = 3
    collage_cell_px: int = 480
    collage_gap_px: int = 8
    collage_bg_color: str = '#1a1a1a'

    # Video settings
    video_fps: int = 1
    video_slide_duration: int = 4
    video_transition_frames: int = 15
    video_crf: int = 23

    # ntfy push notifications (optional — leave blank to disable)
    ntfy_url: str = ''

    # Nightly scheduler (24h cron)
    schedule_hour: int = 2
    schedule_minute: int = 30


settings = Settings()
