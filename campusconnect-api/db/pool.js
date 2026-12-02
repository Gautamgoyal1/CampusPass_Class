import pg from 'pg';

const { Pool } = pg;

export const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_MAX || 10),
    idleTimeoutMillis: 60000,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
    query_timeout: 17000,
    idle_in_transaction_session_timeout: 15000,
    application_name: 'campuspass-api',
});

// Never print connection strings (they include the database password).
pool.on('error', (error) => console.error('Idle database connection failed:', error.code || error.name));
