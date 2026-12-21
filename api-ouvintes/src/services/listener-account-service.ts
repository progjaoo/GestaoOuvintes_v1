import argon2 from 'argon2';
import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/client.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { cpfLookup, hashListenerToken, opaqueToken, protectListenerData, unprotectListenerData, type ListenerSignup } from '../lib/listener-security.js';

const passwordOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
const dummyHash = argon2.hash(opaqueToken(), passwordOptions);
const invalidLogin = () => new AppError(401,'LISTENER_LOGIN_INVALID','E-mail ou senha invalidos, ou conta ainda nao confirmada.');
const invalidToken = () => new AppError(400,'LISTENER_LINK_INVALID','Link invalido ou expirado. Solicite outro e-mail.');

type Account = {id:string; listener_profile_id:string|null; email_normalized:string; password_hash:string|null; status:string; pending_profile:string|null; pending_expires_at:Date|null; email_verified_at:Date|null; origin:string};
async function transaction<T>(fn:(client:PoolClient)=>Promise<T>):Promise<T> {
  const c=await pool.connect();
  try {await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}
  catch(error) {await c.query('ROLLBACK');throw error;} finally {c.release();}
}
async function audit(c:PoolClient,id:string,kind:string) {await c.query('INSERT INTO listener_account_event(account_id,kind) VALUES($1,$2)',[id,kind]);}
export async function reserveListenerRequest(identifier:string,limit:number,windowSeconds=900):Promise<{allowed:boolean;retryAfterSeconds:number}> {
  if(!Number.isInteger(limit)||limit<1||!Number.isInteger(windowSeconds)||windowSeconds<1||windowSeconds>86_400) {
    throw new Error('Invalid listener request budget.');
  }
  const hash=createHmac('sha256',env.IP_HASH_SECRET).update('listener-rate:'+identifier).digest('hex');
  const row=(await pool.query<{attempts:number;retry_after_seconds:number}>(`INSERT INTO listener_account_rate(key_hash) VALUES($1)
    ON CONFLICT(key_hash) DO UPDATE SET
      attempts=CASE WHEN listener_account_rate.started_at <= clock_timestamp()-make_interval(secs => $2::int) THEN 1 ELSE listener_account_rate.attempts+1 END,
      started_at=CASE WHEN listener_account_rate.started_at <= clock_timestamp()-make_interval(secs => $2::int) THEN clock_timestamp() ELSE listener_account_rate.started_at END
    RETURNING attempts,GREATEST(1,CEIL(EXTRACT(EPOCH FROM (started_at+make_interval(secs => $2::int)-clock_timestamp()))))::int AS retry_after_seconds`,[hash,windowSeconds])).rows[0];
  if(!row)throw new Error('Listener request budget was not reserved.');
  return {allowed:Number(row.attempts)<=limit,retryAfterSeconds:Number(row.retry_after_seconds)};
}
export async function allowListenerRequest(identifier:string,limit:number,windowSeconds=900) {
  return (await reserveListenerRequest(identifier,limit,windowSeconds)).allowed;
}
async function issueToken(c:PoolClient,id:string,kind:'verify'|'reset') {
  const token=opaqueToken();
  await c.query('UPDATE listener_account_token SET used_at=now() WHERE account_id=$1 AND kind=$2 AND used_at IS NULL',[id,kind]);
  const row=(await c.query(`INSERT INTO listener_account_token(account_id,kind,token_hash,expires_at)
    VALUES($1,$2,$3,now()+interval '30 minutes') RETURNING id`,[id,kind,hashListenerToken(token)])).rows[0];
  return {id:row.id as string,token,kind};
}
async function enqueue(c:PoolClient,email:string,issued:Awaited<ReturnType<typeof issueToken>>) {
  await c.query('INSERT INTO listener_account_email_job(token_id,payload_ciphertext) VALUES($1,$2)',[issued.id,protectListenerData(JSON.stringify({email,...issued}))]);
}
export async function signupListener(input:ListenerSignup) {
  // Match expensive password work for existing/new addresses, without reserving a CPF before email verification.
  const passwordHash=await argon2.hash(input.password,passwordOptions);
  const {password:_password,email,...profile}=input;
  const issued=await transaction(async c=>{
    const row=(await c.query<Account>(`INSERT INTO listener_account(email_normalized,password_hash,pending_profile,pending_expires_at,origin)
      VALUES($1,$2,$3,now()+interval '24 hours',$4) ON CONFLICT(email_normalized) DO UPDATE SET password_hash=EXCLUDED.password_hash,pending_profile=EXCLUDED.pending_profile,pending_expires_at=EXCLUDED.pending_expires_at,origin=EXCLUDED.origin,privacy_accepted_at=clock_timestamp()
      WHERE listener_account.status='pending' AND listener_account.auth_mode='legacy' RETURNING *`,
      [email,passwordHash,protectListenerData(JSON.stringify(profile)),input.origin])).rows[0];
    if (!row) return null;
    await audit(c,row.id,'signup_requested');
    const token=await issueToken(c,row.id,'verify');await enqueue(c,email,token);return token;
  });
  void issued;
}
export async function requestListenerEmail(email:string,kind:'verify'|'reset') {
  const issued=await transaction(async c=>{
    const row=(await c.query<Account>("SELECT * FROM listener_account WHERE email_normalized=$1 AND auth_mode='legacy' FOR UPDATE",[email])).rows[0];
    if(!row || row.status==='disabled' || (kind==='reset' && row.status!=='active') || (kind==='verify' && (row.status!=='pending' || !row.pending_expires_at || row.pending_expires_at.getTime()<Date.now())))return null;
    const token=await issueToken(c,row.id,kind);await enqueue(c,email,token);return token;
  });
  void issued;
}
export async function verifyListenerEmail(token:string,password:string) {
  const owner=(await pool.query<{account_id:string}>('SELECT account_id FROM listener_account_token WHERE token_hash=$1 AND kind=\'verify\'',[hashListenerToken(token)])).rows[0];
  if(!owner) {await argon2.verify(await dummyHash,password);throw invalidToken();}
  // Require the chosen password as well as the emailed token: no pre-hijacked pending account activation.
  await transaction(async c=>{
    const a=(await c.query<Account>("SELECT * FROM listener_account WHERE id=$1 AND auth_mode='legacy' FOR UPDATE",[owner.account_id])).rows[0];
    const t=(await c.query('SELECT id FROM listener_account_token WHERE token_hash=$1 AND kind=\'verify\' AND used_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE',[hashListenerToken(token)])).rows[0];
    if(!a || !a.password_hash || !t || a.status!=='pending' || !a.pending_profile || !a.pending_expires_at || a.pending_expires_at.getTime()<Date.now() || !await argon2.verify(a.password_hash,password))throw invalidToken();
    const p=JSON.parse(unprotectListenerData(a.pending_profile)) as Omit<ListenerSignup,'password'|'email'>;
    const conflict=await c.query('SELECT id FROM listener_account WHERE cpf_lookup=$1',[cpfLookup(p.cpf)]);
    if(conflict.rowCount)throw new AppError(409,'LISTENER_PROFILE_CONFLICT','Nao foi possivel concluir. Solicite conferencia segura pela equipe.');
    const profile=(await c.query(`INSERT INTO listener_profile(name,neighborhood,city,phone,phone_normalized) VALUES($1,$2,$3,$4,$4) RETURNING id`,[p.name,p.neighborhood,p.city,p.phone])).rows[0];
    await c.query(`UPDATE listener_account SET listener_profile_id=$2,email_verified_at=now(),status='active',
      cpf_ciphertext=$3,cpf_lookup=$4,cpf_last_two=$5,pending_profile=NULL,pending_expires_at=NULL,updated_at=now() WHERE id=$1`,[a.id,profile.id,protectListenerData(p.cpf),cpfLookup(p.cpf),p.cpf.slice(-2)]);
    await c.query('UPDATE listener_account_token SET used_at=now() WHERE account_id=$1 AND used_at IS NULL',[a.id]);
    await audit(c,a.id,'email_verified');
  }).catch(error=>{
    if((error as {code?:string}).code==='23505')throw new AppError(409,'LISTENER_PROFILE_CONFLICT','Nao foi possivel concluir. Solicite conferencia segura pela equipe.');
    throw error;
  });
}
export async function loginListener(email:string,password:string,transport:'web'|'native') {
  const found=(await pool.query<Account>("SELECT * FROM listener_account WHERE email_normalized=$1 AND auth_mode='legacy'",[email])).rows[0];
  const matches=await argon2.verify(found?.password_hash??await dummyHash,password);
  if(!found || !matches)throw invalidLogin();
  return transaction(async c=>{
    const a=(await c.query<Account>(`SELECT a.* FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
      WHERE a.id=$1 AND a.auth_mode='legacy' AND a.password_hash IS NOT NULL AND a.status='active' AND a.email_verified_at IS NOT NULL AND p.status='active' AND p.deleted_at IS NULL FOR UPDATE OF a`,[found.id])).rows[0];
    if(!a || !a.password_hash || a.password_hash!==found.password_hash)throw invalidLogin();
    const token=opaqueToken();
    const row=(await c.query(`INSERT INTO listener_account_session(account_id,token_hash,transport,expires_at) VALUES($1,$2,$3,now()+interval '12 hours') RETURNING expires_at`,[a.id,hashListenerToken(token),transport])).rows[0];
    await c.query(`UPDATE listener_account_session SET revoked_at=now() WHERE account_id=$1 AND id IN
      (SELECT id FROM listener_account_session WHERE account_id=$1 AND revoked_at IS NULL ORDER BY created_at DESC OFFSET 10)`,[a.id]);
    await audit(c,a.id,'session_started');
    return {token,expiresAt:(row.expires_at as Date).toISOString(),accountId:a.id};
  });
}
export async function getListenerSession(token:string,transport:'web'|'native') {
  const row=(await pool.query(`SELECT s.id AS session_id,a.id AS account_id,p.id AS profile_id,p.name,p.neighborhood,p.city,p.phone,a.email_normalized AS email,
    a.cpf_last_two,a.origin,s.expires_at FROM listener_account_session s JOIN listener_account a ON a.id=s.account_id
    JOIN listener_profile p ON p.id=a.listener_profile_id WHERE s.token_hash=$1 AND s.transport=$2 AND s.revoked_at IS NULL
    AND s.expires_at>clock_timestamp() AND a.auth_mode='legacy' AND a.password_hash IS NOT NULL AND a.status='active' AND a.email_verified_at IS NOT NULL AND p.status='active' AND p.deleted_at IS NULL`,[hashListenerToken(token),transport])).rows[0];
  if(!row)throw new AppError(401,'LISTENER_SESSION_INVALID','Entre novamente para acessar seu cadastro.');
  return row;
}
export async function logoutListener(token:string) {
  return transaction(async c=>{
    const result=await c.query<{account_id:string}>(`UPDATE listener_account_session s SET revoked_at=now()
      FROM listener_account a WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND a.id=s.account_id AND a.auth_mode='legacy'
      RETURNING s.account_id`,[hashListenerToken(token)]);
    const accountId=result.rows[0]?.account_id;
    if(accountId)await audit(c,accountId,'session_ended');
    return accountId??null;
  });
}
export async function updateListenerProfile(token:string,transport:'web'|'native',profile:{name:string;neighborhood:string;city:string;phone:string}) {
  await transaction(async c=>{
    // Account lock coordinates updates with reset/revocation; validate the session again after waiting.
    const owner=(await c.query(`SELECT s.account_id FROM listener_account_session s JOIN listener_account a ON a.id=s.account_id
      WHERE s.token_hash=$1 AND a.auth_mode='legacy'`,[hashListenerToken(token)])).rows[0];
    if(!owner)throw invalidLogin();
    await c.query('SELECT id FROM listener_account WHERE id=$1 FOR UPDATE',[owner.account_id]);
    const row=(await c.query(`SELECT a.id,a.listener_profile_id FROM listener_account_session s JOIN listener_account a ON a.id=s.account_id
      JOIN listener_profile p ON p.id=a.listener_profile_id WHERE s.token_hash=$1 AND s.transport=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
      AND a.auth_mode='legacy' AND a.password_hash IS NOT NULL AND a.status='active' AND p.status='active' AND p.deleted_at IS NULL`,[hashListenerToken(token),transport])).rows[0];
    if(!row)throw invalidLogin();
    await c.query('UPDATE listener_profile SET name=$2,neighborhood=$3,city=$4,phone=$5,phone_normalized=$5,updated_at=now() WHERE id=$1',[row.listener_profile_id,profile.name,profile.neighborhood,profile.city,profile.phone]);
    await audit(c,row.id,'profile_updated');
  });
}
export async function resetListenerPassword(token:string,password:string) {
  const passwordHash=await argon2.hash(password,passwordOptions);
  await transaction(async c=>{
    const owner=(await c.query(`SELECT t.account_id FROM listener_account_token t JOIN listener_account a ON a.id=t.account_id
      WHERE t.token_hash=$1 AND t.kind='reset' AND a.auth_mode='legacy'`,[hashListenerToken(token)])).rows[0];
    if(!owner)throw invalidToken();
    const a=(await c.query<Account>("SELECT * FROM listener_account WHERE id=$1 AND auth_mode='legacy' FOR UPDATE",[owner.account_id])).rows[0];
    const t=(await c.query('SELECT id FROM listener_account_token WHERE token_hash=$1 AND kind=\'reset\' AND used_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE',[hashListenerToken(token)])).rows[0];
    if(!a || !a.password_hash || a.status!=='active' || !t)throw invalidToken();
    await c.query('UPDATE listener_account SET password_hash=$2,updated_at=now() WHERE id=$1',[a.id,passwordHash]);
    await c.query('UPDATE listener_account_token SET used_at=now() WHERE account_id=$1 AND used_at IS NULL',[a.id]);
    await c.query('UPDATE listener_account_session SET revoked_at=now() WHERE account_id=$1 AND revoked_at IS NULL',[a.id]);
    await audit(c,a.id,'password_reset');
  });
}
