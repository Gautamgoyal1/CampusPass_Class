# CampusConnect

The student portal is branded **CampusPass**. The service names and API contracts
retain their existing CampusConnect names for deployment compatibility.

React events app, Express/PostgreSQL API, and the Day 9 FastAPI placement predictor.
The predictor uses synthetic data for teaching only. Never use it for real decisions about people.

## Run the ML service locally (PowerShell)

```powershell
cd ml-service
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.venv\Scripts\python.exe train.py
.venv\Scripts\python.exe -m pytest --basetemp=.pytest_cache/test-tmp
.venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

No virtual environment activation is required. Open http://localhost:8000/docs for the
interactive API. Endpoints: `GET /health`, `GET /model-info`, `POST /predict`,
`POST /predict/batch` (1–1,000 students). Single requests use this JSON body:

```json
{"cgpa": 8.2, "internships": 2, "projects": 4, "coding_score": 75}
```

Batch requests wrap a list of these objects in `{"students": [...]}`.
Invalid input returns 422. Each prediction logs inputs, probability, model version,
UTC time and inference latency to `predictions.jsonl`; names and emails are excluded.
Batch latency records the entire model call, not latency per student.

In another terminal, start the frontend:

```powershell
cd campusconnect
Copy-Item .env.example .env.local
npm.cmd ci
npm.cmd run dev
```

Open http://localhost:5173/predict. This page only needs the ML service; the events and
login pages also need the Express API and PostgreSQL. Optional frontend variables
are documented in `campusconnect/.env.example`; Vite reads them at build time.

## Run all four services with Docker

From the repository root:

```powershell
docker compose up --build -d
docker compose ps
```

Open http://localhost:8080/predict. The Express API is at http://localhost:3002 and
the ML docs are at http://localhost:8000/docs. PostgreSQL initializes the schema and
seed data only on its first run and stores data in the `postgres-data` volume.
Seeded students have no passwords; register an account to sign in.
The credentials and JWT default in Compose are for local classroom use only.
Set `JWT_SECRET` for your own environment.

The ML image trains both artifacts during build, so training and serving use the
same installed libraries. Models and local virtual environments are ignored by Git.
Dependency files specify compatible ranges; resolve and pin a target-specific lock
before using this beyond the classroom. Only load trusted joblib artifacts.

## Shadow mode, comparison and drift

Stop any locally running ML server first. From `ml-service`:

```powershell
$env:MODEL_VERSION = 'v1'
$env:SHADOW_VERSION = 'v2'
.venv\Scripts\python.exe -m uvicorn main:app --port 8000
```

In another terminal in `ml-service`:

```powershell
.venv\Scripts\python.exe simulate_traffic.py normal 100
.venv\Scripts\python.exe compare_shadow.py
.venv\Scripts\python.exe drift_check.py predictions.jsonl v1
.venv\Scripts\python.exe simulate_traffic.py drift 100
.venv\Scripts\python.exe drift_check.py predictions.jsonl v1
.venv\Scripts\python.exe compare_batch.py
```

The drift check uses the last 100 records for the selected live version; supply a
third argument to change the window (minimum 30). Normal demo traffic should be
stable; changed traffic should trigger alerts. PSI detects changed input distributions,
not accuracy loss. Evaluate real labeled outcomes before deciding to replace a model.
Shadow reports group records by live/shadow version pair; agreement does not establish quality.
`ML_URL` selects another server for the traffic/batch scripts.

To promote or roll back locally, stop the server, change `MODEL_VERSION` to `v2` or
`v1`, clear `SHADOW_VERSION` with `Remove-Item Env:SHADOW_VERSION -ErrorAction SilentlyContinue`,
then restart. For Compose, set the same environment variables at the repository root
and run `docker compose up -d ml` to recreate the ML container.
Inspect logs with `docker compose logs -f ml`. Prediction JSONL is inside the container
at `/tmp/predictions.jsonl` and is lost when that container is recreated. Copy it before
recreation with `docker compose cp ml:/tmp/predictions.jsonl ./ml-service/docker-predictions.jsonl`.
One serving process writes each log; Kubernetes replicas each have their own log.

## Optional Kubernetes classroom demo

`ml-service/k8s/ml.yaml` includes a three-replica Deployment, readiness/liveness probes,
resource limits and a Service. It expects a locally built `ml-service:v1` image loaded
into the cluster (`imagePullPolicy: Never`). Apply/scale/rollback commands from the
handout are for the instructor demo; no cluster is created by this project.

## Performance and interface review

The redesign uses a shared navigation, forms, buttons, notices and empty/loading
states. A neutral slate palette, navy actions, visible keyboard focus and responsive
layouts replace the previous card styles. Green and red indicate confirmed actions
and errors. The student dashboard lives in the homepage's **My registrations** view;
administrators retain event creation and deletion. The prediction disclaimer is retained.

Application changes:

- Directory and personal RSVP reads no longer run sequentially. Public events can
  load while the saved session is being verified. Requests in React Strict Mode
  share in-flight reads; navigation reuses a short-lived public directory cache.
- A successful RSVP/cancellation updates the shared directory and membership state
  from the existing mutation response. It sends **one HTTP request**, replacing
  the previous mutation plus two subsequent reads. Pending controls disable
  synchronously, and failed actions roll back and reconcile with the server.
- Late directory responses preserve newer reservations, creations and deletions.
  Personal data is scoped to the current user and cache entries are cleared on
  authentication changes. Transient session failures no longer silently erase tokens.
- Search, categories and the personal registration view filter locally. Unrelated
  routes do not load the event directory. Public reads omit unnecessary Authorization
  headers, avoiding an extra CORS preflight on those requests.
- All requests have a 75-second upper bound to allow an idle service to start.
  Loading feedback appears immediately; a slower-request message appears after
  eight seconds. These timers do not delay requests or trigger keep-alive traffic.
  Writes are never retried automatically. Uncertain creation/registration outcomes
  direct users to check the result before submitting again.
- Create, update and cancellation responses now need one database statement each
  instead of two. Reserving a seat uses a transaction and per-event row lock to
  prevent overbooking. This costs four database round trips rather than the previous
  unsafe three, but the complete successful UI flow drops from five database
  statements across three HTTP requests to four across one request.
- The existing PostgreSQL pool now has explicit connection/query limits, idle
  connection error handling and graceful server shutdown. `Server-Timing` headers
  and structured request logs distinguish application work from database waits.
  FastAPI prediction timing is measured in the endpoint to avoid middleware overhead.
- Secondary pages load on demand. No UI library, icon library, external font,
  polling, artificial latency, React.memo or broad useMemo caching was added.

Measurements from this development machine (not a hosted load test):

| Measurement | Before | After / interpretation |
| --- | --- | --- |
| Successful RSVP HTTP requests | 3 sequential | 1; browser test confirms no follow-up reads |
| RSVP visual feedback | After mutation and both reads | 24.7 ms in one browser fixture run; backend response intentionally held pending |
| Database SELECT 1 | First 657.15 ms; warm 81.13–81.49 ms | Network/connection cost is material; no claim that UI changes eliminate it |
| Events SQL execution, 6 events | 0.089 ms (planning 0.106 ms) | No evidence that list-query execution is the present bottleneck |
| Local ML warm median, 50 requests | 2.83 ms | 2.77 ms; effectively unchanged |
| Local ML p95, same run | 4.31 ms | 5.62 ms; no inference speedup claim |
| Initial JS, Vite output including shared chunk | 270.59 kB / gzip 85.39 kB | About 278.7 kB / gzip 89.2 kB; slightly larger shared application, secondary pages deferred |

ML timings used the original committed implementation and the revised implementation
in the same Python process, five warm-ups and 50 measured requests each, with one
OpenBLAS thread. They include TestClient, prediction and logging overhead. The
single browser feedback measurement includes two animation frames; it is not a p95.
Production traffic, geographic latency and an actual hosting cold start were not measured.

Re-run the read-only database diagnostic from `campusconnect-api`:

```powershell
node --env-file=.env scripts/benchmark-db.js
```

## Vercel, Render and Neon configuration

Existing environment variable names and Docker service definitions are preserved.
Frontend URLs are configured explicitly; application source does not fall back to
a hardcoded localhost address. For local development, copy the supplied frontend
example to `.env.local`. Do not put secrets in Vite variables.

| Service | Root | Build | Start / output |
| --- | --- | --- | --- |
| Vercel frontend | `campusconnect` | `npm ci && npm run build` | `dist` |
| Render Express | `campusconnect-api` | `npm ci` | `npm start` |
| Render FastAPI (Python 3.12) | `ml-service` | `pip install -r requirements.txt && python train.py` | `uvicorn main:app --host 0.0.0.0 --port $PORT` |

- Vercel: keep `VITE_API_URL` and `VITE_ML_URL` set to the public HTTPS Render URLs,
  without trailing slashes. Rebuild after changing them. `campusconnect/vercel.json`
  supplies the SPA fallback for direct links and page refreshes.
- Render API: retain `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production` and Render's
  assigned `PORT`. Set `CORS_ORIGINS` to your exact frontend origin(s), comma-separated,
  with no paths or trailing slashes. Leaving it unset preserves the previous permissive
  API CORS behavior and prints a startup warning; configure it before public use.
- Render ML: keep `MODEL_VERSION`, optional `SHADOW_VERSION`, `PREDICTION_LOG` and
  `CORS_ORIGINS`. Include the exact Vercel production/preview origins you intend to
  allow. Do not allow all `*.vercel.app`. Its Docker command now respects `$PORT`
  while retaining port 8000 as the Docker Compose default.
- Neon: use the dashboard's pooled URL for the API and retain its TLS connection
  settings. `DB_POOL_MAX` is optional, defaults to 10 per API instance. Keep the API
  and database geographically close. Do not disable TLS certificate validation.
- For an existing database, apply **only** `db/migrate-performance.sql` using your
  SQL tool or `node db/run.js db/migrate-performance.sql` with DATABASE_URL set.
  It adds an index for per-event RSVP counts. It is not applied automatically.
  **Never run `db/schema.sql` on an existing deployment**: it drops tables. Fresh
  Docker databases receive the index through their normal initial schema setup.
- The API has a database-aware `/health` endpoint. Configure Render's health check
  to use `/health`; the ML service already provides `/health`.

Render free web services can spin down when idle and take around a minute to start
again. Neon can suspend compute and adds connection/network latency when waking.
These platform costs remain even after application optimizations. The app waits with
clear feedback and a bounded timeout, without scheduled keep-alive requests.
See [Render free services](https://render.com/docs/free),
[Neon scale to zero](https://neon.com/docs/introduction/scale-to-zero), and
[Neon connection pooling](https://neon.com/docs/connect/connection-pooling).
Prediction JSONL remains ephemeral without a persistent disk or external log storage.

## Validation and local review

From `campusconnect`, run `npm.cmd test`, `npm.cmd run lint` and `npm.cmd run build`.
From `campusconnect-api`, run `npm.cmd test`. The default backend suite verifies HTTP
contracts, authorization, validation and database-failure handling without contacting
a live database. Its PostgreSQL integration test is skipped unless `TEST_DATABASE_URL`
is explicitly set to a database in which you permit a disposable test schema.

The integration test creates a randomly named `campuspass_test_*` schema, qualifies
all table names to it, tests registration/login, admin CRUD, duplicate registration,
two concurrent last-seat RSVPs, personal RSVPs and cancellation, then drops only that
generated schema. It never runs DROP statements from the teaching schema script.

Completed checks in this review:

- Production build, frontend lint, four frontend regression tests and the backend
  HTTP contract test passed.
- The real PostgreSQL integration test passed in an isolated schema using the
  configured connection. That schema was removed afterwards; application tables
  and existing records were not modified.
- The ML suite passes, including timing headers, CORS rejection and log-storage
  failure handling. The installed Starlette emits a non-failing httpx deprecation warning.
- Headless Edge with local API fixtures verified registration, login/logout, direct
  event links, search/category controls, personal registrations, immediate optimistic
  feedback, duplicate prevention, failure rollback, cancellation, prediction validation,
  admin create/delete and keyboard focus. No browser runtime exceptions were recorded.
  Horizontal overflow checks passed at 320, 390, 480, 768, 1024 and 1440 pixels.
- Browser checks used fixture APIs; the real backend database integration and real
  FastAPI tests were run separately. The deployed URLs were not supplied, so the
  live Vercel/Render CORS configuration and hosted end-to-end flow remain unverified.
- Docker Compose configuration is checked, but container builds and startup cannot
  be verified while the local Docker engine is stopped.

Primary file groups and purposes:

| Files | Purpose |
| --- | --- |
| `src/App.jsx`, `src/main.jsx`, `src/index.css`, `index.html`, `public/favicon.svg` | Shared shell, responsive visual system, accessible navigation, CampusPass branding and route loading |
| `src/pages/*`, `src/components/*` | Redesigned screens, shared forms/feedback, pending controls and registration view |
| `src/api.js`, `src/lib/*`, `src/EventsProvider.jsx` | HTTP errors/timeouts, request sharing, safe optimistic updates and stale-response reconciliation |
| `src/AuthContext.jsx`, `src/contexts.js`, `src/hooks/*` | Session lifecycle, guarded submissions and reusable context access |
| `campusconnect/vercel.json` | Vercel direct-link fallback |
| `campusconnect-api/app.js`, `server.js`, `routes/*`, `db/pool.js` | Testable API, timing, CORS, efficient mutations, atomic reservations and bounded pooling |
| `campusconnect-api/db/migrate-performance.sql`, `db/schema.sql`, `db/run.js` | RSVP index and nonzero SQL failure exit status |
| `ml-service/main.py`, `ml-service/Dockerfile` | Prediction diagnostics, storage errors, CORS response headers and Render port compatibility |
| `tests/*`, backend tests, package scripts, backend `.env.example`, this README | Regression tests, reproducible checks and deployment instructions |

No changes were committed, pushed or deployed as part of this review.
