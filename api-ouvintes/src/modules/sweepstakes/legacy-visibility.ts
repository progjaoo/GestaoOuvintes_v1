import { pool } from '../../database/client.js';
export async function isSweepstakeMarker(id: string) {
    return Boolean((await pool.query('SELECT 1 FROM sweepstake_profile WHERE campaign_id=$1', [id])).rowCount);
}
