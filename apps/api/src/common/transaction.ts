import type { PoolClient } from 'pg';

// Return a disposal reason without replacing the original transaction error.
export async function rollbackClient(client: PoolClient): Promise<Error | undefined> {
  try {
    await client.query('ROLLBACK');
    return undefined;
  } catch {
    return new Error('Transaction rollback failed; discard connection');
  }
}
