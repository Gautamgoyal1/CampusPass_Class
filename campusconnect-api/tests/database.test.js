import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createApp } from '../app.js';

// Opt-in only. Never run a destructive schema.sql against public or application
// tables. Every query below is qualified to a randomly named test schema.
test('PostgreSQL integration: auth, CRUD, concurrent last-seat reservations and cancellation',
    { skip: !process.env.TEST_DATABASE_URL }, async () => {
    const schema = `campuspass_test_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    assert.match(schema, /^campuspass_test_\d+_\d+$/);
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 4, connectionTimeoutMillis: 10000 });
    const qualify = (sql) => sql.replace(/\b(users|events|rsvps)\b/g, `${schema}.$1`);
    const database = {
        query: (sql, values) => pool.query(qualify(sql), values),
        async connect() {
            const client = await pool.connect();
            return { query: (sql, values) => client.query(qualify(sql), values), release: () => client.release() };
        },
    };
    let server;
    process.env.JWT_SECRET = 'integration-test-secret';
    process.env.REQUEST_LOG = 'false';
    try {
        await pool.query(`CREATE SCHEMA ${schema}`);
        const sql = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
        // No DROP statements are executed, even within this disposable schema.
        await database.query(sql.replace(/^DROP TABLE.*;\s*$/gm, ''));
        server = createApp(database).listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        const base = `http://127.0.0.1:${server.address().port}`;
        const timings = {};
        async function request(path, method = 'GET', body, token) {
            const started = performance.now();
            const response = await fetch(base + path, { method, headers: {
                ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}),
            }, ...(body ? { body: JSON.stringify(body) } : {}) });
            const json = await response.json();
            timings[`${method} ${path}`] = Number((performance.now() - started).toFixed(1));
            return { status: response.status, body: json, timing: response.headers.get('server-timing') };
        }
        const password = 'test-password-123';
        const first = await request('/auth/register', 'POST', { name: 'Test One', email: 'one@example.test', password });
        assert.equal(first.status, 201);
        assert.equal(first.body.user.role, 'student');
        const second = await request('/auth/register', 'POST', { name: 'Test Two', email: 'two@example.test', password });
        assert.equal(second.status, 201);
        assert.equal((await request('/auth/register', 'POST', { name: 'Duplicate', email: 'one@example.test', password })).status, 409);
        const login = await request('/auth/login', 'POST', { email: 'one@example.test', password });
        assert.equal(login.status, 200);
        assert.equal((await request('/auth/login', 'POST', { email: 'one@example.test', password: 'incorrect' })).status, 401);
        assert.equal((await request('/auth/me', 'GET', null, login.body.token)).body.id, first.body.user.id);
        await database.query("UPDATE users SET role = 'admin' WHERE id = $1", [first.body.user.id]);
        const admin = (await request('/auth/login', 'POST', { email: 'one@example.test', password })).body.token;
        const event = await request('/events', 'POST', { title: 'Test event', club: 'Test club', category: 'Tech', date: '2027-01-10', seats: 1 }, admin);
        assert.equal(event.status, 201);
        const path = `/events/${event.body.id}`;
        assert.equal((await request(path, 'GET')).body.registered, 0);
        assert.equal((await request(path, 'PUT', { title: 'Updated event', club: 'Test club', category: 'Tech', date: '2027-01-10', seats: 1 }, admin)).status, 200);
        const reservations = await Promise.all([first, second].map((user) => request(path + '/rsvp', 'POST', null, user.body.token)));
        assert.deepEqual(reservations.map((result) => result.status).sort(), [200, 409]);
        const winner = reservations[0].status === 200 ? first : second;
        assert.equal((await request(path, 'GET')).body.registered, 1);
        assert.equal((await request('/users/me/rsvps', 'GET', null, winner.body.token)).body.length, 1);
        assert.equal((await request(path + '/rsvp', 'POST', null, winner.body.token)).status, 409);
        const cancelled = await request(path + '/rsvp', 'DELETE', null, winner.body.token);
        assert.equal(cancelled.status, 200);
        assert.equal(cancelled.body.registered, 0);
        assert.equal((await request(path + '/rsvp', 'DELETE', null, winner.body.token)).status, 404);
        assert.equal((await request(path, 'DELETE', null, admin)).status, 200);
        assert.equal((await request(path, 'GET')).status, 404);
        console.log('Isolated-schema API timings (ms):', JSON.stringify(timings));
    } finally {
        if (server) await new Promise((resolve) => server.close(resolve));
        // Only this run's verified, generated schema can ever be removed.
        await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await pool.end();
    }
});
