import { beforeAll,afterAll,beforeEach,describe,it,expect,vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
const mail=vi.hoisted(()=>({messages:[] as Array<{email:string;token:string;kind:string;id:string}>}));
vi.mock('../../src/services/listener-account-email.js',()=>({sendListenerEmail:vi.fn(async (input:any)=>{mail.messages.push(input);return 'sent';})}));
import { buildApp } from '../../src/app.js';
import { dispatchListenerEmail } from '../../src/services/listener-email-outbox.js';
import { pool } from '../../src/database/client.js';
import { hashListenerToken, validCpf } from '../../src/lib/listener-security.js';
const suite=process.env.RUN_LISTENER_ACCOUNT_TESTS==='true'?describe:describe.skip;
suite('listener accounts - disposable PostgreSQL',()=>{
 let app:FastifyInstance;let seq=0;
 const base='/api/public/listener-account',origin='http://127.0.0.1:8086';
 const password='a secure synthetic passphrase';
 function body(email='fixture-'+randomUUID()+'@example.test',cpf='52998224725'){return {email,password,name:'Synthetic Listener',neighborhood:'Centro',city:'Test City',phone:'24999999999',cpf,origin:'web',privacyAccepted:true};}
 const call=async(path:string,payload?:any,headers:Record<string,string>={},method:'GET'|'POST'|'PATCH'='POST')=>{
 const result=await app.inject({method,url:base+path,payload,headers:{'x-listener-client':'web',origin,'x-listener-proxy-authorization':process.env.LISTENER_WEB_PROXY_SECRET!,'x-listener-client-ip':'127.0.0.1',...headers},remoteAddress:'127.0.0.1'});
 await dispatchListenerEmail();return result;
};
 async function signup(input=body()) {const r=await call('/signup',input);expect(r.statusCode,r.body).toBe(202);return {input,token:mail.messages.at(-1)!.token};}
 async function verified(input=body()) {const s=await signup(input);const r=await call('/verify-email',{token:s.token,password});expect(r.statusCode,r.body).toBe(204);return input;}
 async function login(input=body()) {const r=await call('/login',{email:input.email,password:input.password});expect(r.statusCode,r.body).toBe(200);const cookie=String(r.headers['set-cookie']).split(';')[0]!;return {cookie,csrf:r.json().csrfToken};}
 beforeAll(async()=>{const url=new URL(process.env.DATABASE_URL!);if(url.hostname!=='127.0.0.1'||!url.pathname.endsWith('_test'))throw Error('Disposable test DB required');app=await buildApp();await app.ready();});
 beforeEach(async()=>{await pool.query('TRUNCATE music_request_admin_event,music_request,public_account_link_intent,listener_account_email_job,listener_account_event,listener_account_session,listener_account_token,listener_account,listener_account_rate');mail.messages.length=0;seq++;});
 afterAll(async()=>{await app?.close();await pool.end();});
 it('validates CPF, password and request shape without writing a profile',async()=>{
  expect((await call('/signup',{...body(),cpf:'111.111.111-11'})).statusCode).toBe(400);
  expect((await call('/signup',{...body(),password:'short'})).statusCode).toBe(400);
  expect((await call('/signup',{...body(),role:'admin'})).statusCode).toBe(400);
  expect((await pool.query('SELECT count(*) FROM listener_account')).rows[0].count).toBe('0');
 });
 it('preserves legacy profile and never claims it by phone; requires email+password confirmation',async()=>{
  const legacy=(await pool.query("INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES('Legacy fixture','Centro','Test City','24999999999') RETURNING id")).rows[0];
  const s=await signup();expect((await call('/login',{email:s.input.email,password})).statusCode).toBe(401);
  expect((await call('/verify-email',{token:s.token,password:'wrong'})).statusCode).toBe(400);
  expect((await call('/verify-email',{token:s.token,password})).statusCode).toBe(204);
  expect((await call('/verify-email',{token:s.token,password})).statusCode).toBe(400);
  const a=(await pool.query('SELECT * FROM listener_account')).rows[0];
  expect(a.listener_profile_id).not.toBe(legacy.id);expect(a.password_hash).toContain('$argon2id$');expect(a.pending_profile).toBeNull();expect(a.cpf_ciphertext).not.toContain('52998224725');
  expect((await pool.query('SELECT name FROM listener_profile WHERE id=$1',[legacy.id])).rows[0].name).toBe('Legacy fixture');
 });
 it('protects web session with HttpOnly cookie and CSRF, and exposes only own profile',async()=>{
  const input=await verified();const result=await call('/login',{email:input.email,password});
  expect(result.headers['set-cookie']).toContain('HttpOnly');expect(result.headers['set-cookie']).toContain('SameSite=Lax');expect(result.json()).not.toHaveProperty('accessToken');
  const cookie=String(result.headers['set-cookie']).split(';')[0]!,csrf=result.json().csrfToken;
  const session=await call('/session',undefined,{cookie},'GET');expect(session.statusCode,session.body).toBe(200);expect(session.json().profile.cpfMasked).toBe('***.***.***-25');expect(session.body).not.toContain('password_hash');expect(session.body).not.toContain('52998224725');
  expect((await call('/profile',{name:'Updated Listener',neighborhood:'Centro',city:'Updated City',phone:'24999999999'},{cookie},'PATCH')).statusCode).toBe(403);
  expect((await call('/profile',{name:'Updated Listener',neighborhood:'Centro',city:'Updated City',phone:'24999999999'},{cookie,'x-csrf-token':csrf},'PATCH')).statusCode).toBe(204);
  expect((await call('/logout',{}, {cookie,'x-csrf-token':csrf})).statusCode).toBe(204);
  expect((await call('/session',undefined,{cookie},'GET')).statusCode).toBe(401);
 });
 it('rejects missing/foreign origins and browser requests disguised as native',async()=>{
  for(const value of ['https://evil.example','null',''])expect((await call('/login',{email:'a@example.test',password},{origin:value})).statusCode).toBe(403);
  expect((await call('/signup',body(),{'x-listener-client':'native'})).statusCode).toBe(403);
  expect((await call('/signup',{...body(),origin:'expo_ios'})).statusCode).toBe(400);
 });
 it('supports native bearer without cookies and rejects cross-transport replay or admin JWT',async()=>{
  const input=await verified();
  const r=await app.inject({method:'POST',url:base+'/login',headers:{'x-listener-client':'native'},payload:{email:input.email,password}});
  expect(r.statusCode,r.body).toBe(200);const token=r.json().accessToken;expect(r.headers['set-cookie']).toBeUndefined();
  const native=await app.inject({method:'GET',url:base+'/session',headers:{'x-listener-client':'native',authorization:'Bearer '+token}});expect(native.statusCode).toBe(200);
  const adminSession=await app.inject({method:'GET',url:'/api/admin/auth/me',headers:{authorization:'Bearer '+token}});expect(adminSession.statusCode).toBe(401);
  expect((await call('/session',undefined,{cookie:'radio88_listener='+token},'GET')).statusCode).toBe(401);
  expect((await app.inject({method:'GET',url:base+'/session',headers:{'x-listener-client':'native',authorization:'Bearer '+app.jwt.sign({sub:randomUUID(),role:'viewer',name:'Synthetic',username:'synthetic',sid:randomUUID(),authzVersion:1})}})).statusCode).toBe(401);
  const db=(await pool.query('SELECT token_hash FROM listener_account_session')).rows[0];expect(db.token_hash).toBe(hashListenerToken(token));expect(db.token_hash).not.toBe(token);
 });
 it('resets password once, revokes all sessions and does not activate pending accounts',async()=>{
  const input=await verified(),s=await login(input);await call('/forgot-password',{email:input.email});const token=mail.messages.at(-1)!.token;
  const r=await call('/reset-password',{token,password:'new safe synthetic passphrase'});expect(r.statusCode,r.body).toBe(204);
  expect((await call('/reset-password',{token,password:'another secure synthetic password'})).statusCode).toBe(400);
  expect((await call('/session',undefined,{cookie:s.cookie},'GET')).statusCode).toBe(401);
  expect((await call('/login',{email:input.email,password})).statusCode).toBe(401);
  expect((await call('/login',{email:input.email,password:'new safe synthetic passphrase'})).statusCode).toBe(200);
  const pending=await signup(body('pending@example.test'));const count=mail.messages.length;await call('/forgot-password',{email:pending.input.email});expect(mail.messages.length).toBe(count);
 });
 it('normalizes email and rejects CPF conflicts atomically without orphan profiles',async()=>{
  await verified(body('Owner@Example.test'));const s=await signup(body('other@example.test'));
  const n=(await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count;
  expect((await call('/verify-email',{token:s.token,password})).statusCode).toBe(409);
  expect((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count).toBe(n);
  expect((await pool.query('SELECT email_normalized FROM listener_account WHERE status=\'active\'')).rows[0].email_normalized).toBe('owner@example.test');
 });
 it('serializes token consumption and does not permit recovery tokens as verification',async()=>{
  const s=await signup();const [a,b]=await Promise.all([call('/verify-email',{token:s.token,password}),call('/verify-email',{token:s.token,password})]);
  expect([a.statusCode,b.statusCode].sort()).toEqual([204,400]);
  await call('/forgot-password',{email:s.input.email});const reset=mail.messages.at(-1)!.token;
  expect((await call('/verify-email',{token:reset,password})).statusCode).toBe(400);
 });
 it('replaces only pending registrations atomically and invalidates previous email links',async()=>{
  const s=await signup();await call('/signup',{...s.input,password:'attacker synthetic passphrase'});expect(mail.messages).toHaveLength(2);
  expect((await call('/verify-email',{token:s.token,password})).statusCode).toBe(400);
  await pool.query("UPDATE listener_account_token SET expires_at=now()-interval '1 minute'");
  expect((await call('/verify-email',{token:s.token,password})).statusCode).toBe(400);
 });
 it('does not trust caller forwarded IPs without authenticated facade',async()=>{
  const r=await call('/signup',body(),{'x-listener-proxy-authorization':'invalid','x-listener-client-ip':'203.0.113.1'});expect(r.statusCode).toBe(403);
 });
 it('applies persistent account rate limits before password work',async()=>{
  for(let i=0;i<8;i++)expect((await call('/login',{email:'missing@example.test',password})).statusCode).toBe(401);
  expect((await call('/login',{email:'missing@example.test',password})).statusCode).toBe(429);
 });
 it('returns identical signup/reset envelopes for existing and unknown emails',async()=>{
  const input=await verified();const existing=await call('/signup',input),unknown=await call('/signup',body());expect(existing.body).toBe(unknown.body);expect(existing.statusCode).toBe(unknown.statusCode);
  const a=await call('/forgot-password',{email:input.email}),b=await call('/forgot-password',{email:'missing@example.test'});expect(a.body).toBe(b.body);
 });
 it('rechecks a password after waiting for an account lock',async()=>{
  const input=await verified();const c=await pool.connect();let attempt:Promise<any>|undefined;
  try{
   await c.query('BEGIN');await c.query('SELECT id FROM listener_account WHERE email_normalized=$1 FOR UPDATE',[input.email]);
   attempt=call('/login',{email:input.email,password});
   let waiting=false;
   for(let i=0;i<200;i++){
    const locks=await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE OF a%'");
    if(locks.rowCount){waiting=true;break;}
    await new Promise(resolve=>setTimeout(resolve,5));
   }
   expect(waiting).toBe(true);
   const {default:argon}=await import('argon2');const hash=await argon.hash('replacement synthetic password');
   await c.query('UPDATE listener_account SET password_hash=$2 WHERE email_normalized=$1',[input.email,hash]);await c.query('COMMIT');
   expect((await attempt).statusCode).toBe(401);
   expect((await pool.query('SELECT count(*) FROM listener_account_session')).rows[0].count).toBe('0');
  }finally{await c.query('ROLLBACK');c.release();if(attempt)await attempt;}
 });
 it('rejects duplicate CPF verification under concurrent requests without leaving extra profiles',async()=>{
  const a=await signup(body('concurrent-a@example.test')),b=await signup(body('concurrent-b@example.test'));
  const before=Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count);
  const results=await Promise.all([call('/verify-email',{token:a.token,password}),call('/verify-email',{token:b.token,password})]);
  expect(results.map(r=>r.statusCode).sort()).toEqual([204,409]);
  expect(Number((await pool.query('SELECT count(*) FROM listener_profile')).rows[0].count)).toBe(before+1);
 });
 it('requires admin authorization and masks contact fields for restricted readers',async()=>{
  await verified();expect((await app.inject({url:'/api/admin/listeners'})).statusCode).toBe(401);
  const user=randomUUID();
  await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role) VALUES($1::uuid,'Synthetic admin',$1::text,'unused','viewer')",[user]);
  const role=(await pool.query("INSERT INTO role(key,name) VALUES($1,'Synthetic listener reader') RETURNING id",['listener-'+user])).rows[0].id;
  await pool.query('INSERT INTO admin_user_role(admin_user_id,role_id) VALUES($1,$2)',[user,role]);
  await pool.query("INSERT INTO role_permission(role_id,permission_id) SELECT $1,id FROM permission WHERE key='listener.read'",[role]);
  await pool.query("INSERT INTO role_permission_scope(role_id,permission_id,scope_type) SELECT $1,id,'global' FROM permission WHERE key='listener.read'",[role]);
  const sid=(await pool.query("INSERT INTO admin_session(admin_user_id,authz_version,expires_at) VALUES($1,1,now()+interval '1 hour') RETURNING id",[user])).rows[0].id;
  const bearer=app.jwt.sign({sub:user,role:'viewer',name:'Synthetic admin',username:user,sid,authzVersion:1});
  const headers={authorization:'Bearer '+bearer};
  const list=await app.inject({url:'/api/admin/listeners',headers});expect(list.statusCode,list.body).toBe(200);
  const row=list.json().data.find((x:any)=>x.accountStatus==='verified');expect(row).toBeTruthy();expect(row.email).toBeNull();expect(row.phone).toBeNull();expect(row.cpfMasked).toBeNull();
  const detail=await app.inject({url:'/api/admin/listeners/'+row.id,headers});expect(detail.statusCode,detail.body).toBe(200);expect(detail.json().pollParticipationsCount).toBe(0);

  const campaigns=await pool.query(`INSERT INTO campaign(slug,name,title,description,starts_at,privacy_notice_version,privacy_notice_url)
    SELECT 'history-'||$1||'-'||n, 'Synthetic campaign '||n, 'Fixture', 'Fixture', now(),'test','/privacy' FROM generate_series(1,121) n RETURNING id`,[user]);
  const expected=[] as string[];
  for(const campaign of campaigns.rows){const item=(await pool.query("INSERT INTO campaign_participation(campaign_id,listener_profile_id,created_at) VALUES($1,$2,'2026-11-20T10:00:00Z') RETURNING id",[campaign.id,row.id])).rows[0];expected.push(item.id);}
  const other=(await pool.query("INSERT INTO listener_profile(name,neighborhood,city) VALUES('Other listener','Centro','Test City') RETURNING id")).rows[0];
  await pool.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id) VALUES($1,$2)',[campaigns.rows[0].id,other.id]);
  const seen=[] as string[];
  for(let page=1;page<=7;page++){
    const response=await app.inject({url:'/api/admin/listeners/'+row.id+'?page='+page+'&pageSize=20',headers});
    expect(response.statusCode,response.body).toBe(200);const data=response.json();
    expect(data.participationsPagination).toEqual({page,pageSize:20,total:121,totalPages:7});
    expect(data.profile.email).toBeNull();seen.push(...data.participations.map((p:any)=>p.id));
  }
  expect(seen).toEqual(expected.sort().reverse());expect(new Set(seen).size).toBe(121);
  for(const query of ['page=0','page=-1','pageSize=51','page=1.2','unexpected=true'])expect((await app.inject({url:'/api/admin/listeners/'+row.id+'?'+query,headers})).statusCode).toBe(400);
  expect((await app.inject({url:'/api/admin/listeners/'+row.id+'?page=8',headers})).json().participations).toEqual([]);
  expect((await app.inject({url:'/api/admin/listeners/'+randomUUID(),headers})).statusCode).toBe(404);
  expect((await app.inject({url:'/api/admin/listeners/'+row.id+'?page=2'})).statusCode).toBe(401);
  expect(list.body).not.toContain('password_hash');expect(list.body).not.toContain('cpf_ciphertext');
 });

});
