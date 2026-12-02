import { app } from './app.js';
import { pool } from './db/pool.js';

const PORT = process.env.PORT || 3001;
if (!process.env.DATABASE_URL || !process.env.JWT_SECRET) {
    throw new Error('DATABASE_URL and JWT_SECRET must be configured before starting the API.');
}
if (!process.env.CORS_ORIGINS) console.warn('Set CORS_ORIGINS to your frontend origin(s) on Render.');
const server = app.listen(PORT, '0.0.0.0', () => console.log(`CampusPass API listening on port ${PORT}`));

function shutdown() {
    server.close(() => { pool.end().then(() => process.exit(0)); });
    setTimeout(() => process.exit(1), 10000).unref();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
