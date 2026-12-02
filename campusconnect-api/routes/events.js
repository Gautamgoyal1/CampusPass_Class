import { Router } from 'express';
import validateEvent from '../middleware/validateEvent.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

// One query that builds an event exactly as React expects it
const SELECT_EVENTS = `
SELECT e.id, e.title, e.club, e.category,
to_char(e.event_date, 'YYYY-MM-DD') AS date,
e.seats,
COUNT(r.id)::int AS registered
FROM events e
LEFT JOIN rsvps r ON r.event_id = e.id
`;

// Checks that :id is a positive whole number
function parseId(req, res, next) {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id < 1) {
        return res.status(404).json({ error: 'Event not found' });
    }

    req.eventId = id;
    next();
}

async function findEvent(db, id) {
    const result = await db.query(
        `${SELECT_EVENTS} WHERE e.id = $1 GROUP BY e.id`,
        [id]
    );

    return result.rows[0];
}

// GET /events (public) optional filters: ?category=Tech&q=web
router.get('/', async (req, res) => {
    const { category, q } = req.query;
    const conditions = [];
    const values = [];

    if (category) {
        values.push(category);
        conditions.push(`e.category = $${values.length}`);
    }

    if (q) {
        values.push(`%${q}%`);
        conditions.push(`e.title ILIKE $${values.length}`);
    }

    const where = conditions.length
        ? `WHERE ${conditions.join(' AND ')}`
        : '';

    const result = await req.db.query(
        `${SELECT_EVENTS} ${where} GROUP BY e.id ORDER BY e.id`,
        values
    );

    res.json(result.rows);
});

// GET /events/:id (public)
router.get('/:id', parseId, async (req, res) => {
    const event = await findEvent(req.db, req.eventId);

    if (!event) {
        return res.status(404).json({ error: 'Event not found' });
    }

    res.json(event);
});

// POST /events (admin only)
router.post(
    '/',
    requireAuth,
    requireRole('admin'),
    validateEvent,
    async (req, res) => {
        const { title, club, category, date, seats } = req.body;

        const inserted = await req.db.query(
            `INSERT INTO events (title, club, category, event_date, seats)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, title, club, category, to_char(event_date, 'YYYY-MM-DD') AS date,
                       seats, 0::int AS registered`,
            [
                title.trim(),
                club.trim(),
                category,
                date,
                Number(seats)
            ]
        );

        res.status(201).json(inserted.rows[0]);
    }
);

// PUT /events/:id (admin only)
router.put(
    '/:id',
    requireAuth,
    requireRole('admin'),
    parseId,
    validateEvent,
    async (req, res) => {
        const { title, club, category, date, seats } = req.body;

        const updated = await req.db.query(
            `UPDATE events
             SET title = $1,
                 club = $2,
                 category = $3,
                 event_date = $4,
                 seats = $5
             WHERE id = $6
             RETURNING id, title, club, category, to_char(event_date, 'YYYY-MM-DD') AS date,
                       seats, (SELECT COUNT(*)::int FROM rsvps WHERE event_id = events.id) AS registered`,
            [
                title.trim(),
                club.trim(),
                category,
                date,
                Number(seats),
                req.eventId
            ]
        );

        if (updated.rowCount === 0) {
            return res.status(404).json({
                error: 'Event not found'
            });
        }

        res.json(updated.rows[0]);
    }
);

// DELETE /events/:id (admin only)
router.delete(
    '/:id',
    requireAuth,
    requireRole('admin'),
    parseId,
    async (req, res) => {
        const result = await req.db.query(
            'DELETE FROM events WHERE id = $1',
            [req.eventId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                error: 'Event not found'
            });
        }

        res.json({ message: 'Event deleted' });
    }
);

// POST /events/:id/rsvp (any logged-in user, always for themselves)
router.post(
    '/:id/rsvp',
    requireAuth,
    parseId,
    async (req, res) => {
        const client = await req.db.connect();
        try {
            await client.query('BEGIN');
            // Serialize reservations for this event. The count runs in the next
            // statement, so it sees reservations committed while the lock waited.
            const locked = await client.query(
                `SELECT id, title, club, category, to_char(event_date, 'YYYY-MM-DD') AS date, seats
                 FROM events WHERE id = $1 FOR UPDATE`, [req.eventId]
            );
            if (!locked.rowCount) {
                await client.query('ROLLBACK');
                return res.status(404).json({ error: 'Event not found' });
            }
            const event = locked.rows[0];
            const result = await client.query(
                `WITH current_count AS (
                    SELECT COUNT(*)::int AS registered FROM rsvps WHERE event_id = $2
                 ), inserted AS (
                    INSERT INTO rsvps (user_id, event_id)
                    SELECT $1, $2 FROM current_count WHERE registered < $3
                    ON CONFLICT (user_id, event_id) DO NOTHING RETURNING id
                 )
                 SELECT registered, EXISTS (SELECT 1 FROM inserted) AS inserted FROM current_count`,
                [req.user.id, req.eventId, event.seats]
            );
            const { registered, inserted } = result.rows[0];
            await client.query('COMMIT');
            if (!inserted) return res.status(409).json({ error: registered >= event.seats
                ? 'Event is full' : 'You have already registered for this event' });
            res.json({ ...event, registered: registered + 1 });
        } catch (error) {
            try { await client.query('ROLLBACK'); } catch { /* Connection may have closed. */ }
            throw error;
        } finally {
            client.release();
        }
    }
);

// DELETE /events/:id/rsvp (cancel my own RSVP)
router.delete(
    '/:id/rsvp',
    requireAuth,
    parseId,
    async (req, res) => {
        const result = await req.db.query(
            `WITH removed AS (
                DELETE FROM rsvps WHERE user_id = $1 AND event_id = $2 RETURNING event_id
             )
             SELECT e.id, e.title, e.club, e.category, to_char(e.event_date, 'YYYY-MM-DD') AS date,
                    e.seats, COUNT(r.id)::int - 1 AS registered
             FROM events e LEFT JOIN rsvps r ON r.event_id = e.id
             WHERE e.id = $2 AND EXISTS (SELECT 1 FROM removed)
             GROUP BY e.id`,
            [req.user.id, req.eventId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                error: 'You have not registered for this event'
            });
        }

        res.json(result.rows[0]);
    }
);

export default router;
