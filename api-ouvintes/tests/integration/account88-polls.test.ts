import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
const clerk = vi.hoisted(() => ({ verify: vi.fn(), revalidate: vi.fn() }));
vi.mock('../../src/modules/account88/clerk-adapter.js', () => ({ verifyClerkIdentity: clerk.verify, revalidateClerkIdentity: clerk.revalidate }));
import { env } from '../../src/config/env.js';
import { pool } from '../../src/database/client.js';
import { buildApp } from '../../src/app.js';
import { assertDisposableDatabase } from '../../src/lib/disposable-database.js';
import { completeAccount88Profile } from '../../src/modules/account88/profile-service.js';
import { hashDeviceToken } from '../../src/services/public-session-service.js';
import type { VerifiedClerkIdentity } from '../../src/modules/account88/types.js';
assertDisposableDatabase(process.env.DATABASE_URL!);
const identities = new Map<string, VerifiedClerkIdentity>();
const revoked = new Set<string>();
const origin = 'http://127.0.0.1:8086';
const base = '/api/public/account88';
let app: FastifyInstance, actor: VerifiedClerkIdentity, profileId: string, accountId: string;
let programId:string, startsAt:string, endsAt:string, admin:string, ip=0, cpfSequence=500000000;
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

const device=()=>randomBytes(32).toString('hex');
const adminCall=(method:any,path:string,payload?:any)=>app.inject({method,url:'/api/admin'+path,headers:{authorization:'Bearer '+admin},payload});
async function poll(){
 await pool.query("UPDATE radio_poll SET state='closed' WHERE program_id=$1",[programId]);
 const created=await adminCall('POST',`/programs/${programId}/polls`,{slug:'a88-'+randomUUID(),question:'Synthetic question?',context:'Fixture',mode:'mixed',identificationPolicy:'optional',allowMessage:true,options:['Alpha','Beta'],editionStartsAt:startsAt,editionEndsAt:endsAt,startsAt,endsAt});
 expect(created.statusCode,created.body).toBe(201);
 const published=await adminCall('POST',`/polls/${created.json().id}/publish`,{version:1});
 expect(published.statusCode,published.body).toBe(200);return published.json();
}
function send(p:any,d:string,input:Record<string,unknown>={},id=actor,identified=true){
 return app.inject({method:'POST',url:identified?`${base}/polls/${p.id}/submit`:`/api/public/polls/${p.id}/submit`,
  headers:{authorization:'Bearer '+id.subject,origin,'x-device-token':d},remoteAddress:`10.9.${Math.floor(++ip/250)}.${ip%250+1}`,
  payload:{submissionId:randomUUID(),optionId:p.options[0].id,message:'Synthetic message',identified,privacyAccepted:true,...input}});
}
async function waitForLock(fragment:string){
 for(let i=0;i<150;i++){
  if((await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query ILIKE $1",['%'+fragment+'%'])).rowCount)return;
  await new Promise(r=>setTimeout(r,10));
 }throw Error('Expected database lock wait');
}
beforeAll(async()=>{
 clerk.verify.mockImplementation(async(req:{headers:Record<string,string>})=>{
  const id=identities.get((req.headers.authorization??'').replace(/^Bearer /,''));if(!id||revoked.has(id.subject))throw Error('Invalid session');return id;
 });
 clerk.revalidate.mockImplementation(async(id:VerifiedClerkIdentity)=>{
  const current=identities.get(id.subject);if(!current||revoked.has(id.subject))throw Error('Revoked');return current;
 });
 app=await buildApp();await app.ready();const uid=randomUUID();
 await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role,active) VALUES($1::uuid,'Fixture',$1::text,'unused','viewer',true)",[uid]);
 await pool.query("INSERT INTO admin_user_role(admin_user_id,role_id) SELECT $1,id FROM role WHERE key='admin'",[uid]);
 const sid=(await pool.query("INSERT INTO admin_session(admin_user_id,authz_version,expires_at) VALUES($1,1,now()+interval '1 hour') RETURNING id",[uid])).rows[0].id;
 admin=app.jwt.sign({sub:uid,name:'Fixture',username:uid,role:'viewer',sid,authzVersion:1});
 programId=(await pool.query("INSERT INTO radio_program(radio_key,name,slug) VALUES('radio-88','Synthetic','account88-polls') RETURNING id")).rows[0].id;
 startsAt=new Date(Date.now()-60000).toISOString();endsAt=new Date(Date.now()+3600000).toISOString();
 await pool.query("INSERT INTO radio_program_override(radio_key,program_id,starts_at,ends_at,reason) VALUES('radio-88',$1,$2,$3,'Disposable fixture')",[programId,startsAt,endsAt]);
});
beforeEach(async()=>{revoked.clear();const a=await listener();actor=a.identity;profileId=a.profileId;accountId=a.accountId;});
afterAll(async()=>{await app?.close();await pool.end();});
describe('Account88 identified polls - isolated PostgreSQL',()=>{

 it('backfills legacy and anonymous history without merging or deleting duplicate historical profiles',async()=>{
  const p=await poll();expect((await send(p,device())).statusCode).toBe(200);expect((await send(p,device(),{},actor,false)).statusCode).toBe(200);
  const c=await pool.connect(),schema='backfill_'+randomUUID().replaceAll('-','');
  try{
   await c.query('BEGIN');await c.query('CREATE SCHEMA '+schema);await c.query('SET LOCAL search_path TO '+schema);
   await c.query('CREATE TABLE radio_poll_submission AS SELECT * FROM public.radio_poll_submission WHERE poll_id=$1',[p.id]);
   await c.query('ALTER TABLE radio_poll_submission DROP COLUMN identity_source');
   await c.query('INSERT INTO radio_poll_submission SELECT * FROM radio_poll_submission WHERE identified');
   const before=(await c.query('SELECT * FROM radio_poll_submission ORDER BY identified,id')).rows;
   await c.query(await readFile('database/migrations/0044_poll_account_identity.sql','utf8'));
   const after=(await c.query('SELECT * FROM radio_poll_submission ORDER BY identified,id')).rows;
   expect(after.map(({identity_source,...row})=>row)).toEqual(before);
   expect(after.map(row=>row.identity_source)).toEqual(['device','legacy_profile','legacy_profile']);
   expect(after[0].listener_profile_id).toBeNull();
   await c.query("UPDATE radio_poll_submission SET identity_source='account88' WHERE identified AND ctid=(SELECT ctid FROM radio_poll_submission WHERE identified LIMIT 1)");
   await expect(c.query("UPDATE radio_poll_submission SET identity_source='account88' WHERE identified")).rejects.toMatchObject({code:'23505'});
  }finally{await c.query('ROLLBACK');c.release();}
 });
 it('enforces profile uniqueness across devices without creating profiles',async()=>{
  const p=await poll(),before=Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count);
  const replies=await Promise.all([send(p,device()),send(p,device())]);
  expect(replies.map(r=>r.statusCode).sort()).toEqual([200,409]);
  const rows=(await pool.query('SELECT * FROM radio_poll_submission WHERE poll_id=$1',[p.id])).rows;
  expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({listener_profile_id:profileId,identity_source:'account88',display_name:'Synthetic Listener',neighborhood:'Centro'});
  expect(Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count)-before).toBe(0);
  const another=await poll();expect((await send(another,device())).statusCode).toBe(200);
 });
 it('keeps anonymous submission unlinked after login on that device',async()=>{
  const p=await poll(),d=device();const first=await send(p,d,{},actor,false);expect(first.statusCode,first.body).toBe(200);
  expect((await send(p,d)).statusCode).toBe(409);
  expect((await pool.query('SELECT listener_profile_id,identity_source FROM radio_poll_submission WHERE poll_id=$1',[p.id])).rows).toEqual([{listener_profile_id:null,identity_source:'device'}]);
 });
 it('blocks another account on a shared device but permits it on a different device',async()=>{
  const p=await poll(),d=device();expect((await send(p,d)).statusCode).toBe(200);
  const other=await listener();expect((await send(p,d,{},other.identity)).statusCode).toBe(409);
  expect((await send(p,device(),{},other.identity)).statusCode).toBe(200);
  expect((await pool.query('SELECT count(*)::int AS n FROM radio_poll_submission WHERE poll_id=$1',[p.id])).rows[0].n).toBe(2);
 });
 it('returns the identical receipt on retry, rejects conflicts and never adds contact to messages',async()=>{
  const p=await poll(),d=device(),submissionId=randomUUID();const first=await send(p,d,{submissionId});expect(first.statusCode,first.body).toBe(200);
  await pool.query("UPDATE radio_poll SET state='closed' WHERE id=$1",[p.id]);
  const retry=await send(p,d,{submissionId});expect(retry.json()).toEqual(first.json());
  expect((await send(p,d,{submissionId,message:'Changed'})).statusCode).toBe(409);
  expect((await send(p,device(),{submissionId})).statusCode).toBe(409);
  const message=await adminCall('GET','/participations/'+first.json().messageId);expect(message.statusCode).toBe(200);
  expect(message.json()).toMatchObject({displayName:'Synthetic Listener',neighborhood:'Centro'});
  for(const privateField of ['cpf','email','phone','publicAccountId'])expect(message.json()).not.toHaveProperty(privateField);
 });
 it('preserves the public polls product gate for the new endpoint',async()=>{
  const p=await poll(),enabled=env.PUBLIC_POLLS_ENABLED;
  try{env.PUBLIC_POLLS_ENABLED=false;expect((await send(p,device())).statusCode).toBe(404);}
  finally{env.PUBLIC_POLLS_ENABLED=enabled;}
 });
 it('requires explicit identification, valid device, complete profile and strict body',async()=>{
  const p=await poll();expect((await send(p,device(),{identified:false})).statusCode).toBe(400);
  expect((await send(p,'bad')).statusCode).toBe(400);
  expect((await send(p,device(),{profileId})).statusCode).toBe(400);
  expect((await send(p,device(),{privacyAccepted:false})).statusCode).toBe(400);
  expect((await send(p,device(),{},identity())).statusCode).toBe(401);
  await pool.query("UPDATE listener_profile SET status='blocked' WHERE id=$1",[profileId]);expect((await send(p,device())).statusCode).toBe(401);
 });
 it('closes the old identification paths while anonymous requests ignore invalid Clerk sessions',async()=>{
  const p=await poll(),d=device();
  const old=await app.inject({method:'POST',url:`/api/public/polls/${p.id}/identity`,headers:{'x-device-token':d},payload:{}});
  expect(old.statusCode).toBe(409);expect(old.json().code).toBe('ACCOUNT88_IDENTIFICATION_REQUIRED');
  const oldSubmit=await app.inject({method:'POST',url:`/api/public/polls/${p.id}/submit`,headers:{'x-device-token':d},payload:{submissionId:randomUUID(),optionId:p.options[0].id,identified:true,privacyAccepted:true}});
  expect(oldSubmit.statusCode).toBe(409);
  revoked.add(actor.subject);expect((await send(p,d,{},actor,false)).statusCode).toBe(200);
 });
 it.each(['revoked','replaced'])('revalidates %s sessions after waiting on the poll',async(mode)=>{
  const p=await poll(),c=await pool.connect();try{
   await c.query('BEGIN');await c.query('SELECT id FROM radio_poll WHERE id=$1 FOR UPDATE',[p.id]);
   const request=Promise.resolve(send(p,device()));await waitForLock('SELECT id FROM radio_poll');
   if(mode==='revoked')revoked.add(actor.subject);else identities.set(actor.subject,{...actor,sessionId:'sess_replaced'});
   await c.query('COMMIT');expect((await request).statusCode).toBe(401);
   expect((await pool.query('SELECT count(*)::int AS n FROM radio_poll_submission WHERE poll_id=$1',[p.id])).rows[0].n).toBe(0);
  }finally{await c.query('ROLLBACK');c.release();}
 });
 it('rechecks the poll window after waiting for its lock',async()=>{
  const p=await poll(),c=await pool.connect();try{
   await c.query('BEGIN');await c.query('SELECT id FROM radio_poll WHERE id=$1 FOR UPDATE',[p.id]);
   const request=Promise.resolve(send(p,device()));await waitForLock('SELECT id FROM radio_poll');
   await c.query("UPDATE radio_poll SET state='closed' WHERE id=$1",[p.id]);await c.query('COMMIT');
   expect((await request).statusCode).toBe(409);
  }finally{await c.query('ROLLBACK');c.release();}
 });
});
