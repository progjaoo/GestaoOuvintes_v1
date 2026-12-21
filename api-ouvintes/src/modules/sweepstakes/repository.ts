import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../../database/client.js';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { loadAuthorizationContext, hasGlobalPermission } from '../../services/authorization-service.js';
import type { DrawActor } from '../../services/promotion-draw-service.js';
export type Actor = DrawActor;
export const conflict = (code: string) => new AppError(409, code, 'Sorteio alterado ou operacao indisponivel. Atualize a pagina.');
export async function authorize(c: PoolClient, a: Actor, key: string) {
    const ctx = await loadAuthorizationContext(a, c);
    if (!ctx)
        throw new AppError(401, 'ADMIN_SESSION_INVALID', 'Sessao invalida.');
    if (!hasGlobalPermission(ctx, key))
        throw new AppError(403, 'INSUFFICIENT_PERMISSION', 'Permissao global insuficiente.');
}
export async function transaction<T>(a: Actor, key: string, fn: (c: PoolClient) => Promise<T>) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        await authorize(c, a, key);
        await c.query("SELECT set_config('radio88.sweepstake_writer','1',true)");
        const result = await fn(c);
        await authorize(c, a, key);
        await c.query('COMMIT');
        return result;
    }
    catch (e) {
        await c.query('ROLLBACK');
        throw e;
    }
    finally {
        c.release();
    }
}
export async function lock(c: PoolClient, id: string) {
    const campaign = (await c.query('SELECT * FROM campaign WHERE id=$1 FOR UPDATE', [id])).rows[0];
    const p = (await c.query('SELECT * FROM sweepstake_profile WHERE campaign_id=$1 FOR UPDATE', [id])).rows[0];
    if (!campaign || !p)
        throw new AppError(404, 'SWEEPSTAKE_NOT_FOUND', 'Sorteio nao encontrado.');
    return {
        campaign, profile: p
    };
}
export function enabled() {
    if (!env.SWEEPSTAKES_ENABLED)
        throw new AppError(503, 'SWEEPSTAKES_DISABLED', 'Modulo de sorteios indisponivel.');
}
export async function audit(c: PoolClient, a: Actor, id: string, version: number, action: string) {
    await c.query('INSERT INTO sweepstake_history(campaign_id,version,action,actor_id) VALUES($1,$2,$3,$4)', [id, version, action, a.adminUserId]);
    await c.query("INSERT INTO admin_audit_log(admin_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'sweepstake',$3,$4::jsonb)", [a.adminUserId, action, id, JSON.stringify({
            version
        })]);
}
export async function replay(c: PoolClient, a: Actor, token: string, action: string, input: unknown) {
    const hash = createHmac('sha256', env.IP_HASH_SECRET).update('sweepstake:v1:' + JSON.stringify(input)).digest('hex');
    const r = (await c.query('SELECT * FROM sweepstake_operation WHERE request_token=$1', [token])).rows[0];
    if (r && (r.actor_id !== a.adminUserId || r.action !== action || r.payload_hash !== hash))
        throw conflict('IDEMPOTENCY_CONFLICT');
    return {
        hash, result: r?.result
    };
}
export async function remember(c: PoolClient, a: Actor, token: string, action: string, hash: string, result: unknown) {
    await c.query('INSERT INTO sweepstake_operation(request_token,actor_id,action,payload_hash,result) VALUES($1,$2,$3,$4,$5::jsonb)', [token, a.adminUserId, action, hash, JSON.stringify(result)]);
}
export async function frozen(c: PoolClient, id: string) {
    return Boolean((await c.query('SELECT 1 FROM promotion_entry WHERE campaign_id=$1 LIMIT 1', [id])).rowCount);
}
