import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'local-test-only-secret';
process.env.REQUEST_LOG = 'false';
process.env.CORS_ORIGINS = 'https://campuspass.example.test';
const { createApp } = await import('../app.js');

test('HTTP contract: health, validation, authorization, malformed JSON and database outages', async () => {
    const queries = [];
    const database = {
        async query(sql) {
            queries.push(sql);
            if (sql === 'SELECT 1') return { rows: [{ value: 1 }], rowCount: 1 };
            if (sql.includes('LEFT JOIN rsvps')) return { rows: [], rowCount: 0 };
            throw Object.assign(new Error('connection timed out'), { code: 'ETIMEDOUT' });
        },
    };
    const server = createApp(database).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const health = await fetch(base + '/health');
        assert.equal(health.status, 200);
        assert.match(health.headers.get('server-timing'), /db;dur=/);
        const preflight = await fetch(base + '/events/1/rsvp', { method: 'OPTIONS', headers: {
            Origin: 'https://campuspass.example.test', 'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'authorization',
        } });
        assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://campuspass.example.test');
        assert.equal(preflight.headers.get('access-control-max-age'), '600');
        const untrusted = await fetch(base + '/events', { headers: { Origin: 'https://untrusted.example' } });
        assert.equal(untrusted.headers.get('access-control-allow-origin'), null);
        assert.deepEqual(await (await fetch(base + '/events')).json(), []);
        assert.equal((await fetch(base + '/events/invalid')).status, 404);
        assert.equal((await fetch(base + '/events/1/rsvp', { method: 'POST' })).status, 401);
        const student = jwt.sign({ id: 1, role: 'student' }, process.env.JWT_SECRET);
        const denied = await fetch(base + '/events', { method: 'POST', headers: { Authorization: `Bearer ${student}`, 'Content-Type': 'application/json' }, body: '{}' });
        assert.equal(denied.status, 403);
        const admin = jwt.sign({ id: 2, role: 'admin' }, process.env.JWT_SECRET);
        const invalid = await fetch(base + '/events', { method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' }, body: '{}' });
        assert.equal(invalid.status, 400);
        assert.equal((await fetch(base + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 400);
        const malformed = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
        assert.equal(malformed.status, 400);
        const failure = await fetch(base + '/users/me/rsvps', { headers: { Authorization: `Bearer ${student}` } });
        assert.equal(failure.status, 503);
        assert.doesNotMatch(JSON.stringify(await failure.json()), /postgres:|password|secret/);
        assert.equal(queries.filter((query) => query === 'SELECT 1').length, 1);
    } finally { await new Promise((resolve) => server.close(resolve)); }
});
