import { insertHistoricalSweepstake } from '../helpers/historical-sweepstake.js';
import { beforeAll,beforeEach,afterAll,describe,it,expect,vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { pool } from '../../src/database/client.js';
import { env } from '../../src/config/env.js';
import { setPromotionRules } from '../../src/services/promotion-service.js';
const suite=process.env.RUN_PLAN016_PHASE4_TESTS==='true'?describe:describe.skip;
suite('Plan016 Phase4 audited draws - isolated PostgreSQL',()=>{
 let app:FastifyInstance, campaign:string;
 type Operator={id:string;sid:string;headers:Record<string,string>};
 let a:Operator,b:Operator;
 const all={'campaign.read':'global','listener.read':'global','sweepstake.read':'global','sweepstake.draw':'global','sweepstake.redraw':'global'};
 const reason='Synthetic disqualification requiring replacement of the entire selection.';
 const noNetwork=vi.fn(()=>{throw Error('Network forbidden');});
 async function operator(grants:Record<string,string>=all):Promise<Operator>{
  const id=randomUUID();
  await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role) VALUES($1,'Phase4 fixture',$2,'fixture','viewer')",[id,id]);
  const role=(await pool.query("INSERT INTO role(key,name) VALUES($1,'Phase4 fixture') RETURNING id",[id])).rows[0].id;
  await pool.query('INSERT INTO admin_user_role(admin_user_id,role_id) VALUES($1,$2)',[id,role]);
  for(const [key,scope]of Object.entries(grants)){
   await pool.query('INSERT INTO role_permission(role_id,permission_id) SELECT $1,id FROM permission WHERE key=$2',[role,key]);
   await pool.query('INSERT INTO role_permission_scope(role_id,permission_id,scope_type) SELECT $1,id,$3 FROM permission WHERE key=$2',[role,key,scope]);
  }
  const sid=(await pool.query("INSERT INTO admin_session(admin_user_id,authz_version,expires_at) VALUES($1,1,clock_timestamp()+interval '1 hour') RETURNING id",[id])).rows[0].id;
  return {id,sid,headers:{authorization:'Bearer '+app.jwt.sign({sub:id,sid,authzVersion:1,role:'viewer',name:'Fixture',username:id})}};
 }
 async function createCampaign(protectedPromotion=true,winners=2,alternates=2){
  const id=(await insertHistoricalSweepstake("INSERT INTO campaign(slug,name,title,description,type,status,starts_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Fixture','Fixture','Fixture','sweepstake','draft',now(),'fixture','/privacy') RETURNING id",[randomUUID()])).rows[0].id;
  if(protectedPromotion)await setPromotionRules(id,{expectedVersion:0,regulation:'Synthetic regulation accepted for isolated fixture.',externalRequirements:'Manual verification only',enrollmentEnabled:true,winnerCount:winners,alternateCount:alternates},a.id);
  return id as string;
 }
 async function addCandidate(id:string,n:number,protectedPromotion=true){
  const profile=(await pool.query("INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES('PRIVATE_NAME','PRIVATE_NEIGHBORHOOD','PRIVATE_CITY','00000000000') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO listener_account(listener_profile_id,email_normalized,password_hash,email_verified_at,cpf_lookup,cpf_ciphertext,cpf_last_two,origin,status) VALUES($1,$2,'PRIVATE_PASSWORD',now(),$3,'PRIVATE_CIPHER','99','web','active')",[profile,randomUUID()+'@example.test',randomUUID()]);
  const c=await pool.connect();
  try{await c.query('BEGIN');
   const cp=(await c.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id) VALUES($1,$2) RETURNING id',[id,profile])).rows[0].id;
   if(protectedPromotion)await c.query('INSERT INTO promotion_entry(campaign_id,listener_profile_id,participation_id,rule_version,registration_number) VALUES($1,$2,$3,1,$4)',[id,profile,cp,n]);
   await c.query('COMMIT');return {profile,cp};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }
 let requestIp=0;
 function call(path:string,who:Operator=a,payload?:object,key=randomUUID(),id=campaign){
  return app.inject({method:payload===undefined?'GET':'POST',remoteAddress:'192.0.2.'+(++requestIp%250+1),url:'/api/admin/campaigns/'+id+path,headers:{...who.headers,'idempotency-key':key},...(payload===undefined?{}:{payload})});
 }
 const draw=(who=a,key=randomUUID(),id=campaign)=>call('/promotion-draws',who,{ruleVersion:1},key,id);
 async function pending(){const d=await draw();expect(d.statusCode,d.body).toBe(201);const r=await call('/promotion-redraw-requests',a,{previousDrawId:d.json().draw.drawId,reason});expect(r.statusCode,r.body).toBe(201);return {d:d.json().draw,r:r.json().request};}
 async function waitForCampaignLock(){
  for(let i=0;i<150;i++){
   const blocked=await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'SELECT id,status,type,archived_at FROM campaign WHERE id=%FOR UPDATE'");
   if(blocked.rowCount)return;await new Promise(resolve=>setTimeout(resolve,20));
  }throw Error('Expected draw transaction to be waiting on campaign lock');
 }
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL!);
  if(url.hostname!=='127.0.0.1'||url.port!=='55479'||url.pathname!=='/plan016_phase4_test'||url.username!=='plan016')throw Error('Dedicated Phase4 disposable DB required');
  vi.stubGlobal('fetch',noNetwork);app=await buildApp();await app.ready();
 });
 beforeEach(async()=>{
  env.LISTENER_PROMOTION_DRAWS_ENABLED=true;
  a=await operator();b=await operator();campaign=await createCampaign();
  for(let i=1;i<=14;i++)await addCandidate(campaign,i);
  await pool.query("UPDATE campaign SET status='closed' WHERE id=$1",[campaign]);
 });
 afterAll(async()=>{vi.unstubAllGlobals();await app?.close();await pool.end();});
 it('uses exact versioned counts, provisional status, no replacement and no PII',async()=>{
  const r=await draw();expect(r.statusCode,r.body).toBe(201);
  const d=r.json().draw;expect(d).toMatchObject({winnerCount:2,alternateCount:2,candidateCount:14,ruleVersion:1,sequence:1,status:'provisional_pending_verification'});
  expect(d.selections.filter((s:any)=>s.kind==='winner').map((s:any)=>s.position)).toEqual([1,2]);
  expect(d.selections.filter((s:any)=>s.kind==='alternate').map((s:any)=>s.position)).toEqual([1,2]);
  expect(new Set(d.selections.map((s:any)=>s.receipt)).size).toBe(4);
  for(const s of d.selections){expect(typeof s.registrationNumber).toBe('string');expect(Object.keys(s).sort()).toEqual(['kind','position','receipt','registrationNumber']);}
  for(const forbidden of ['PRIVATE_','email','phone','cpf','candidates','profileId','participationId'])expect(r.body).not.toContain(forbidden);
  expect(r.headers['cache-control']).toContain('no-store');
  const rules=await call('/promotion-rules');expect(rules.json()).toMatchObject({frozen:true,frozenReason:'entries_exist'});
  expect(rules.json().items[0]).toMatchObject({winnerCount:2,alternateCount:2});
 });
 it('rejects insufficient candidates and stale rule version without draw/audit writes',async()=>{
  expect((await call('/promotion-draws',a,{ruleVersion:2})).json().code).toBe('RULE_VERSION_CONFLICT');
  await pool.query("UPDATE campaign_participation SET status='disqualified' WHERE campaign_id=$1",[campaign]);
  const r=await draw();expect(r.statusCode,r.body).toBe(409);expect(r.json().code).toBe('INSUFFICIENT_CANDIDATES');
  expect((await pool.query('SELECT 1 FROM promotion_draw WHERE campaign_id=$1',[campaign])).rowCount).toBe(0);
 });
 it('serializes same-key and different-key concurrent requests and binds replay actor/input',async()=>{
  const key=randomUUID();const responses=await Promise.all(Array.from({length:6},()=>draw(a,key)));
  expect(responses.filter(r=>r.statusCode===201)).toHaveLength(1);expect(responses.filter(r=>r.statusCode===200)).toHaveLength(5);
  expect(new Set(responses.map(r=>r.json().draw.drawId)).size).toBe(1);
  expect((await draw(b,key)).json().code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await draw()).json().code).toBe('DRAW_ALREADY_EXISTS');
  expect((await call('/promotion-draws',a,{ruleVersion:2},key)).json().code).toBe('IDEMPOTENCY_CONFLICT');
 });
 it('persists immutable snapshot/results/request/approval and preserves audited history',async()=>{
  const {d,r}=await pending();
  const snapshot=(await pool.query('SELECT candidates,candidate_hash FROM promotion_draw WHERE id=$1',[d.drawId])).rows[0];
  await addCandidate(campaign,15); // Late DB fixture must not enter a redraw root snapshot.
  const approvalKey=randomUUID();const approved=await call('/promotion-redraw-requests/'+r.requestId+'/approve',b,{},approvalKey);
  expect(approved.statusCode,approved.body).toBe(201);const next=approved.json().draw;
  expect(next).toMatchObject({sequence:2,candidateCount:10,winnerCount:2,alternateCount:2,previousDrawId:d.drawId});
  const prior=new Set(d.selections.map((s:any)=>s.receipt));for(const s of next.selections)expect(prior.has(s.receipt)).toBe(false);
  expect((await call('/promotion-redraw-requests/'+r.requestId+'/approve',b,{},approvalKey)).statusCode).toBe(200);
  const status=await call('/promotion-draws');expect(status.json().history.map((h:any)=>h.drawId)).toEqual([next.drawId,d.drawId]);
  expect(status.json().pendingRedrawRequest).toBeNull();expect(status.json().redrawRequests[0]).toMatchObject({requestId:r.requestId,approvedBy:b.id,drawId:next.drawId});
  const page=await call('/promotion-draws?page=2&pageSize=1');expect(page.json().history[0].drawId).toBe(d.drawId);expect(page.json().historyPagination).toEqual({page:2,pageSize:1,total:2,totalPages:2});
  expect((await pool.query('SELECT candidates,candidate_hash FROM promotion_draw WHERE id=$1',[d.drawId])).rows[0]).toEqual(snapshot);
  for(const [table,key,value] of [['promotion_draw','id',d.drawId],['promotion_redraw_request','id',r.requestId],['promotion_redraw_approval','request_id',r.requestId]]){
   await expect(pool.query(`DELETE FROM ${table} WHERE ${key}=$1`,[value])).rejects.toMatchObject({code:'23514'});
  }
  await expect(pool.query("UPDATE promotion_draw SET selections='[]' WHERE id=$1",[d.drawId])).rejects.toMatchObject({code:'23514'});
 });
 it('requires reason and a different operator; request is idempotent, approval is atomic',async()=>{
  const first=await draw();expect(first.statusCode).toBe(201);const d=first.json().draw;
  const requestKey=randomUUID();const requests=await Promise.all(Array.from({length:4},()=>call('/promotion-redraw-requests',a,{previousDrawId:d.drawId,reason},requestKey)));
  expect(requests.filter(x=>x.statusCode===201)).toHaveLength(1);expect(requests.filter(x=>x.statusCode===200)).toHaveLength(3);
  const r=requests[0]!.json().request;
  expect((await call('/promotion-redraw-requests',a,{previousDrawId:d.drawId,reason:reason+' changed'},requestKey)).json().code).toBe('IDEMPOTENCY_CONFLICT');
  expect((await call('/promotion-redraw-requests/'+r.requestId+'/approve',a,{})).json().code).toBe('DIFFERENT_OPERATOR_REQUIRED');
  expect((await call('/promotion-redraw-requests',a,{previousDrawId:d.drawId,reason:'short'})).statusCode).toBe(400);
  const key=randomUUID();const results=await Promise.all(Array.from({length:5},()=>call('/promotion-redraw-requests/'+r.requestId+'/approve',b,{},key)));
  expect(results.filter(x=>x.statusCode===201)).toHaveLength(1);expect(results.filter(x=>x.statusCode===200)).toHaveLength(4);
  expect((await pool.query('SELECT 1 FROM promotion_redraw_approval WHERE request_id=$1',[r.requestId])).rowCount).toBe(1);
 });
 it('revalidates operator authorization after waiting for campaign lock',async()=>{
  const blocker=await pool.connect();let pendingCall:ReturnType<typeof draw>|undefined;
  try{await blocker.query('BEGIN');await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE',[campaign]);
   pendingCall=draw();await waitForCampaignLock();
   await pool.query('UPDATE admin_user SET authz_version=authz_version+1 WHERE id=$1',[a.id]);
   await blocker.query('COMMIT');const r=await pendingCall;expect(r.statusCode,r.body).toBe(401);
   expect((await pool.query('SELECT 1 FROM promotion_draw WHERE campaign_id=$1',[campaign])).rowCount).toBe(0);
  }finally{await blocker.query('ROLLBACK');blocker.release();if(pendingCall)await pendingCall;}
 });
 it.each(['requester','approver'])('revalidates %s after approval waits; revocation rejects redraw',async(which)=>{
  const {r}=await pending();const blocker=await pool.connect();let pendingCall:ReturnType<typeof call>|undefined;
  try{await blocker.query('BEGIN');await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE',[campaign]);
   pendingCall=call('/promotion-redraw-requests/'+r.requestId+'/approve',b,{});await waitForCampaignLock();
   await pool.query("UPDATE admin_session SET revoked_at=clock_timestamp(),revoke_reason='fixture' WHERE id=$1",[which==='requester'?a.sid:b.sid]);
   await blocker.query('COMMIT');const result=await pendingCall;expect(result.statusCode,result.body).toBe(401);
   expect((await pool.query('SELECT 1 FROM promotion_redraw_approval WHERE request_id=$1',[r.requestId])).rowCount).toBe(0);
  }finally{await blocker.query('ROLLBACK');blocker.release();if(pendingCall)await pendingCall;}
 });
 it('rechecks campaign status after lock wait and rolls back without selection',async()=>{
  const blocker=await pool.connect();let pendingCall:ReturnType<typeof draw>|undefined;
  try{await blocker.query('BEGIN');await blocker.query('SELECT id FROM campaign WHERE id=$1 FOR UPDATE',[campaign]);
   pendingCall=draw();await waitForCampaignLock();await blocker.query("UPDATE campaign SET status='active' WHERE id=$1",[campaign]);
   await blocker.query('COMMIT');expect((await pendingCall).json().code).toBe('PROMOTION_NOT_CLOSED');
   expect((await pool.query('SELECT 1 FROM promotion_draw WHERE campaign_id=$1',[campaign])).rowCount).toBe(0);
  }finally{await blocker.query('ROLLBACK');blocker.release();if(pendingCall)await pendingCall;}
 });
 it('requires global read/action scopes but not contacts; validates strict bodies/queries',async()=>{
  for(const permission of Object.keys(all).filter(key=>key!=='sweepstake.redraw')){
   const scoped=await operator({...all,[permission]:'own'});
   const result=await draw(scoped);expect(result.statusCode,result.body).toBe(403);
  }
  expect((await app.inject({url:'/api/admin/campaigns/'+campaign+'/promotion-draws'})).statusCode).toBe(401);
  for(const payload of [{ruleVersion:1,winnerCount:100},{ruleVersion:0},{ruleVersion:1,actor:b.id}])expect((await call('/promotion-draws',a,payload)).statusCode).toBe(400);
  expect((await call('/promotion-draws?page=1000001')).statusCode).toBe(400);
  expect((await call('/promotion-draws?phone=x')).statusCode).toBe(400);
  const missing=await app.inject({method:'POST',url:'/api/admin/campaigns/'+campaign+'/promotion-draws',headers:a.headers,payload:{ruleVersion:1}});expect(missing.statusCode).toBe(400);
  expect((await draw()).statusCode).toBe(201); // a has no listener.phone.read.
  const current=(await call('/promotion-draws')).json().currentDraw;
  const scopedRedraw=await operator({...all,'sweepstake.redraw':'own'});
  expect((await call('/promotion-redraw-requests',scopedRedraw,{previousDrawId:current.drawId,reason})).statusCode).toBe(403);
 });
 it('rate limits mutation routes to five requests per minute',async()=>{
  const request={method:'POST' as const,remoteAddress:'198.51.100.88',url:'/api/admin/campaigns/'+campaign+'/promotion-draws',headers:a.headers,payload:{ruleVersion:1}};
  for(let i=0;i<5;i++)expect((await app.inject(request)).statusCode).toBe(400);
  expect((await app.inject(request)).statusCode).toBe(429);
 });
 it('blocks protected legacy draw/redraw independent of gate; preserves true legacy draw',async()=>{
  env.LISTENER_PROMOTION_DRAWS_ENABLED=false;
  expect((await draw()).json().code).toBe('PROMOTION_DRAWS_DISABLED');
  const legacyOperator=await operator({...all,'listener.phone.read':'global'});
  for(const op of ['draw','redraw']){
   const r=await app.inject({method:'POST',url:'/api/admin/sweepstakes/'+campaign+'/'+op,headers:{...legacyOperator.headers,'idempotency-key':randomUUID()},payload:op==='redraw'?{previousDrawId:randomUUID()}:undefined});
   expect(r.statusCode,r.body).toBe(409);expect(r.json().code).toBe('PROMOTION_DRAW_WORKFLOW_REQUIRED');
  }
  const legacy=await createCampaign(false);await addCandidate(legacy,1,false);await pool.query("UPDATE campaign SET status='closed' WHERE id=$1",[legacy]);
  const old=await app.inject({method:'POST',url:'/api/admin/sweepstakes/'+legacy+'/draw',headers:{...legacyOperator.headers,'idempotency-key':randomUUID()}});
  expect(old.statusCode,old.body).toBe(201);
  expect((await call('/promotion-draws',a,undefined,randomUUID(),legacy)).json().code).toBe('PROMOTION_REQUIRED');
 });
 it('excludes withdrawn/deleted/disabled entries and leaves other campaigns untouched',async()=>{
  const rows=(await pool.query('SELECT e.listener_profile_id AS profile,e.participation_id AS cp FROM promotion_entry e WHERE campaign_id=$1 ORDER BY receipt',[campaign])).rows;
  await pool.query("UPDATE campaign_participation SET status='withdrawn' WHERE id=$1",[rows[0].cp]);
  await pool.query("UPDATE listener_profile SET deleted_at=now(),status='deleted' WHERE id=$1",[rows[1].profile]);
  await pool.query("UPDATE listener_account SET status='disabled' WHERE listener_profile_id=$1",[rows[2].profile]);
  const r=await draw();expect(r.statusCode,r.body).toBe(201);expect(r.json().draw.candidateCount).toBe(11);
  expect(noNetwork).not.toHaveBeenCalled();
 });
});
