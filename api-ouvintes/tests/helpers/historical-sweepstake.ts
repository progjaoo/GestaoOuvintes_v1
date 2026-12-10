import { pool } from '../../src/database/client.js';

// Seed a pre-Plan017 campaign; never leave the writer flag on a pooled session.
export async function insertHistoricalSweepstake(sql: string, values: string[]) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        await c.query("SELECT set_config('radio88.sweepstake_writer','1',true)");
        const result = await c.query(sql, values);
        await c.query('COMMIT');
        return result;
    } catch (error) {
        await c.query('ROLLBACK');
        throw error;
    } finally {
        c.release();
    }
}
