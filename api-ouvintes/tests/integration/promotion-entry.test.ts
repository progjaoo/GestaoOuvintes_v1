import { beforeAll,afterAll,beforeEach,describe,it,expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { resetListenerPassword } from '../../src/services/listener-account-service.js';
import { pool } from '../../src/database/client.js';
import { hashListenerToken, opaqueToken, csrfForToken } from '../../src/lib/listener-security.js';
import { enrollPromotion,setPromotionRules,getPublicPromotion,rejectProtectedLegacyCampaign } from '../../src/services/promotion-service.js';
const suite=process.env.RUN_PROMOTION_TESTS==='true'?describe:describe.skip;
suite('promotion rules and authenticated entries - disposable PostgreSQL',()=>{
 let admin:string,campaign:string,slug:string,profile:string,account:string,token:string,native:string;
 const rules={expectedVersion:0,regulation:'Regulamento sintetico aprovado para teste.',externalRequirements:'Seguir Instagram: conferencia manual do contemplado.',enrollmentEnabled:true};
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL!);
  if(url.hostname!=='127.0.0.1'||url.pathname!=='/plan016_promotions_test')throw Error('Dedicated disposable promotions DB required');
 });
 beforeEach(async()=>{
  slug='test-'+randomUUID();
  admin=(await pool.query("INSERT INTO admin_user(name,username,password_hash) VALUES('Synthetic',$1,'fixture') RETURNING id",[randomUUID()])).rows[0].id;
  campaign=(await pool.query(`INSERT INTO campaign(slug,name,title,description,status,starts_at,ends_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Synthetic','Synthetic','Fixture','draft',now()-interval '1 hour',now()+interval '1 day','fixture','/privacidade') RETURNING id`,[slug])).rows[0].id;
  profile=(await pool.query("INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES('Synthetic','Centro','Test City','24999999999') RETURNING id")).rows[0].id;
  account=(await pool.query(`INSERT INTO listener_account(listener_profile_id,email_normalized,password_hash,email_verified_at,cpf_lookup,cpf_ciphertext,cpf_last_two,origin,status) VALUES($1,$2,'fixture',now(),$3,'synthetic-ciphertext','25','web','active') RETURNING id`,[profile,randomUUID()+'@example.test',randomUUID()])).rows[0].id;
  token=opaqueToken();native=opaqueToken();
  for(const [value,transport] of [[token,'web'],[native,'native']])await pool.query("INSERT INTO listener_account_session(account_id,token_hash,transport,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[account,hashListenerToken(value!),transport]);
 });
 afterAll(()=>pool.end());
 async function activate(){await setPromotionRules(campaign,rules,admin);await pool.query("UPDATE campaign SET status='active' WHERE id=$1",[campaign]);}
 it('HTTP enforces cookie Origin/CSRF, strict body and native bearer',async()=>{
  await activate();const {buildApp}=await import('../../src/app.js');const app=await buildApp();
  const url='/api/public/listener-account/promotions/'+slug+'/entries';
  const headers={'x-listener-client':'web',origin:'http://127.0.0.1:8086','x-listener-proxy-authorization':process.env.LISTENER_WEB_PROXY_SECRET!,'x-listener-client-ip':'127.0.0.1',cookie:'radio88_listener='+token,'x-csrf-token':csrfForToken(token)};
  const payload={ruleVersion:1,accepted:true};
  try{
   expect((await app.inject({method:'POST',url,headers:{...headers,origin:'https://evil.example'},payload})).statusCode).toBe(403);
   expect((await app.inject({method:'POST',url,headers:{...headers,'x-csrf-token':'wrong'},payload})).statusCode).toBe(403);
   expect((await app.inject({method:'POST',url,headers,payload:{...payload,profileId:profile}})).statusCode).toBe(400);
   const legacyPayload={name:'Synthetic',neighborhood:'Centro',city:'Test City',phone:'24999999999',submissionToken:randomUUID(),privacyNoticeVersion:'fixture',privacyAcknowledged:true,marketingOptIn:false};
   const legacy=await app.inject({method:'POST',url:'/api/public/listener-registrations',payload:{...legacyPayload,campaignSlug:slug,source:'institutional_web'}});
   expect(legacy.statusCode,legacy.body).toBe(409);expect(legacy.json().code).toBe('AUTHENTICATED_PROMOTION_REQUIRED');
   const legacyJoin=await app.inject({method:'POST',url:'/api/public/listeners/register-and-participate',headers:{'x-device-token':'synthetic-device-token-longer-than-thirty-two-characters'},payload:{...legacyPayload,campaignId:campaign,source:'web'}});
   expect(legacyJoin.statusCode,legacyJoin.body).toBe(409);
   const legacyKnown=await app.inject({method:'POST',url:'/api/public/campaigns/'+campaign+'/participations',headers:{'x-device-token':'synthetic-device-token-longer-than-thirty-two-characters'},payload:{source:'web'}});
   expect(legacyKnown.statusCode,legacyKnown.body).toBe(409);
   const web=await app.inject({method:'POST',url,headers,payload});expect(web.statusCode,web.body).toBe(201);
   const appReply=await app.inject({method:'POST',url,headers:{'x-listener-client':'native',authorization:'Bearer '+native},payload});
   expect(appReply.statusCode,appReply.body).toBe(200);expect(appReply.json().receipt).toBe(web.json().receipt);
  }finally{await app.close();}
 });
 it('preserves legacy campaigns and only opts in empty drafts; versions have history',async()=>{
  expect((await pool.query('SELECT 1 FROM promotion_policy WHERE campaign_id=$1',[campaign])).rowCount).toBe(0);
  await rejectProtectedLegacyCampaign(campaign);
  await setPromotionRules(campaign,rules,admin);
  await setPromotionRules(campaign,{...rules,expectedVersion:1,regulation:'Segunda versao sintetica do regulamento.'},admin);
  expect((await pool.query('SELECT version FROM promotion_rule WHERE campaign_id=$1 ORDER BY version',[campaign])).rows.map(r=>r.version)).toEqual([1,2]);
  await expect(setPromotionRules(campaign,rules,admin)).rejects.toMatchObject({code:'RULE_VERSION_CONFLICT'});
  await pool.query("UPDATE campaign SET status='active' WHERE id=$1",[campaign]);
  expect((await getPublicPromotion(slug)).externalVerification).toBe('manual_by_marketing');
 });
 it('one entry per profile under web/native concurrency, stable receipt and expo source',async()=>{
  await activate();
  const results=await Promise.all(Array.from({length:8},(_,i)=>enrollPromotion(i%2?token:native,i%2?'web':'native',slug,{ruleVersion:1,accepted:true})));
  expect(new Set(results.map(r=>r.receipt)).size).toBe(1);expect(results.filter(r=>r.created)).toHaveLength(1);
  expect(results[0]?.registrationNumber).toBe('1');
  const source=(await pool.query('SELECT source FROM campaign_participation WHERE campaign_id=$1',[campaign])).rows[0].source;expect(['web','expo']).toContain(source);
  await expect(setPromotionRules(campaign,{...rules,expectedVersion:1},admin)).rejects.toMatchObject({code:'PROMOTION_RULES_FROZEN'});
  await expect(pool.query("UPDATE campaign SET terms_url='/changed' WHERE id=$1",[campaign])).rejects.toMatchObject({code:'23514'});
 });
 it('blocks both legacy database tables, including deferred guard; legacy service rejects',async()=>{
  await activate();await expect(rejectProtectedLegacyCampaign(campaign)).rejects.toMatchObject({code:'AUTHENTICATED_PROMOTION_REQUIRED'});
  await expect(pool.query("INSERT INTO campaign_participation(campaign_id,listener_profile_id,source) VALUES($1,$2,'web')",[campaign,profile])).rejects.toMatchObject({code:'23514'});
  await expect(pool.query(`INSERT INTO listener_registration(campaign_id,name,neighborhood,city,submission_token,privacy_notice_version,privacy_acknowledged_at) VALUES($1,'Synthetic','Centro','Test City',$2,'fixture',now())`,[campaign,randomUUID()])).rejects.toMatchObject({code:'23514'});
  expect((await pool.query('SELECT 1 FROM campaign_participation WHERE campaign_id=$1',[campaign])).rowCount).toBe(0);
 });
 it('rejects stale regulation and closed/archived campaigns without writing',async()=>{
  await activate();await expect(enrollPromotion(token,'web',slug,{ruleVersion:2,accepted:true})).rejects.toMatchObject({code:'RULE_VERSION_CONFLICT'});
  await pool.query("UPDATE campaign SET archived_at=now() WHERE id=$1",[campaign]);
  await expect(enrollPromotion(token,'web',slug,{ruleVersion:1,accepted:true})).rejects.toMatchObject({code:'PROMOTION_CLOSED'});
 });
 it('real password reset queued before enrollment revokes the waiting session',async()=>{
  await activate();const resetToken=opaqueToken();
  await pool.query("INSERT INTO listener_account_token(account_id,token_hash,kind,expires_at) VALUES($1,$2,'reset',now()+interval '1 hour')",[account,hashListenerToken(resetToken)]);
  const blocker=await pool.connect();let reset:Promise<void>|undefined;
  try{
   await blocker.query('BEGIN');await blocker.query('SELECT id FROM listener_account WHERE id=$1 FOR UPDATE',[account]);
   reset=resetListenerPassword(resetToken,'synthetic new secure passphrase');
   let waiting=false;
   for(let i=0;i<200;i++){
    const row=(await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'SELECT * FROM listener_account WHERE id=$1%FOR UPDATE'")).rowCount;
    if(row){waiting=true;break;}
    await new Promise(resolve=>setTimeout(resolve,10));
   }
   expect(waiting).toBe(true);
   const pending=enrollPromotion(token,'web',slug,{ruleVersion:1,accepted:true});
   const rejected=expect(pending).rejects.toMatchObject({code:'LISTENER_SESSION_INVALID'});
   await blocker.query('COMMIT');await reset;await rejected;
   expect((await pool.query('SELECT 1 FROM promotion_entry WHERE campaign_id=$1',[campaign])).rowCount).toBe(0);
  }finally{await blocker.query('ROLLBACK');blocker.release();await reset;}
 });
 it('reset/revocation wins account lock: queued enrollment revalidates session and rolls back',async()=>{
  await activate();const blocker=await pool.connect();
  try {
   await blocker.query('BEGIN');await blocker.query('SELECT id FROM listener_account WHERE id=$1 FOR UPDATE',[account]);
   const pending=enrollPromotion(token,'web',slug,{ruleVersion:1,accepted:true});
   const rejected=expect(pending).rejects.toMatchObject({code:'LISTENER_SESSION_INVALID'});
   // Same account/session lock order and session invalidation used by password reset.
   await blocker.query('UPDATE listener_account_session SET revoked_at=clock_timestamp() WHERE account_id=$1',[account]);
   await blocker.query('COMMIT');await rejected;
   expect((await pool.query('SELECT 1 FROM promotion_entry WHERE campaign_id=$1',[campaign])).rowCount).toBe(0);
  }finally{await blocker.query('ROLLBACK');blocker.release();}
 });
 it('revalidates window after waiting for campaign lock',async()=>{
  await activate();const blocker=await pool.connect();
  try{
   await blocker.query('BEGIN');await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE',[campaign]);
   const pending=enrollPromotion(token,'web',slug,{ruleVersion:1,accepted:true});
   const rejected=expect(pending).rejects.toMatchObject({code:'PROMOTION_CLOSED'});
   await blocker.query("UPDATE campaign SET ends_at=clock_timestamp()-interval '1 minute' WHERE id=$1",[campaign]);
   await blocker.query('COMMIT');await rejected;
  }finally{await blocker.query('ROLLBACK');blocker.release();}
 });
 it('does not accept cross-transport sessions or disabled profiles',async()=>{
  await activate();await expect(enrollPromotion(native,'web',slug,{ruleVersion:1,accepted:true})).rejects.toMatchObject({code:'LISTENER_SESSION_INVALID'});
  await pool.query("UPDATE listener_profile SET status='blocked' WHERE id=$1",[profile]);
  await expect(enrollPromotion(token,'web',slug,{ruleVersion:1,accepted:true})).rejects.toMatchObject({code:'LISTENER_SESSION_INVALID'});
 });
});
