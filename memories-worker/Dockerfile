FROM python:3.12-alpine

RUN apk add --no-cache \
    ffmpeg \
    postgresql-libs \
    libpq-dev \
    gcc \
    musl-dev

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY music/ ./music/

ENV PYTHONUNBUFFERED=1

EXPOSE 8765

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8765"]
