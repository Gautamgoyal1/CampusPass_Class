import express from 'express';
import cors from 'cors';
import { performance } from 'node:perf_hooks';
import { pool } from './db/pool.js';
import eventsRouter from './routes/events.js';
import usersRouter from './routes/users.js';
import authRouter from './routes/auth.js';

const origins = (process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);

export function createApp(database = pool) {
    const app = express();

    // Keep compatibility when CORS_ORIGINS is unset. Configure the exact frontend
    // origin(s) in Render to restrict browser access; do not allow all *.vercel.app.
    app.use(cors({ origin: origins.length ? origins : true,
        exposedHeaders: ['Server-Timing'], maxAge: 600 }));
    app.use(express.json({ limit: '100kb' }));
    app.use((req, res, next) => {
        const started = performance.now();
        const query = database.query.bind(database);
        req.dbMs = 0;
        // Request-scoped wrapper: the shared pool is never patched per request.
        req.db = {
            async query(...args) {
                const start = performance.now();
                try { return await query(...args); }
                finally { req.dbMs += performance.now() - start; }
            },
            async connect() {
                const started = performance.now();
                let client;
                try { client = await database.connect(); }
                finally { req.dbMs += performance.now() - started; }
                return {
                    async query(...args) {
                        const start = performance.now();
                        try { return await client.query(...args); }
                        finally { req.dbMs += performance.now() - start; }
                    },
                    release: () => client.release(),
                };
            },
        };
        const originalJson = res.json.bind(res);
        res.json = (body) => {
            res.setHeader('Server-Timing', `db;dur=${req.dbMs.toFixed(1)}, app;dur=${(performance.now() - started).toFixed(1)}`);
            return originalJson(body);
        };
        res.on('finish', () => {
            if (process.env.REQUEST_LOG === 'false') return;
            console.log(JSON.stringify({ method: req.method, path: req.path, status: res.statusCode,
                duration_ms: Number((performance.now() - started).toFixed(1)), db_ms: Number(req.dbMs.toFixed(1)) }));
        });
        next();
    });

    app.get('/', (req, res) => res.json({ message: 'CampusConnect API is running' }));
    app.get('/health', async (req, res) => {
        try { await req.db.query('SELECT 1'); res.json({ status: 'ok' }); }
        catch { res.status(503).json({ error: 'Database temporarily unavailable' }); }
    });
    app.use('/auth', authRouter);
    app.use('/events', eventsRouter);
    app.use('/users', usersRouter);
    app.use((req, res) => res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` }));
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        console.error('Request failed:', error.code || error.name);
        let status = error.status || 500;
        let message = error.message;
        if (error.code === '23505') { status = 409; message = 'That record already exists'; }
        else if (error.code === '23503') { status = 400; message = 'Referenced record does not exist'; }
        else if (['22007', '22008', '22P02', '22003', '23514'].includes(error.code)) { status = 400; message = 'Invalid data'; }
        else if (error.type === 'entity.parse.failed') { status = 400; message = 'Request body must be valid JSON'; }
        else if (['57014', '55P03', '53300', '57P01', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT'].includes(error.code)
            || /timeout|timed out|connection terminated/i.test(error.message)) {
            status = 503; message = 'The database is busy or reconnecting. Please try again shortly.';
        }
        if (status >= 500 && status !== 503) message = 'Something went wrong on the server';
        res.status(status).json({ error: message });
    });
    return app;
}

export const app = createApp();
