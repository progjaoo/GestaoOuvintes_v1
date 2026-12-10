import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { pool } from '../../src/database/client.js';

const suite = process.env.RUN_RECEPTION_TESTS === 'true' ? describe : describe.skip;
type Actor = { id: string; sessionId: string; token: string };

suite('restricted reception workbench - disposable PostgreSQL', () => {
  let app: FastifyInstance;
  let operations: Actor;
  let handoff: Actor;
  let scopedHandoff: Actor;
  let deniedHandoff: Actor;
  let deniedOperations: Actor;
  let scopedOperations: Actor;
  let staleOperations: Actor;
  let expiredOperations: Actor;
  let denied: Actor;
  let awardCampaignId: string;
  let nonSweepstakeCampaignId: string;
  let pollId: string;
  let programId: string;
  let handoffRows: Record<string, string>[] = [];

  async function actor(keys: string[], scope: 'global' | 'participation' = 'global'): Promise<Actor> {
    const id = randomUUID();
    await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role) VALUES($1,'Synthetic reception',$2,'fixture','viewer')", [id, id]);
    for (const key of keys) {
      await pool.query(`INSERT INTO admin_permission_override(admin_user_id,permission_id,effect,scope_type,reason,created_by_admin_user_id)
        SELECT $1,id,'ALLOW',$3,'Synthetic Plan024 fixture',$1 FROM permission WHERE key=$2`, [id, key, scope]);
    }
    const sessionId = (await pool.query(`INSERT INTO admin_session(admin_user_id,authz_version,expires_at)
      VALUES($1,1,clock_timestamp()+interval '1 hour') RETURNING id`, [id])).rows[0].id;
    return { id, sessionId, token: app.jwt.sign({ sub: id, sid: sessionId, authzVersion: 1, role: 'viewer', name: 'Synthetic reception', username: id }) };
  }

  async function call(method: 'GET' | 'POST' | 'PUT', url: string, who: Actor, payload?: Record<string, unknown>) {
    return await app.inject({ method, url, headers: { authorization: `Bearer ${who.token}`, 'idempotency-key': randomUUID() }, payload }) as unknown as {
      statusCode: number; body: string; headers: Record<string, string | number | string[] | undefined>; json<T = any>(): T;
    };
  }

  async function createHandoffItem(input: {
    name: string; neighborhood: string; optionId?: string; message?: string; rejected?: boolean;
  }) {
    const profileId = (await pool.query(`INSERT INTO listener_profile(name,neighborhood,city,phone)
      VALUES($1,$2,'Synthetic city','24999999999') RETURNING id`, [input.name, input.neighborhood])).rows[0].id;
    const deviceId = (await pool.query(`INSERT INTO listener_device(token_hash,platform,listener_profile_id)
      VALUES($1,'web_desktop',$2) RETURNING id`, [createHash('sha256').update(randomUUID()).digest('hex'), profileId])).rows[0].id;
    const voteId = input.optionId ? (await pool.query(`INSERT INTO radio_poll_vote(radio_key,program_id,poll_id,option_id,voter_key)
      VALUES('radio-88',$1,$2,$3,$4) RETURNING id`, [programId, pollId, input.optionId, randomUUID()])).rows[0].id : null;
    const participationId = input.message !== undefined ? (await pool.query(`INSERT INTO radio_program_participation(
      radio_key,program_id,edition_id,poll_id,display_name,neighborhood,message,state,version,moderated_at,moderation_note)
      VALUES('radio-88',$1,(SELECT edition_id FROM radio_poll WHERE id=$2),$2,$3,$4,$5,$6,$7,
        CASE WHEN $6::varchar='rejected' THEN clock_timestamp() END,CASE WHEN $6::varchar='rejected' THEN 'private moderation note' END) RETURNING id`,
      [programId, pollId, input.name, input.neighborhood, input.message, input.rejected ? 'rejected' : 'received', input.rejected ? 2 : 1])).rows[0].id : null;
    const row = (await pool.query(`INSERT INTO radio_poll_submission(
      radio_key,program_id,edition_id,poll_id,submission_id,device_token_hash,payload_hash,listener_profile_id,
      listener_device_id,identified,privacy_accepted_at,privacy_notice_version,display_name,neighborhood,vote_id,participation_id)
      SELECT 'radio-88',$1,edition_id,$2,$3,$4,$5,$6,$7,true,clock_timestamp(),'fixture-v1',$8,$9,$10,$11
      FROM radio_poll WHERE id=$2 RETURNING id`, [programId, pollId, randomUUID(), createHash('sha256').update(randomUUID()).digest('hex'),
      createHash('sha256').update(randomUUID()).digest('hex'), profileId, deviceId, input.name, input.neighborhood, voteId, participationId])).rows[0];
    return row.id as string;
  }

  beforeAll(async () => {
    const db = new URL(process.env.DATABASE_URL ?? '');
    if (!['127.0.0.1', 'localhost'].includes(db.hostname) || !db.pathname.endsWith('_test')) {
      throw new Error('Disposable local _test database required');
    }
    app = await buildApp();
    await app.ready();
    operations = await actor(['promotion.operations.read']);
    handoff = await actor(['poll.handoff.read']);
    scopedHandoff = await actor(['poll.handoff.read'], 'participation');
    denied = await actor(['campaign.read', 'listener.read']);
    deniedHandoff = await actor(['poll.handoff.read']);
    deniedOperations = await actor(['promotion.operations.read']);
    scopedOperations = await actor(['promotion.operations.read'], 'participation');
    staleOperations = await actor(['promotion.operations.read']);
    expiredOperations = await actor(['promotion.operations.read']);
    await pool.query(`UPDATE admin_permission_override SET effect='DENY',scope_type=NULL
      WHERE admin_user_id=$1 AND permission_id=(SELECT id FROM permission WHERE key='poll.handoff.read')`, [deniedHandoff.id]);
    await pool.query(`UPDATE admin_permission_override SET effect='DENY',scope_type=NULL
      WHERE admin_user_id=$1 AND permission_id=(SELECT id FROM permission WHERE key='promotion.operations.read')`, [deniedOperations.id]);
    await pool.query('UPDATE admin_user SET authz_version=authz_version+1 WHERE id=$1', [staleOperations.id]);
    await pool.query("UPDATE admin_session SET expires_at=created_at+interval '1 microsecond' WHERE id=$1", [expiredOperations.sessionId]);

    const sweepstakeSetup = await pool.connect();
    try {
      await sweepstakeSetup.query('BEGIN');
      await sweepstakeSetup.query("SELECT set_config('radio88.sweepstake_writer','1',true)");
      awardCampaignId = (await sweepstakeSetup.query(`INSERT INTO campaign(slug,name,title,description,type,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url)
        VALUES($1,'Synthetic draw','Synthetic draw','Fixture','sweepstake','active',now()-interval '1 hour',now()+interval '1 day','fixture','/privacy') RETURNING id`,
        [`reception-${randomUUID()}`])).rows[0].id;
      await sweepstakeSetup.query(`INSERT INTO promotion_policy(campaign_id,current_version,enrollment_enabled,next_number)
        VALUES($1,1,true,2)`, [awardCampaignId]);
      await sweepstakeSetup.query(`INSERT INTO promotion_rule(campaign_id,version,regulation,external_requirements,created_by)
        VALUES($1,1,'Synthetic regulation accepted for Plan024 integration.','Manual confirmation only.',$2)`, [awardCampaignId, operations.id]);
      await sweepstakeSetup.query('COMMIT');
    } catch (error) {
      await sweepstakeSetup.query('ROLLBACK');
      throw error;
    } finally {
      sweepstakeSetup.release();
    }
    const nonSweepstake = await pool.connect();
    try {
      await nonSweepstake.query('BEGIN');
      nonSweepstakeCampaignId = (await nonSweepstake.query(`INSERT INTO campaign(slug,name,title,description,type,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url)
        VALUES($1,'Synthetic registration campaign','Synthetic registration campaign','Fixture','registration','active',now()-interval '1 hour',now()+interval '1 day','fixture','/privacy') RETURNING id`,
        [`reception-registration-${randomUUID()}`])).rows[0].id;
      await nonSweepstake.query(`INSERT INTO promotion_policy(campaign_id,current_version,enrollment_enabled,next_number)
        VALUES($1,1,false,1)`, [nonSweepstakeCampaignId]);
      await nonSweepstake.query(`INSERT INTO promotion_rule(campaign_id,version,regulation,external_requirements,created_by)
        VALUES($1,1,'Synthetic registration rules accepted for Plan024 integration.','Manual confirmation only.',$2)`, [nonSweepstakeCampaignId, operations.id]);
      await nonSweepstake.query('COMMIT');
    } catch (error) {
      await nonSweepstake.query('ROLLBACK');
      throw error;
    } finally {
      nonSweepstake.release();
    }
    const profileId = (await pool.query(`INSERT INTO listener_profile(name,neighborhood,city,phone)
      VALUES('Synthetic registered person','Central area','Synthetic city','secret-phone') RETURNING id`)).rows[0].id;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('radio88.sweepstake_writer','1',true)");
      const participationId = (await client.query(`INSERT INTO campaign_participation(campaign_id,listener_profile_id,source)
        VALUES($1,$2,'web') RETURNING id`, [awardCampaignId, profileId])).rows[0].id;
      await client.query(`INSERT INTO promotion_entry(campaign_id,listener_profile_id,participation_id,rule_version,registration_number)
        VALUES($1,$2,$3,1,1)`, [awardCampaignId, profileId, participationId]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    programId = (await pool.query(`INSERT INTO radio_program(radio_key,name,slug)
      VALUES('radio-88','Synthetic program',$1) RETURNING id`, [`program-${randomUUID()}`])).rows[0].id;
    const edition = (await pool.query(`INSERT INTO radio_program_edition(radio_key,program_id,starts_at,ends_at)
      VALUES('radio-88',$1,now()-interval '1 hour',now()+interval '1 hour') RETURNING id`, [programId])).rows[0].id;
    pollId = (await pool.query(`INSERT INTO radio_poll(radio_key,program_id,edition_id,slug,question,context,identification_policy,
      allow_message,mode,starts_at,ends_at,state)
      VALUES('radio-88',$1,$2,$3,'Synthetic question?','Private context must not be copied.','optional',true,'mixed',
      now()-interval '10 minutes',now()+interval '50 minutes','published') RETURNING id`,
      [programId, edition, `poll-${randomUUID()}`])).rows[0].id;
    const options = await pool.query(`INSERT INTO radio_poll_option(radio_key,program_id,poll_id,text,position)
      VALUES('radio-88',$1,$2,'Alpha',0),('radio-88',$1,$2,'Beta',1) RETURNING id,text`, [programId, pollId]);
    const alpha = options.rows.find(row => row.text === 'Alpha')!.id as string;
    const beta = options.rows.find(row => row.text === 'Beta')!.id as string;
    const first = await createHandoffItem({ name: 'Synthetic listener', neighborhood: 'Central area', optionId: alpha, message: 'First private message.' });
    const sameIdentity = await createHandoffItem({ name: 'Synthetic listener', neighborhood: 'Central area', optionId: beta, message: 'Second private message.' });
    const voteOnly = await createHandoffItem({ name: 'Vote only', neighborhood: 'North area', optionId: beta });
    const messageOnly = await createHandoffItem({ name: 'Message only', neighborhood: 'South area', message: 'Sem voto. Email listener@example.test, telefone (24) 99999-1234, CPF 529.982.247-25.' });
    const rejected = await createHandoffItem({ name: 'Rejected listener', neighborhood: 'West area', message: 'Must not be forwarded.', rejected: true });
    handoffRows = [{ id: first }, { id: sameIdentity }, { id: voteOnly }, { id: messageOnly }, { id: rejected }];
    // A legacy participation without a submission row stays unlinked and is never inferred into this list.
    await pool.query(`INSERT INTO radio_program_participation(radio_key,program_id,edition_id,poll_id,display_name,neighborhood,message)
      VALUES('radio-88',$1,$2,$3,'Legacy listener','Old area','Unlinked legacy message.')`, [programId, edition, pollId]);
  });

  afterAll(async () => { await app?.close(); await pool.end(); });

  it('keeps operational reads restricted and all award/draw mutations separately denied', async () => {
    const promotions = await call('GET', '/api/admin/reception/promotions', operations);
    expect(promotions.statusCode, promotions.body).toBe(200);
    expect(promotions.headers['cache-control']).toMatch(/no-store/);
    expect(promotions.json().items.map((item: any) => item.id)).toContain(awardCampaignId);
    const listedEntries = await call('GET', `/api/admin/reception/promotions/${awardCampaignId}/entries`, operations);
    expect(listedEntries.statusCode, listedEntries.body).toBe(200);
    expect(listedEntries.headers['cache-control']).toMatch(/no-store/);
    expect((await call('GET', '/api/admin/promotion-operations', operations)).statusCode).toBe(200);
    expect((await call('GET', '/api/admin/campaigns', operations)).statusCode).toBe(403);
    expect((await call('GET', '/api/admin/reception/promotions', denied)).statusCode).toBe(403);
    expect((await call('GET', '/api/admin/reception/promotions', deniedOperations)).statusCode).toBe(403);
    expect((await call('GET', '/api/admin/reception/promotions', scopedOperations)).statusCode).toBe(403);
    expect((await call('GET', '/api/admin/reception/polls', deniedHandoff)).statusCode).toBe(403);
    expect((await call('GET', '/api/admin/reception/promotions', staleOperations)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/reception/promotions', expiredOperations)).statusCode).toBe(401);
    expect((await call('GET', `/api/admin/campaigns/${nonSweepstakeCampaignId}/promotion-prizes`, operations)).statusCode).toBe(404);
    expect((await call('GET', `/api/admin/reception/promotions/${nonSweepstakeCampaignId}/entries`, operations)).statusCode).toBe(404);

    const entries = (await call('GET', `/api/admin/reception/promotions/${awardCampaignId}/entries`, operations)).json();
    expect(entries.items).toHaveLength(1);
    expect(entries.items[0]).not.toHaveProperty('phone');
    expect(entries.items[0]).not.toHaveProperty('email');
    expect(JSON.stringify(entries)).not.toContain('secret-phone');
    expect((await call('GET', `/api/admin/reception/promotions/${randomUUID()}/entries`, operations)).statusCode).toBe(404);

    const campaign = `/api/admin/campaigns/${awardCampaignId}`;
    expect((await call('POST', `${campaign}/promotion-awards`, operations, {})).statusCode).toBe(403);
    expect((await call('POST', `${campaign}/promotion-prizes`, operations, {})).statusCode).toBe(403);
    expect((await call('PUT', `${campaign}/promotion-prizes/${randomUUID()}`, operations, {})).statusCode).toBe(403);
    expect((await call('POST', `/api/admin/sweepstakes/${awardCampaignId}/draw`, operations, {})).statusCode).toBe(403);
    expect((await call('POST', `${campaign}/promotion-awards/${randomUUID()}/replace-by-next-alternate`, operations, {})).statusCode).toBe(403);
    expect((await call('PUT', `${campaign}/promotion-awards/${randomUUID()}/verification`, operations,
      { expectedVersion: 1, externalStatus: 'approved', documentStatus: 'approved', reason: 'Synthetic verification test.' })).statusCode).toBe(403);
    expect((await call('POST', `${campaign}/promotion-awards/${randomUUID()}/delivery`, operations,
      { expectedVersion: 1, recipientKind: 'self', winnerName: 'Synthetic winner', winnerCpf: '52998224725' })).statusCode).toBe(403);
    expect((await call('POST', `${campaign}/promotion-awards/${randomUUID()}/contact-attempts`, operations,
      { expectedVersion: 1, channel: 'phone', outcome: 'no_answer', note: '' })).statusCode).toBe(403);

    const operator = await actor(['promotion.operations.read', 'promotion.award.verify', 'promotion.award.deliver']);
    const verify = await call('PUT', `${campaign}/promotion-awards/${randomUUID()}/verification`, operator,
      { expectedVersion: 1, externalStatus: 'approved', documentStatus: 'approved', reason: 'Synthetic verification test.' });
    expect(verify.statusCode).toBe(404); // Route and service authorization passed; no real award is changed.
    const delivery = await call('POST', `${campaign}/promotion-awards/${randomUUID()}/delivery`, operator,
      { expectedVersion: 1, recipientKind: 'self', winnerName: 'Synthetic winner', winnerCpf: '52998224725' });
    expect(delivery.statusCode).toBe(404);
  });

  it('lists only explicitly linked poll submissions and preserves independent vote/message fields', async () => {
    const listed = await call('GET', '/api/admin/reception/polls', handoff);
    expect(listed.statusCode, listed.body).toBe(200);
    expect(listed.headers['cache-control']).toMatch(/no-store/);
    expect(listed.json().items.map((item: any) => item.id)).toContain(pollId);
    const result = await call('GET', `/api/admin/reception/polls/${pollId}/submissions`, handoff);
    expect(result.statusCode, result.body).toBe(200);
    const items = result.json().items;
    expect(items).toHaveLength(4);
    expect(new Set(items.filter((item: any) => item.displayName === 'Synthetic listener').map((item: any) => item.id)).size).toBe(2);
    expect(items.find((item: any) => item.message === 'First private message.')?.optionText).toBe('Alpha');
    expect(items.find((item: any) => item.message === 'Second private message.')?.optionText).toBe('Beta');
    expect(items.find((item: any) => item.displayName === 'Vote only')).toMatchObject({ optionText: 'Beta', message: null });
    const messageOnly = items.find((item: any) => item.displayName === 'Message only');
    expect(messageOnly).toMatchObject({ optionText: null });
    expect(messageOnly.message).toContain('[contato removido]');
    expect(messageOnly.message).toContain('[telefone removido]');
    expect(messageOnly.message).toContain('[documento removido]');
    expect(JSON.stringify(items)).not.toMatch(/listener@example\.test|99999-1234|529\.982\.247-25/);
    expect(JSON.stringify(items)).not.toContain('Must not be forwarded.');
    expect(JSON.stringify(items)).not.toContain('Unlinked legacy message.');
    expect(JSON.stringify(items)).not.toContain('private moderation note');
    expect(JSON.stringify(items)).not.toContain('secret-phone');
    expect(items[0]).not.toHaveProperty('email');
    expect(items[0]).not.toHaveProperty('cpf');
    expect(items[0]).not.toHaveProperty('deviceTokenHash');
    expect(result.headers['cache-control']).toMatch(/no-store/);
  });

  it('audits a bounded one-poll preview without persisting its text or identities', async () => {
    const ids = handoffRows.slice(0, 2).map(row => row.id);
    const preview = await call('POST', `/api/admin/reception/polls/${pollId}/handoff-preview`, handoff, { submissionIds: ids });
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().items.map((item: any) => item.id)).toEqual(ids);
    expect(preview.json().expiresAt).toBeTruthy();
    expect(preview.json().items[0].optionText).toBe('Alpha');
    expect(preview.json().items[1].optionText).toBe('Beta');
    expect((await call('POST', `/api/admin/reception/polls/${pollId}/handoff-preview`, handoff, { submissionIds: [ids[0], ids[0]] })).statusCode).toBe(400);
    expect((await call('POST', `/api/admin/reception/polls/${pollId}/handoff-preview`, handoff, { submissionIds: Array.from({ length: 11 }, () => randomUUID()) })).statusCode).toBe(400);
    const otherPoll = (await pool.query(`INSERT INTO radio_poll(radio_key,program_id,edition_id,slug,question,context,identification_policy,allow_message,mode,starts_at,ends_at,state)
      SELECT radio_key,program_id,edition_id,$2,'Other synthetic question?','',identification_policy,true,'mixed',starts_at,ends_at,'closed' FROM radio_poll WHERE id=$1 RETURNING id`,
      [pollId, `other-${randomUUID()}`])).rows[0].id;
    expect((await call('POST', `/api/admin/reception/polls/${otherPoll}/handoff-preview`, handoff, { submissionIds: [ids[0]] })).statusCode).toBe(404);
    const audit = await pool.query(`SELECT action,metadata FROM admin_audit_log WHERE action='poll.handoff.prepared' AND resource_id=$1`, [pollId]);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].metadata).toMatchObject({ submissionCount: 2, pollId });
    const serialized = JSON.stringify(audit.rows[0].metadata);
    expect(serialized).not.toContain(ids[0]);
    expect(serialized).not.toContain('First private message.');
  });

  it('enforces scoped program access and revokes access with the current session', async () => {
    expect((await call('GET', '/api/admin/reception/polls', scopedHandoff)).json().items).toEqual([]);
    await pool.query(`INSERT INTO radio_program_host(radio_key,program_id,admin_user_id,valid_from)
      VALUES('radio-88',$1,$2,clock_timestamp()-interval '1 hour')`, [programId, scopedHandoff.id]);
    expect((await call('GET', '/api/admin/reception/polls', scopedHandoff)).json().items.map((item: any) => item.id)).toContain(pollId);
    await pool.query(`UPDATE radio_program_host SET active=false WHERE program_id=$1 AND admin_user_id=$2`, [programId, scopedHandoff.id]);
    expect((await call('GET', `/api/admin/reception/polls/${pollId}/submissions`, scopedHandoff)).json().items).toEqual([]);
    await pool.query(`UPDATE admin_session SET revoked_at=clock_timestamp(),revoke_reason='logout' WHERE id=$1`, [handoff.sessionId]);
    expect((await call('GET', '/api/admin/reception/polls', handoff)).statusCode).toBe(401);
  });
});
