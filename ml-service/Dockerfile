FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN python train.py
ENV PYTHONUNBUFFERED=1 MODEL_VERSION=v1 PREDICTION_LOG=/tmp/predictions.jsonl
EXPOSE 8000
USER nobody
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
