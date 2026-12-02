FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 AEGIS_API_HOST=0.0.0.0 AEGIS_API_PORT=8000
WORKDIR /app
COPY requirements.txt ./requirements.txt
RUN pip install -- no-cache-dir -r requirements.txt
COPY api ./api
COPY clients ./clients
COPY core ./core
COPY datasets ./datasets
COPY storage ./storage
COPY schemas ./schemas
COPY migrations ./migrations
COPY alembic.ini ./alembic.ini
RUN useradd -- create-home -- uid 10001 appuser && mkdir -p /app/data && chown -R appuser:appuser /app
USER appuser
EXPOSE 8000
CMD ["python", "-m", "api"]