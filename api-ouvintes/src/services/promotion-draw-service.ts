import { createHash, randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/client.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { hasGlobalPermission, loadAuthorizationContext } from './authorization-service.js';

export const PROMOTION_DRAW_ALGORITHM = 'node_crypto_partial_fisher_yates_v1';
export const promotionDrawReadPermissions = ['campaign.read','listener.read','sweepstake.read'];
export interface DrawActor { adminUserId:string; sessionId:string; authzVersion:number }
interface Candidate { receipt:string; registrationNumber:string; participationId:string; profileId:string; ruleVersion:number }
const conflict = (code:string) => new AppError(409,code,'Operacao de apuracao indisponivel; recarregue a promocao.');

export function selectPromotionCandidates<T>(candidates: readonly T[], count:number, rng:(max:number)=>number=randomInt):T[] {
  if(!Number.isInteger(count)||count<1||count>candidates.length)throw conflict('INSUFFICIENT_CANDIDATES');
  const shuffled=[...candidates];
  for(let i=0;i<count;i++) {const j=i+rng(shuffled.length-i);[shuffled[i],shuffled[j]]=[shuffled[j]!,shuffled[i]!];}
  return shuffled.slice(0,count);
}
export function promotionCandidateHash(candidates:Candidate[]) {
  // Canonical tuples survive JSONB object-key reordering when auditing a stored snapshot.
  const canonical=[...candidates].sort((a,b)=>a.receipt<b.receipt?-1:a.receipt>b.receipt?1:0)
    .map(e=>[e.receipt,e.registrationNumber,e.participationId,e.profileId,e.ruleVersion]);
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
async function authorize(c:Pick<PoolClient,'query'>,actor:DrawActor,action?:'draw'|'redraw') {
  const context=await loadAuthorizationContext(actor,c);
  if(!context)throw new AppError(401,'ADMIN_SESSION_INVALID','Sessao invalida ou revogada.');
  if(![...promotionDrawReadPermissions,...(action?['sweepstake.'+action]:[])].every(key=>hasGlobalPermission(context,key)))
    throw new AppError(403,'INSUFFICIENT_PERMISSION','Permissao global insuficiente.');
}
async function campaign(c:Pick<PoolClient,'query'>,id:string,lock=false) {
  const row=(await c.query(`SELECT id,status,type,archived_at FROM campaign WHERE id=$1 ${lock?'FOR UPDATE':''}`,[id])).rows[0];
  if(!row)throw new AppError(404,'CAMPAIGN_NOT_FOUND','Campanha nao encontrada.');
  if(!(await c.query('SELECT 1 FROM promotion_policy WHERE campaign_id=$1',[id])).rowCount)throw conflict('PROMOTION_REQUIRED');
  return row;
}
async function mutableCampaign(c:PoolClient,id:string) {
  if(!env.LISTENER_PROMOTION_DRAWS_ENABLED)throw conflict('PROMOTION_DRAWS_DISABLED');
  const row=await campaign(c,id,true);
  if((await c.query('SELECT 1 FROM sweepstake_profile WHERE campaign_id=$1 AND (archived OR NOT $2::boolean)',[id,env.SWEEPSTAKES_ENABLED])).rowCount)throw conflict('SWEEPSTAKE_UNAVAILABLE');
  if(row.type!=='sweepstake'||row.status!=='closed'||row.archived_at)throw conflict('PROMOTION_NOT_CLOSED');
  if((await c.query('SELECT 1 FROM promotion_award WHERE campaign_id=$1 LIMIT 1',[id])).rowCount)throw conflict('AWARDS_ALREADY_ALLOCATED');
  return row;
}
async function latest(c:Pick<PoolClient,'query'>,id:string) {
  return (await c.query('SELECT * FROM promotion_draw WHERE campaign_id=$1 ORDER BY sequence DESC LIMIT 1',[id])).rows[0];
}
function drawDTO(r:any) {
  return {drawId:r.id,campaignId:r.campaign_id,sequence:r.sequence,ruleVersion:r.rule_version,
    winnerCount:r.winner_count,alternateCount:r.alternate_count,candidateCount:r.candidate_count,
    candidateHash:r.candidate_hash,algorithm:r.algorithm,createdAt:r.created_at.toISOString(),executedBy:r.executed_by,
    previousDrawId:r.previous_draw_id,status:'provisional_pending_verification',selections:r.selections};
}
function requestDTO(r:any) {
  return {requestId:r.id,campaignId:r.campaign_id,previousDrawId:r.previous_draw_id,reason:r.reason,
    requestedBy:r.requested_by,requestedAt:r.requested_at.toISOString(),approvedBy:r.approved_by??null,
    approvedAt:r.approved_at?.toISOString()??null,drawId:r.draw_id??null};
}
async function requestRow(c:Pick<PoolClient,'query'>,id:string) {
  return (await c.query(`SELECT r.*,a.approved_by,a.approved_at,a.draw_id FROM promotion_redraw_request r
    LEFT JOIN promotion_redraw_approval a ON a.request_id=r.id WHERE r.id=$1`,[id])).rows[0];
}
async function transaction<T>(fn:(c:PoolClient)=>Promise<T>) {
  const c=await pool.connect();
  try {await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function audit(c:PoolClient,actor:DrawActor,action:string,id:string,metadata:object) {
  await c.query(`INSERT INTO admin_audit_log(admin_user_id,action,resource_type,resource_id,metadata)
    VALUES($1,$2,'promotion_draw',$3,$4::jsonb)`,[actor.adminUserId,action,id,JSON.stringify(metadata)]);
}
async function candidates(c:PoolClient,id:string,root?:string):Promise<Candidate[]> {
  // One READ COMMITTED statement defines eligibility at snapshot time. No PII is selected.
  // Campaign lock blocks enrollment; avoid account locks in reverse enrollment order.
  const rows=(await c.query(`SELECT e.receipt,e.registration_number::text AS "registrationNumber",
    e.participation_id AS "participationId",e.listener_profile_id AS "profileId",e.rule_version AS "ruleVersion"
    FROM promotion_entry e JOIN campaign_participation cp ON cp.id=e.participation_id
      AND cp.campaign_id=e.campaign_id AND cp.listener_profile_id=e.listener_profile_id
    JOIN listener_profile p ON p.id=e.listener_profile_id JOIN listener_account a ON a.listener_profile_id=p.id
    WHERE e.campaign_id=$1 AND cp.status IN ('eligible','entered')
      AND p.status='active' AND p.deleted_at IS NULL AND a.status='active' AND a.email_verified_at IS NOT NULL
      ${root?`AND EXISTS(SELECT 1 FROM promotion_draw d, jsonb_array_elements(d.candidates) item WHERE d.id=$2 AND item->>'receipt'=e.receipt::text)
      AND NOT EXISTS(SELECT 1 FROM promotion_draw d,jsonb_array_elements(d.selections) item WHERE d.campaign_id=$1 AND item->>'receipt'=e.receipt::text)`:''}
    ORDER BY e.receipt`,root?[id,root]:[id])).rows;
  return rows;
}
async function insertDraw(c:PoolClient,id:string,actor:DrawActor,token:string,rule:any,previous?:any) {
  const root=previous?(await c.query('SELECT id FROM promotion_draw WHERE campaign_id=$1 AND sequence=1',[id])).rows[0].id:undefined;
  const snapshot=await candidates(c,id,root);
  const count=rule.winner_count+rule.alternate_count;
  const selected=selectPromotionCandidates(snapshot,count);
  const selections=selected.map((e,i)=>({receipt:e.receipt,registrationNumber:e.registrationNumber,
    kind:i<rule.winner_count?'winner':'alternate',position:i<rule.winner_count?i+1:i-rule.winner_count+1}));
  const row=(await c.query(`INSERT INTO promotion_draw(campaign_id,sequence,rule_version,winner_count,alternate_count,candidate_count,
    candidate_hash,algorithm,candidates,selections,executed_by,previous_draw_id,request_token)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13) RETURNING *`,
    [id,previous?previous.sequence+1:1,rule.version,rule.winner_count,rule.alternate_count,snapshot.length,
      promotionCandidateHash(snapshot),PROMOTION_DRAW_ALGORITHM,JSON.stringify(snapshot),JSON.stringify(selections),actor.adminUserId,previous?.id??null,token])).rows[0];
  await audit(c,actor,previous?'promotion.redraw.approved':'promotion.draw',row.id,{campaignId:id,sequence:row.sequence,candidateHash:row.candidate_hash,candidateCount:row.candidate_count});
  return row;
}
async function currentRule(c:PoolClient,id:string) {
  return (await c.query(`SELECT r.* FROM promotion_rule r JOIN promotion_policy p ON p.campaign_id=r.campaign_id AND p.current_version=r.version WHERE r.campaign_id=$1`,[id])).rows[0];
}
export async function getPromotionDrawStatus(id:string,actor:DrawActor,filters={page:1,pageSize:20}) {
  return transaction(async c=>{
    await campaign(c,id);await authorize(c,actor);
    const current=await latest(c,id);
    const pending=current?(await c.query(`SELECT r.* FROM promotion_redraw_request r WHERE r.previous_draw_id=$1
      AND NOT EXISTS(SELECT 1 FROM promotion_redraw_approval a WHERE a.request_id=r.id)`,[current.id])).rows[0]:null;
    const total=Number((await c.query('SELECT count(*) FROM promotion_draw WHERE campaign_id=$1',[id])).rows[0].count);
    const history=(await c.query('SELECT * FROM promotion_draw WHERE campaign_id=$1 ORDER BY sequence DESC LIMIT $2 OFFSET $3',[id,filters.pageSize,(filters.page-1)*filters.pageSize])).rows;
    const requests=(await c.query(`SELECT r.*,a.approved_by,a.approved_at,a.draw_id FROM promotion_redraw_request r
      LEFT JOIN promotion_redraw_approval a ON a.request_id=r.id WHERE r.campaign_id=$1 AND r.previous_draw_id=ANY($2::uuid[])
      ORDER BY r.requested_at DESC,r.id DESC`,[id,history.map(d=>d.id)])).rows;
    await authorize(c,actor);
    return {enabled:env.LISTENER_PROMOTION_DRAWS_ENABLED,currentDraw:current?drawDTO(current):null,pendingRedrawRequest:pending?requestDTO(pending):null,
      history:history.map(drawDTO),redrawRequests:requests.map(requestDTO),historyPagination:{...filters,total,totalPages:Math.ceil(total/filters.pageSize)}};
  });
}
export async function drawPromotion(id:string,actor:DrawActor,token:string,ruleVersion:number) {
  return transaction(async c=>{
    await mutableCampaign(c,id);await authorize(c,actor,'draw');
    const repeated=(await c.query('SELECT * FROM promotion_draw WHERE request_token=$1',[token])).rows[0];
    if(repeated) {
      if(repeated.campaign_id!==id||repeated.executed_by!==actor.adminUserId||repeated.previous_draw_id||repeated.rule_version!==ruleVersion)throw conflict('IDEMPOTENCY_CONFLICT');
      await authorize(c,actor,'draw');return {replayed:true,draw:drawDTO(repeated)};
    }
    if(await latest(c,id))throw conflict('DRAW_ALREADY_EXISTS');
    const rule=await currentRule(c,id);
    if(!rule||rule.version!==ruleVersion)throw conflict('RULE_VERSION_CONFLICT');
    const row=await insertDraw(c,id,actor,token,rule);
    // Last authorization is after all writes/possible FK waits; denial rolls back atomically.
    await authorize(c,actor,'draw');return {replayed:false,draw:drawDTO(row)};
  });
}
export async function requestPromotionRedraw(id:string,actor:DrawActor,token:string,previousDrawId:string,reason:string) {
  return transaction(async c=>{
    await mutableCampaign(c,id);await authorize(c,actor,'redraw');
    const repeated=(await c.query('SELECT id,campaign_id,previous_draw_id,requested_by,reason FROM promotion_redraw_request WHERE request_token=$1',[token])).rows[0];
    if(repeated) {
      if(repeated.campaign_id!==id||repeated.requested_by!==actor.adminUserId||repeated.previous_draw_id!==previousDrawId||repeated.reason!==reason)throw conflict('IDEMPOTENCY_CONFLICT');
      const r=await requestRow(c,repeated.id);await authorize(c,actor,'redraw');return {replayed:true,request:requestDTO(r)};
    }
    const current=await latest(c,id);
    if(!current||current.id!==previousDrawId)throw conflict('DRAW_CONFLICT');
    if((await c.query('SELECT 1 FROM promotion_redraw_request WHERE previous_draw_id=$1',[previousDrawId])).rowCount)throw conflict('REDRAW_REQUEST_EXISTS');
    const r=(await c.query(`INSERT INTO promotion_redraw_request(campaign_id,previous_draw_id,reason,requested_by,requester_session_id,requester_authz_version,request_token)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[id,previousDrawId,reason,actor.adminUserId,actor.sessionId,actor.authzVersion,token])).rows[0];
    await audit(c,actor,'promotion.redraw.requested',r.id,{campaignId:id,previousDrawId});
    await authorize(c,actor,'redraw');return {replayed:false,request:requestDTO(r)};
  });
}
export async function approvePromotionRedraw(id:string,requestId:string,actor:DrawActor,token:string) {
  return transaction(async c=>{
    await mutableCampaign(c,id);
    const r=(await c.query('SELECT * FROM promotion_redraw_request WHERE id=$1 AND campaign_id=$2 FOR UPDATE',[requestId,id])).rows[0];
    await authorize(c,actor,'redraw');
    if(!r)throw new AppError(404,'REDRAW_REQUEST_NOT_FOUND','Solicitacao nao encontrada.');
    if(r.requested_by===actor.adminUserId)throw conflict('DIFFERENT_OPERATOR_REQUIRED');
    const requester={adminUserId:r.requested_by,sessionId:r.requester_session_id,authzVersion:r.requester_authz_version};
    await authorize(c,requester,'redraw');
    const approval=(await c.query('SELECT * FROM promotion_redraw_approval WHERE request_token=$1 OR request_id=$2',[token,requestId])).rows[0];
    if(approval) {
      if(approval.request_token!==token||approval.request_id!==requestId||approval.approved_by!==actor.adminUserId)throw conflict('IDEMPOTENCY_CONFLICT');
      const d=(await c.query('SELECT * FROM promotion_draw WHERE id=$1',[approval.draw_id])).rows[0];
      await authorize(c,requester,'redraw');await authorize(c,actor,'redraw');return {replayed:true,draw:drawDTO(d)};
    }
    const current=await latest(c,id);
    if(!current||current.id!==r.previous_draw_id)throw conflict('DRAW_CONFLICT');
    const rule=await currentRule(c,id);
    if(!rule||rule.version!==current.rule_version)throw conflict('RULE_VERSION_CONFLICT');
    const row=await insertDraw(c,id,actor,token,rule,current);
    await c.query('INSERT INTO promotion_redraw_approval(request_id,approved_by,draw_id,request_token) VALUES($1,$2,$3,$4)',[requestId,actor.adminUserId,row.id,token]);
    await authorize(c,requester,'redraw');await authorize(c,actor,'redraw');return {replayed:false,draw:drawDTO(row)};
  });
}
