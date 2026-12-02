"""CampusConnect classroom placement predictor."""
import json
import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

import joblib
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from data import FEATURES

MODELS_DIR = Path(__file__).parent / 'models'
ACTIVE_VERSION = os.getenv('MODEL_VERSION', 'v1')
SHADOW_VERSION = os.getenv('SHADOW_VERSION', '')
LOG_FILE = Path(os.getenv('PREDICTION_LOG', 'predictions.jsonl'))
CORS_ORIGINS = [o.strip() for o in os.getenv(
    'CORS_ORIGINS', 'http://localhost:5173,http://localhost:8080'
).split(',') if o.strip()]
state = {}
log_lock = threading.Lock()
logger = logging.getLogger(__name__)


def load_model(version):
    if version not in ('v1', 'v2'):
        raise RuntimeError(f'Unknown model version: {version}. Choose v1 or v2.')
    folder = MODELS_DIR / version
    if not (folder / 'model.joblib').exists():
        raise RuntimeError(f'Model not found: {folder}. Run python train.py first.')
    meta = json.loads((folder / 'meta.json').read_text(encoding='utf-8'))
    return joblib.load(folder / 'model.joblib'), meta


@asynccontextmanager
async def lifespan(app):
    state.clear()
    state['model'], state['meta'] = load_model(ACTIVE_VERSION)
    if SHADOW_VERSION and SHADOW_VERSION != ACTIVE_VERSION:
        try:
            state['shadow_model'], state['shadow_meta'] = load_model(SHADOW_VERSION)
        except Exception:
            logger.exception('Shadow model could not load; live serving continues')
    try:
        yield
    finally:
        state.clear()


app = FastAPI(title='CampusConnect Placement Predictor', version='1.0', lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS,
                   allow_methods=['GET', 'POST'], allow_headers=['*'],
                   expose_headers=['Server-Timing'], max_age=600)


@app.exception_handler(OSError)
async def storage_error(request: Request, error: OSError):
    logger.error('Prediction log unavailable: %s', type(error).__name__)
    return JSONResponse(status_code=503, content={'detail': 'The prediction service is temporarily unavailable. Please try again.'})


class StudentFeatures(BaseModel):
    cgpa: float = Field(ge=0, le=10, allow_inf_nan=False)
    internships: int = Field(ge=0, le=10)
    projects: int = Field(ge=0, le=20)
    coding_score: float = Field(ge=0, le=100, allow_inf_nan=False)
    model_config = {'json_schema_extra': {'examples': [
        {'cgpa': 8.2, 'internships': 2, 'projects': 4, 'coding_score': 75}
    ]}}


class Prediction(BaseModel):
    placed_probability: float
    label: str
    model_version: str


class BatchRequest(BaseModel):
    students: list[StudentFeatures] = Field(min_length=1, max_length=1000)


class BatchPrediction(BaseModel):
    model_version: str
    count: int
    predictions: list[Prediction]


def to_row(student):
    return [getattr(student, name) for name in FEATURES]


def label_for(prob):
    return 'likely' if prob >= 0.5 else 'unlikely'


def score(rows):
    started = time.perf_counter()
    probs = state['model'].predict_proba(rows)[:, 1]
    latency_ms = (time.perf_counter() - started) * 1000
    shadow_probs = None
    if 'shadow_model' in state:
        try:
            shadow_probs = state['shadow_model'].predict_proba(rows)[:, 1]
        except Exception:
            logger.exception('Shadow prediction failed; live serving continues')
    return probs, shadow_probs, latency_ms


def log_predictions(rows, probs, shadow_probs, latency_ms):
    now = datetime.now(timezone.utc).isoformat(timespec='milliseconds')
    records = []
    for i, row in enumerate(rows):
        record = {
            'time': now, 'model_version': state['meta']['version'],
            'inputs': dict(zip(FEATURES, row)),
            'probability': round(float(probs[i]), 4), 'latency_ms': round(latency_ms, 2),
        }
        if shadow_probs is not None:
            record['shadow'] = {'version': state['shadow_meta']['version'],
                                'probability': round(float(shadow_probs[i]), 4)}
        records.append(json.dumps(record))
    with log_lock:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with LOG_FILE.open('a', encoding='utf-8') as output:
            output.write('\n'.join(records) + '\n')


def predictions_for(rows):
    probs, shadow_probs, latency = score(rows)
    log_predictions(rows, probs, shadow_probs, latency)
    return [Prediction(placed_probability=round(float(p), 4), label=label_for(p),
                       model_version=state['meta']['version']) for p in probs]


@app.get('/health')
def health():
    return {'status': 'ok', 'model_version': state['meta']['version']}


@app.get('/model-info')
def model_info():
    info = {k: v for k, v in state['meta'].items() if k != 'baseline'}
    info['shadow_version'] = state.get('shadow_meta', {}).get('version')
    return info


@app.post('/predict', response_model=Prediction)
def predict(student: StudentFeatures, response: Response):
    started = time.perf_counter()
    prediction = predictions_for([to_row(student)])[0]
    response.headers['Server-Timing'] = f'app;dur={(time.perf_counter() - started) * 1000:.1f}'
    return prediction


@app.post('/predict/batch', response_model=BatchPrediction)
def predict_batch(request: BatchRequest, response: Response):
    started = time.perf_counter()
    predictions = predictions_for([to_row(s) for s in request.students])
    response.headers['Server-Timing'] = f'app;dur={(time.perf_counter() - started) * 1000:.1f}'
    return BatchPrediction(model_version=state['meta']['version'],
                           count=len(predictions), predictions=predictions)
