import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createReadCache, fetchJson } from '../src/lib/http.js';
import { filterEvents, mergeEventSnapshot, optimisticRsvp } from '../src/lib/events.js';

test('concurrent reads share one request, failures can retry, invalidation discards old reads', async () => {
    const cache = createReadCache();
    let calls = 0;
    let resolve;
    const load = () => { calls++; return new Promise((done) => { resolve = done; }); };
    const one = cache.read('events', load, 30000);
    const two = cache.read('events', load, 30000);
    await Promise.resolve();
    assert.equal(calls, 1);
    assert.equal(one, two);
    cache.clear();
    const fresh = cache.read('events', () => Promise.resolve(['fresh']), 30000);
    resolve(['stale']);
    assert.deepEqual(await one, ['stale']);
    assert.deepEqual(await fresh, ['fresh']);
    assert.deepEqual(await cache.read('events', () => { throw Error('should not load'); }, 30000), ['fresh']);
    await assert.rejects(cache.read('broken', () => Promise.reject(Error('offline'))));
    assert.equal(await cache.read('broken', () => Promise.resolve('recovered')), 'recovered');
});

test('JSON errors, validation details, non-JSON responses and uncertain writes are actionable', async () => {
    const original = globalThis.fetch;
    try {
        globalThis.fetch = async () => new Response(JSON.stringify({ detail: [{ loc: ['body', 'cgpa'], msg: 'must be at most 10' }] }), { status: 422 });
        await assert.rejects(fetchJson('/predict', { method: 'POST' }), (error) => error instanceof ApiError && error.status === 422 && /cgpa/.test(error.message));
        globalThis.fetch = async () => new Response('<html>Starting</html>', { status: 503 });
        await assert.rejects(fetchJson('/predict', { method: 'POST' }), (error) => error.uncertain && /unexpected response/.test(error.message));
        let calls = 0;
        globalThis.fetch = async () => { calls++; throw new TypeError('network failure'); };
        await assert.rejects(fetchJson('/events/1/rsvp', { method: 'POST' }), (error) => error.uncertain);
        assert.equal(calls, 1, 'writes must not be retried automatically');
        const controller = new AbortController();
        globalThis.fetch = async (_url, options) => { controller.abort(); throw options.signal.reason; };
        await assert.rejects(fetchJson('/predict', { signal: controller.signal }), (error) => error.name === 'AbortError');
    } finally { globalThis.fetch = original; }
});

test('optimistic registration is immutable, reversible and filtering does not require API calls', () => {
    const event = { id: 1, title: 'AI Workshop', club: 'Coding Club', category: 'Tech', seats: 10, registered: 2 };
    const next = optimisticRsvp(event, false);
    assert.equal(next.registered, 3);
    assert.equal(event.registered, 2);
    assert.deepEqual(optimisticRsvp(next, true), event);
    assert.equal(filterEvents([event], ' coding ', 'Tech', false, []).length, 1);
    assert.equal(filterEvents([event], '', 'All', true, []).length, 0);
    assert.equal(filterEvents([event], '', 'All', true, [1]).length, 1);
});

test('a late directory response cannot undo a reservation, creation or deletion', () => {
    const current = [{ id: 1, registered: 3 }, { id: 4, registered: 0 }];
    const stale = [{ id: 1, registered: 2 }, { id: 2, registered: 1 }, { id: 3, registered: 0 }];
    assert.deepEqual(mergeEventSnapshot(current, stale, new Set([1, 2, 4])), [
        { id: 1, registered: 3 }, { id: 3, registered: 0 }, { id: 4, registered: 0 },
    ]);
});
