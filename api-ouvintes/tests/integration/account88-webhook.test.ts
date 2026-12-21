import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
const clerk=vi.hoisted(()=>({verify:vi.fn(),revalidate:vi.fn(),state:vi.fn()}));
vi.mock('../../src/modules/account88/clerk-adapter.js',()=>({verifyClerkIdentity:clerk.verify,revalidateClerkIdentity:clerk.revalidate,getClerkUserAccessState:clerk.state}));
import {env} from '../../src/config/env.js';
import {pool} from '../../src/database/client.js';
import {buildApp} from '../../src/app.js';
import {assertDisposableDatabase} from '../../src/lib/disposable-database.js';
import {completeAccount88Profile} from '../../src/modules/account88/profile-service.js';
import {setPromotionRules,enrollPromotionWithProof} from '../../src/services/promotion-service.js';
import {createClerkAuthProof,resolveAccount88} from '../../src/modules/account88/repository.js';
import {reconcileAccount88} from '../../src/modules/account88/webhook-service.js';
import type {VerifiedClerkIdentity} from '../../src/modules/account88/types.js';
assertDisposableDatabase(process.env.DATABASE_URL!);
const signingSecret='whsec_'+Buffer.from('plan026-only-synthetic-signing-material').toString('base64');
const origin='http://127.0.0.1:8086',base='/api/public/account88';
const identities=new Map<string,VerifiedClerkIdentity>(),revoked=new Set<string>();
let app:FastifyInstance,actor:VerifiedClerkIdentity,profileId:string,accountId:string,campaignId:string,slug:string,adminId:string,sequence=700000000;
function cpf(){let v=String(++sequence);for(let size=9;size<11;size++){const sum=[...v].reduce((n,d,i)=>n+Number(d)*(size+1-i),0);v+=String((sum*10%11)%10);}return v;}
function identity(){const value={issuer:process.env.ACCOUNT88_CLERK_ISSUER!,subject:'user_'+randomUUID(),sessionId:'sess_'+randomUUID(),verifiedEmail:randomUUID()+'@example.test'};identities.set(value.subject,value);return value;}
async function listener(){const id=identity();const profile=await completeAccount88Profile(id,{name:'Synthetic listener',neighborhood:'Centro',city:'Test city',phone:'24999999999',cpf:cpf(),privacyAccepted:true});const account=(await pool.query('SELECT id FROM listener_account WHERE listener_profile_id=$1',[profile.id])).rows[0].id as string;return{id,profileId:profile.id,accountId:account};}
async function campaign(){const key='webhook-'+randomUUID();const id=(await pool.query(`INSERT INTO campaign(slug,name,title,description,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Synthetic','Synthetic','Fixture','draft',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 day','fixture','/privacidade') RETURNING id`,[key])).rows[0].id as string;await setPromotionRules(id,{expectedVersion:0,regulation:'Regulamento sintetico aprovado com texto de teste.',externalRequirements:'',enrollmentEnabled:true},adminId);await pool.query("UPDATE campaign SET status='active' WHERE id=$1",[id]);return{id,slug:key};}
function apiHeaders(id=actor){return{authorization:'Bearer '+id.subject,origin};}
function signed(value:unknown,id='msg_'+randomUUID(),rawOverride?:string){const raw=rawOverride??JSON.stringify(value,null,2),timestamp=Math.floor(Date.now()/1000).toString();const signature=createHmac('sha256',Buffer.from(signingSecret.slice(6),'base64')).update(`${id}.${timestamp}.${raw}`).digest('base64');return{raw,headers:{'content-type':'application/json','svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature}};}
function event(type:string,subject=actor.subject,timestamp=Date.now()){return{object:'event',type,timestamp,instance_id:'ins_synthetic',event_attributes:{http_request:{client_ip:'127.0.0.1',user_agent:'fixture'}},data:{id:subject,updated_at:timestamp,first_name:'synthetic only',email_addresses:[{email_address:'never-store@example.test'}]}};}
function deliver(value:unknown,id?:string){const packet=signed(value,id);return app.inject({method:'POST',url:'/api/webhooks/account88',headers:packet.headers,payload:packet.raw});}
beforeAll(async()=>{
 env.ACCOUNT88_CLERK_WEBHOOK_SIGNING_SECRET=signingSecret;
 clerk.verify.mockImplementation(async(req:{headers:Record<string,string>})=>{const id=identities.get((req.headers.authorization??'').replace(/^Bearer /,''));if(!id||revoked.has(id.subject))throw Error('Invalid fixture session');return id;});
 clerk.revalidate.mockImplementation(async(id:VerifiedClerkIdentity)=>{const current=identities.get(id.subject);if(!current||revoked.has(id.subject))throw Error('Revoked fixture session');return current;});
 clerk.state.mockResolvedValue('active');app=await buildApp();await app.ready();
 adminId=(await pool.query("INSERT INTO admin_user(name,username,password_hash) VALUES('Webhook fixture',$1,'synthetic') RETURNING id",[randomUUID()])).rows[0].id;
});
beforeEach(async()=>{revoked.clear();clerk.state.mockReset().mockResolvedValue('active');const user=await listener();actor=user.id;profileId=user.profileId;accountId=user.accountId;const item=await campaign();campaignId=item.id;slug=item.slug;});
afterAll(async()=>{await app?.close();await pool.end();});
describe('Account88 signed provider events - isolated PostgreSQL',()=>{
 it('requires a valid signature over the exact raw body and never creates a profile',async()=>{
  const packet=signed(event('user.created','user_unknown'));const invalid=await app.inject({method:'POST',url:'/api/webhooks/account88',headers:packet.headers,payload:packet.raw+' '});expect(invalid.statusCode).toBe(400);
  expect((await pool.query('SELECT count(*)::int AS n FROM public_account_webhook_event')).rows[0].n).toBe(0);
  const before=Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count);const valid=await app.inject({method:'POST',url:'/api/webhooks/account88',headers:packet.headers,payload:packet.raw});expect(valid.statusCode,valid.body).toBe(200);
  expect(Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count)).toBe(before);expect((await pool.query("SELECT count(*)::int AS n FROM public_account_credential WHERE subject='user_unknown'")).rows[0].n).toBe(0);
 });
 it('deduplicates concurrent deletion and preserves profile and promotion receipts',async()=>{
  const receipt=await enrollPromotionWithProof(await createClerkAuthProof(actor),slug,{ruleVersion:1,accepted:true});const profile=(await pool.query('SELECT * FROM listener_profile WHERE id=$1',[profileId])).rows;
  const payload=event('user.deleted'),id='msg_'+randomUUID(),replies=await Promise.all(Array.from({length:6},()=>deliver(payload,id)));for(const reply of replies)expect(reply.statusCode,reply.body).toBe(200);expect(replies.filter(reply=>!reply.json().duplicate)).toHaveLength(1);
  expect((await pool.query('SELECT * FROM listener_profile WHERE id=$1',[profileId])).rows).toEqual(profile);expect((await pool.query('SELECT receipt,registration_number::text AS number FROM promotion_entry WHERE listener_profile_id=$1',[profileId])).rows).toEqual([{receipt:receipt.receipt,number:receipt.registrationNumber}]);
  expect((await app.inject({url:base+'/me',headers:apiHeaders()})).json()).toMatchObject({state:'blocked',profile:null});await expect(createClerkAuthProof(actor)).rejects.toMatchObject({statusCode:401});
 });
 it('ignores old updates after deletion and never copies provider email into the listener profile',async()=>{
  const stored=(await pool.query('SELECT email_normalized FROM listener_account WHERE id=$1',[accountId])).rows[0];expect((await deliver(event('user.deleted'))).statusCode).toBe(200);
  expect((await deliver(event('user.updated',actor.subject,Date.now()-5000))).statusCode).toBe(200);expect((await app.inject({url:base+'/me',headers:apiHeaders()})).json()).toMatchObject({state:'blocked',profile:null});expect((await pool.query('SELECT email_normalized FROM listener_account WHERE id=$1',[accountId])).rows[0]).toEqual(stored);
 });
 it('uses current provider state and does not let a benign update reopen local blocking',async()=>{
  clerk.state.mockResolvedValueOnce('blocked');expect((await deliver(event('user.updated'))).statusCode).toBe(200);expect((await app.inject({url:base+'/me',headers:apiHeaders()})).json()).toMatchObject({state:'blocked',profile:null});
  clerk.state.mockResolvedValue('active');expect((await deliver(event('user.updated'))).statusCode).toBe(200);expect((await app.inject({url:base+'/me',headers:apiHeaders()})).json()).toMatchObject({state:'blocked',profile:null});
 });
 it('stores unknown deleted subjects as tombstones without creating business profiles',async()=>{
  const subject='user_deleted_before_login_'+randomUUID(),before=Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count);expect((await deliver(event('user.deleted',subject))).statusCode).toBe(200);
  expect((await pool.query('SELECT state FROM public_account_provider_state WHERE subject=$1',[subject])).rows[0]).toMatchObject({state:'deleted'});expect(Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count)).toBe(before);await expect(resolveAccount88({issuer:actor.issuer,subject,sessionId:'sess_late',verifiedEmail:'late@example.test'})).rejects.toMatchObject({statusCode:401});
 });
 it('ignores out-of-order user updates after a newer blocking event',async()=>{
  const newer=event('user.updated',actor.subject,Date.now()+60_000);clerk.state.mockResolvedValueOnce('blocked');expect((await deliver(newer)).statusCode).toBe(200);
  clerk.state.mockResolvedValueOnce('active');const older=await deliver(event('user.updated',actor.subject,Date.now()-60_000));expect(older.statusCode).toBe(200);expect(older.json()).toEqual({duplicate:true});
  expect((await pool.query('SELECT state,event_timestamp FROM public_account_provider_state WHERE subject=$1',[actor.subject])).rows[0].state).toBe('blocked');expect((await app.inject({url:base+'/me',headers:apiHeaders()})).json()).toMatchObject({state:'blocked',profile:null});
 });
 it('reconciles from current provider state without reopening closed accounts',async()=>{
  const publicId=(await pool.query('SELECT public_account_id FROM listener_account WHERE id=$1',[accountId])).rows[0].public_account_id;clerk.state.mockResolvedValue('blocked');await reconcileAccount88(publicId);
  expect((await app.inject({url:base+'/me',headers:apiHeaders()})).json()).toMatchObject({state:'blocked',profile:null});clerk.state.mockResolvedValue('active');await reconcileAccount88(publicId);
  expect((await pool.query('SELECT state FROM public_account WHERE id=$1',[publicId])).rows[0].state).toBe('blocked');
  await pool.query("UPDATE public_account SET state='closed' WHERE id=$1",[publicId]);clerk.state.mockResolvedValue('active');await reconcileAccount88(publicId);expect((await pool.query('SELECT state FROM public_account WHERE id=$1',[publicId])).rows[0].state).toBe('closed');
 });
 it('returns retryable failure on provider timeout without marking the event delivered',async()=>{
  const payload=event('user.updated'),id='msg_'+randomUUID();clerk.state.mockRejectedValueOnce(Error('synthetic provider timeout'));const failure=await deliver(payload,id);expect(failure.statusCode).toBe(503);expect(failure.body).not.toContain('synthetic provider timeout');expect((await pool.query('SELECT count(*)::int AS n FROM public_account_webhook_event WHERE event_id=$1',[id])).rows[0].n).toBe(0);expect((await deliver(payload,id)).statusCode).toBe(200);
 });
});
