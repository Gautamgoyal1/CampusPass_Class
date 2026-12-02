import { performance } from 'node:perf_hooks';
import { pool } from '../db/pool.js';

// Read-only: no credentials, user data, or connection strings are printed.
try {
    const samples = [];
    for (let i = 0; i < 5; i++) {
        const started = performance.now();
        await pool.query('SELECT 1');
        samples.push(Number((performance.now() - started).toFixed(2)));
    }
    const result = await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT e.id, e.title, e.club, e.category, e.event_date, e.seats, COUNT(r.id)::int AS registered
        FROM events e LEFT JOIN rsvps r ON r.event_id = e.id GROUP BY e.id ORDER BY e.id`);
    const plan = result.rows[0]['QUERY PLAN'][0];
    console.log(JSON.stringify({ roundtrip_ms: samples, planning_ms: plan['Planning Time'],
        execution_ms: plan['Execution Time'], event_count: plan.Plan['Actual Rows'] }, null, 2));
} catch (error) {
    console.error('Database measurement failed:', error.code || error.name);
    process.exitCode = 1;
} finally { await pool.end(); }
