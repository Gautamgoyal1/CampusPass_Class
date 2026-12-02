import json

import joblib
import pytest
from fastapi.testclient import TestClient
from sklearn.metrics import roc_auc_score

import main
from data import FEATURES, make_data
from drift_check import drift_report

GOOD = dict(cgpa=8.2, internships=2, projects=4, coding_score=75)
STRONG = dict(cgpa=9.5, internships=3, projects=6, coding_score=90)
WEAK = dict(cgpa=5, internships=0, projects=0, coding_score=20)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, 'LOG_FILE', tmp_path / 'predictions.jsonl')
    monkeypatch.setattr(main, 'ACTIVE_VERSION', 'v1')
    monkeypatch.setattr(main, 'SHADOW_VERSION', '')
    with TestClient(main.app) as client:
        yield client


def test_health(client):
    response = client.get('/health')
    assert response.status_code == 200
    assert response.json() == {'status': 'ok', 'model_version': 'v1'}


def test_model_info(client):
    info = client.get('/model-info').json()
    assert info['features'] == FEATURES
    assert info['shadow_version'] is None
    assert 'baseline' not in info


def test_predict_returns_valid_probability(client):
    response = client.post('/predict', json=GOOD)
    assert response.status_code == 200
    body = response.json()
    assert 0 <= body['placed_probability'] <= 1
    assert body['label'] in ('likely', 'unlikely')
    assert body['model_version'] == 'v1'


@pytest.mark.parametrize('field,value', [
    ('cgpa', 15), ('cgpa', -1), ('cgpa', 'high'), ('internships', 2.5),
    ('internships', -1), ('projects', 21), ('coding_score', 101),
])
def test_invalid_input_is_rejected(client, field, value):
    assert client.post('/predict', json={**GOOD, field: value}).status_code == 422


def test_missing_field_is_rejected(client):
    assert client.post('/predict', json={k: v for k, v in GOOD.items() if k != 'projects'}).status_code == 422


def test_strong_student_beats_weak_student(client):
    strong = client.post('/predict', json=STRONG).json()
    weak = client.post('/predict', json=WEAK).json()
    assert strong['placed_probability'] > weak['placed_probability']


def test_batch_matches_single_predictions_and_logs_every_row(client):
    batch = client.post('/predict/batch', json={'students': [STRONG, WEAK]})
    assert batch.status_code == 200
    assert batch.json()['count'] == 2
    lines = main.LOG_FILE.read_text().splitlines()
    assert len(lines) == 2
    assert json.loads(lines[0])['inputs'] == STRONG
    for student, prediction in zip([STRONG, WEAK], batch.json()['predictions']):
        assert prediction == client.post('/predict', json=student).json()


@pytest.mark.parametrize('students', [[], [GOOD] * 1001])
def test_invalid_batch_size_is_rejected(client, students):
    assert client.post('/predict/batch', json={'students': students}).status_code == 422
    assert not main.LOG_FILE.exists()


def test_prediction_is_logged_without_identity(client):
    client.post('/predict', json={**GOOD, 'email': 'private@example.com'})
    record = json.loads(main.LOG_FILE.read_text())
    assert record['inputs'] == GOOD
    assert 'probability' in record and 'latency_ms' in record
    assert 'private@example.com' not in main.LOG_FILE.read_text()


@pytest.mark.parametrize('version', ['v1', 'v2'])
def test_saved_model_meets_quality_bar(version):
    folder = main.MODELS_DIR / version
    meta = json.loads((folder / 'meta.json').read_text())
    assert meta['metrics']['roc_auc'] >= 0.7
    # Evaluate the artifact too, so stale metadata cannot bypass the quality gate.
    X, y = make_data(5000, seed=12345)
    assert roc_auc_score(y, joblib.load(folder / 'model.joblib').predict_proba(X)[:, 1]) >= 0.7


def test_v2_can_be_promoted_and_v1_restored(tmp_path, monkeypatch):
    monkeypatch.setattr(main, 'LOG_FILE', tmp_path / 'predictions.jsonl')
    monkeypatch.setattr(main, 'SHADOW_VERSION', '')
    for version in ('v2', 'v1'):
        monkeypatch.setattr(main, 'ACTIVE_VERSION', version)
        with TestClient(main.app) as client:
            assert client.post('/predict', json=GOOD).json()['model_version'] == version


def test_shadow_is_logged_but_live_response_is_unchanged(tmp_path, monkeypatch):
    monkeypatch.setattr(main, 'LOG_FILE', tmp_path / 'predictions.jsonl')
    monkeypatch.setattr(main, 'ACTIVE_VERSION', 'v1')
    monkeypatch.setattr(main, 'SHADOW_VERSION', 'v2')
    with TestClient(main.app) as client:
        live = client.post('/predict', json=GOOD).json()
        record = json.loads(main.LOG_FILE.read_text())
        assert live['model_version'] == 'v1'
        assert live['placed_probability'] == record['probability']
        assert record['shadow']['version'] == 'v2'
        assert client.get('/model-info').json()['shadow_version'] == 'v2'


def test_broken_shadow_does_not_break_live_requests(client):
    class BrokenModel:
        def predict_proba(self, rows):
            raise RuntimeError('shadow failure')
    main.state['shadow_model'] = BrokenModel()
    assert client.post('/predict', json=GOOD).status_code == 200
    assert 'shadow' not in json.loads(main.LOG_FILE.read_text())


def test_missing_shadow_does_not_prevent_startup(tmp_path, monkeypatch):
    monkeypatch.setattr(main, 'LOG_FILE', tmp_path / 'predictions.jsonl')
    monkeypatch.setattr(main, 'ACTIVE_VERSION', 'v1')
    monkeypatch.setattr(main, 'SHADOW_VERSION', 'missing')
    with TestClient(main.app) as client:
        assert client.post('/predict', json=GOOD).status_code == 200


def test_normal_traffic_is_stable_and_changed_traffic_alerts():
    meta = json.loads((main.MODELS_DIR / 'v1' / 'meta.json').read_text())
    reports = []
    for drift, seed in [(False, 7), (True, 8)]:
        X, _ = make_data(100, seed=seed, drift=drift)
        records = [{'inputs': dict(zip(FEATURES, row))} for row in X]
        reports.append(drift_report(records, meta['baseline']))
    assert all(row['status'] == 'stable' for row in reports[0])
    assert next(row for row in reports[1] if row['feature'] == 'coding_score')['status'] == 'ALERT'


def test_browser_origin_is_allowed(client):
    response = client.options('/predict', headers={
        'Origin': 'http://localhost:5173', 'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
    })
    assert response.status_code == 200
    assert response.headers['access-control-allow-origin'] == 'http://localhost:5173'


def test_unknown_browser_origin_is_not_allowed(client):
    response = client.options('/predict', headers={
        'Origin': 'https://untrusted.example', 'Access-Control-Request-Method': 'POST',
    })
    assert response.status_code == 400
    assert 'access-control-allow-origin' not in response.headers


def test_prediction_exposes_request_timing(client):
    response = client.post('/predict', json=GOOD)
    assert response.status_code == 200
    assert response.headers['server-timing'].startswith('app;dur=')


def test_prediction_log_failure_is_actionable(client, monkeypatch):
    def unavailable(*args):
        raise OSError('disk unavailable')
    monkeypatch.setattr(main, 'log_predictions', unavailable)
    response = client.post('/predict', json=GOOD)
    assert response.status_code == 503
    assert 'temporarily unavailable' in response.json()['detail']
