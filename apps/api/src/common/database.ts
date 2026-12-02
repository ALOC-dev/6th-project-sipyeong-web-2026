import { Pool } from 'pg';

export function positiveInteger(name: string, fallback: number, maximum = 60000): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}`);
  }
  return value;
}

// Six independently owned pools: total budget = replicas * 6 * DB_POOL_MAX.
export function createDatabasePool() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: positiveInteger('DB_POOL_MAX', 2, 100),
    connectionTimeoutMillis: positiveInteger('DB_CONNECT_TIMEOUT_MS', 3000),
    idleTimeoutMillis: 30000,
    statement_timeout: positiveInteger('DB_STATEMENT_TIMEOUT_MS', 15000),
    lock_timeout: positiveInteger('DB_LOCK_TIMEOUT_MS', 3000),
    idle_in_transaction_session_timeout: 20000,
  });
  // Idle socket failures must not terminate the process or log connection secrets.
  pool.on('error', () => console.error('Database idle connection failed'));
  return pool;
}
