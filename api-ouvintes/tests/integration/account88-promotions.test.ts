import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
const clerk = vi.hoisted(() => ({ verify: vi.fn(), revalidate: vi.fn() }));
vi.mock('../../src/modules/account88/clerk-adapter.js', () => ({ verifyClerkIdentity: clerk.verify, revalidateClerkIdentity: clerk.revalidate }));
import { pool } from '../../src/database/client.js';
import { buildApp } from '../../src/app.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import { completeAccount88Profile } from '../../src/modules/account88/profile-service.js';
import { setPromotionRules } from '../../src/services/promotion-service.js';
import type { VerifiedClerkIdentity } from '../../src/modules/account88/types.js';
assertDisposableDatabase(process.env.DATABASE_URL!);
const identities = new Map<string, VerifiedClerkIdentity>();
const revoked = new Set<string>();
const origin = 'http://127.0.0.1:8086';
const base = '/api/public/account88';
let app: FastifyInstance, actor: VerifiedClerkIdentity, profileId: string, accountId: string;
let campaignId: string, slug: string, adminId: string, cpfSequence = 400000000;
function cpf() {
  let value = String(++cpfSequence);
  for (let size = 9; size < 11; size++) {
    const sum = [...value].reduce((n, digit, i) => n + Number(digit) * (size + 1 - i), 0);
    value += String((sum * 10 % 11) % 10);
  }
  return value;
}
function identity() {
  const id = { issuer: process.env.ACCOUNT88_CLERK_ISSUER!, subject: 'user_'+randomUUID(), sessionId: 'sess_'+randomUUID(), verifiedEmail: randomUUID()+'@example.test' };
  identities.set(id.subject, id); return id;
}
async function listener() {
  const id = identity();
  const profile = await completeAccount88Profile(id, { name: 'Synthetic Listener', neighborhood: 'Centro', city: 'Test City', phone: '24999999999', cpf: cpf(), privacyAccepted: true });
  const account = (await pool.query('SELECT id FROM listener_account WHERE listener_profile_id=$1',[profile.id])).rows[0].id as string;
  return { identity: id, profileId: profile.id, accountId: account };
}
async function campaign() {
  const key = 'account88-'+randomUUID();
  const id = (await pool.query(`INSERT INTO campaign(slug,name,title,description,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url)
    VALUES($1,'Synthetic','Synthetic','Fixture','draft',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 day','fixture','/privacidade') RETURNING id`,[key])).rows[0].id as string;
  await setPromotionRules(id,{ expectedVersion:0, regulation:'Regulamento sintetico aprovado para teste.', externalRequirements:'', enrollmentEnabled:true },adminId);
  await pool.query("UPDATE campaign SET status='active' WHERE id=$1",[id]);
  return { id, slug:key };
}
function headers(id = actor) { return { authorization:'Bearer '+id.subject, origin }; }
function enter(id=actor, key=slug, body:Record<string,unknown>={ ruleVersion:1, accepted:true }) {
  return app.inject({ method:'POST', url:`${base}/promotions/${key}/entries`, headers:headers(id), payload:body });
}
async function waitForLock(fragment: string) {
  for(let i=0;i<150;i++) {
    if((await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query ILIKE $1",['%'+fragment+'%'])).rowCount) return;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  throw Error('Request did not wait for the controlled database lock');
}
beforeAll(async()=>{
  clerk.verify.mockImplementation(async(req:{headers:Record<string,string>})=>{
    const id=identities.get((req.headers.authorization??'').replace(/^Bearer /,''));
    if(!id||revoked.has(id.subject))throw Error('invalid synthetic session'); return id;
  });
  clerk.revalidate.mockImplementation(async(id:VerifiedClerkIdentity)=>{
    const current=identities.get(id.subject); if(!current||revoked.has(id.subject))throw Error('revoked synthetic session'); return current;
  });
  app=await buildApp(); await app.ready();
  adminId=(await pool.query("INSERT INTO admin_user(name,username,password_hash) VALUES('Synthetic',$1,'fixture') RETURNING id",[randomUUID()])).rows[0].id;
});
beforeEach(async()=>{
  revoked.clear(); const user=await listener(); actor=user.identity; profileId=user.profileId; accountId=user.accountId;
  const item=await campaign(); campaignId=item.id; slug=item.slug;
});
afterAll(async()=>{await app?.close();await pool.end();});
describe('Account88 promotions - isolated PostgreSQL',()=>{
  it('serializes concurrent admitted Clerk requests into one stable receipt and number',async()=>{
    // The account budget admits five requests per minute; keep this concurrency
    // proof within the configured limit and exercise 429 separately in abuse tests.
    const replies=await Promise.all(Array.from({length:5},()=>enter()));
    for(const reply of replies)expect([200,201],reply.body).toContain(reply.statusCode);
    const receipts=replies.map(reply=>reply.json());
    expect(new Set(receipts.map(r=>r.receipt)).size).toBe(1);
    expect(new Set(receipts.map(r=>r.registrationNumber))).toEqual(new Set(['1']));
    expect(receipts.filter(r=>r.created)).toHaveLength(1);
    expect((await pool.query('SELECT count(*)::int AS n FROM promotion_entry WHERE campaign_id=$1',[campaignId])).rows[0].n).toBe(1);
    expect((await pool.query('SELECT count(*)::int AS n FROM campaign_participation WHERE campaign_id=$1',[campaignId])).rows[0].n).toBe(1);
  });
  it('keeps numbering per promotion and private entry pages bound to the authenticated profile',async()=>{
    const first=await enter(); expect(first.statusCode,first.body).toBe(201);
    const next=await campaign(); const second=await enter(actor,next.slug); expect(second.statusCode,second.body).toBe(201);
    expect(second.json().registrationNumber).toBe('1'); expect(second.json().receipt).not.toBe(first.json().receipt);
    const mine=await app.inject({method:'GET',url:base+'/promotion-entries?page=1&pageSize=50',headers:headers()});
    expect(mine.statusCode,mine.body).toBe(200); expect(mine.json().data).toHaveLength(2);
    const other=await listener();
    const theirs=await app.inject({method:'GET',url:base+'/promotion-entries',headers:headers(other.identity)});
    expect(theirs.statusCode,theirs.body).toBe(200); expect(theirs.json().data).toEqual([]);
    const injected=await app.inject({method:'GET',url:base+'/promotion-entries?profileId='+profileId,headers:headers(other.identity)});
    expect(injected.statusCode).toBe(400);
  });
  it('rejects stale regulation, unaccepted terms, owner injection, onboarding and blocked profiles without entries',async()=>{
    expect((await enter(actor,slug,{ruleVersion:1,accepted:false})).statusCode).toBe(400);
    expect((await enter(actor,slug,{ruleVersion:1,accepted:true,profileId})).statusCode).toBe(400);
    const pending=identity(); expect((await enter(pending)).statusCode).toBe(401);
    const stale=await enter(actor,slug,{ruleVersion:2,accepted:true}); expect(stale.statusCode,stale.body).toBe(409); expect(stale.json().code).toBe('RULE_VERSION_CONFLICT');
    await pool.query("UPDATE listener_profile SET status='blocked' WHERE id=$1",[profileId]);
    expect((await enter()).statusCode).toBe(401);
    expect((await pool.query('SELECT count(*)::int AS n FROM promotion_entry WHERE campaign_id=$1',[campaignId])).rows[0].n).toBe(0);
  });
  it('revalidates the campaign window after waiting on its lock',async()=>{
    const blocker=await pool.connect();
    try{
      await blocker.query('BEGIN'); await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE',[campaignId]);
      const pending=enter(); await waitForLock('campaign');
      await blocker.query("UPDATE campaign SET ends_at=clock_timestamp()-interval '1 minute' WHERE id=$1",[campaignId]);
      await blocker.query('COMMIT'); const reply=await pending;
      expect(reply.statusCode,reply.body).toBe(409);expect(reply.json().code).toBe('PROMOTION_CLOSED');
      expect((await pool.query('SELECT count(*)::int AS n FROM promotion_entry WHERE campaign_id=$1',[campaignId])).rows[0].n).toBe(0);
    }finally{await blocker.query('ROLLBACK');blocker.release();}
  });
  it('rejects an old regulation when the published version changes during a campaign lock wait',async()=>{
    const blocker=await pool.connect();
    try{
      await blocker.query('BEGIN');await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE',[campaignId]);
      const pending=enter();await waitForLock('campaign');
      await blocker.query(`INSERT INTO promotion_rule(campaign_id,version,regulation,external_requirements,created_by)
        VALUES($1,2,'Novo regulamento sintetico com mais de vinte caracteres.','',$2)`,[campaignId,adminId]);
      await blocker.query('UPDATE promotion_policy SET current_version=2 WHERE campaign_id=$1',[campaignId]);
      await blocker.query('COMMIT');const reply=await pending;
      expect(reply.statusCode,reply.body).toBe(409);expect(reply.json().code).toBe('RULE_VERSION_CONFLICT');
      expect((await pool.query('SELECT count(*)::int AS n FROM promotion_entry WHERE campaign_id=$1',[campaignId])).rows[0].n).toBe(0);
    }finally{await blocker.query('ROLLBACK');blocker.release();}
  });
  it.each(['revoked','replaced'] as const)('rejects a %s Clerk session after waiting on the account lock',async(mode)=>{
    const blocker=await pool.connect();
    try{
      await blocker.query('BEGIN');await blocker.query('SELECT id FROM listener_account WHERE id=$1 FOR UPDATE',[accountId]);
      const pending=enter();await waitForLock('listener_account');
      if(mode==='revoked')revoked.add(actor.subject);
      else identities.set(actor.subject,{...actor,sessionId:'sess_'+randomUUID()});
      await blocker.query('COMMIT');const reply=await pending;
      expect(reply.statusCode,reply.body).toBe(401);
      expect((await pool.query('SELECT count(*)::int AS n FROM promotion_entry WHERE campaign_id=$1',[campaignId])).rows[0].n).toBe(0);
    }finally{await blocker.query('ROLLBACK');blocker.release();}
  });
});
