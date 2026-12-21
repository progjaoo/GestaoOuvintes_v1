import { z } from 'zod';
import { pool } from '../database/client.js';
import { AppError } from '../lib/errors.js';
import { createLegacyAuthProof, type LegacyListenerAuthProof } from './listener-auth-proof.js';
import { assertSamePrincipal } from '../modules/account88/repository.js';
import type { ListenerAuthProof } from '../modules/account88/types.js';
import { env } from '../config/env.js';
import type { PoolClient } from 'pg';

export const promotionSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100);
export const promotionRuleInput = z.object({
  expectedVersion: z.number().int().nonnegative(),
  regulation: z.string().trim().min(20).max(12000),
  externalRequirements: z.string().trim().max(2000),
  enrollmentEnabled: z.boolean(),
  winnerCount: z.number().int().min(1).max(100).default(1),
  alternateCount: z.number().int().min(0).max(100).default(0),
}).strict();
export const promotionEntryInput = z.object({ruleVersion:z.number().int().positive(),accepted:z.literal(true)}).strict();
export type PromotionEntryInput = z.infer<typeof promotionEntryInput>;
export interface PromotionReceipt { created: boolean; receipt: string; registrationNumber: string; ruleVersion: number; acceptedAt: Date; }
const fail=(code:string,message:string)=>new AppError(409,code,message);
async function transaction<T>(fn:(c:PoolClient)=>Promise<T>) {
  const c=await pool.connect();
  try {await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}
  catch(e){await c.query('ROLLBACK');throw e;} finally {c.release();}
}
export async function getPromotionRules(id:string) {
  return (await pool.query(`SELECT r.version,r.regulation,r.external_requirements AS "externalRequirements",r.created_at AS "createdAt",
    p.enrollment_enabled AS "enrollmentEnabled",p.current_version AS "currentVersion",
    r.winner_count AS "winnerCount",r.alternate_count AS "alternateCount"
    FROM promotion_rule r JOIN promotion_policy p USING(campaign_id) WHERE r.campaign_id=$1 ORDER BY r.version DESC`,[id])).rows;
}
export async function getPromotionRulesFreeze(id:string) {
  const frozen=Boolean((await pool.query('SELECT 1 FROM promotion_entry WHERE campaign_id=$1 LIMIT 1',[id])).rowCount);
  return {frozen,frozenReason:frozen?'entries_exist':null};
}
export async function setPromotionRules(id:string,input:z.input<typeof promotionRuleInput>,adminId:string) {
  return transaction(async c=>{
    const campaign=(await c.query('SELECT * FROM campaign WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!campaign)throw new AppError(404,'CAMPAIGN_NOT_FOUND','Campanha nao encontrada.');
    if((await c.query('SELECT 1 FROM sweepstake_profile WHERE campaign_id=$1',[id])).rowCount)throw fail('SWEEPSTAKE_MANAGED_SEPARATELY','Use a area Sorteios.');
    const policy=(await c.query('SELECT * FROM promotion_policy WHERE campaign_id=$1',[id])).rows[0];
    if((policy?.current_version??0)!==input.expectedVersion)throw fail('RULE_VERSION_CONFLICT','Recarregue o regulamento antes de salvar.');
    if(!policy && (campaign.status!=='draft' || (await c.query(`SELECT 1 FROM campaign_participation WHERE campaign_id=$1 UNION ALL SELECT 1 FROM listener_registration WHERE campaign_id=$1 LIMIT 1`,[id])).rowCount))throw fail('PROMOTION_OPT_IN_DRAFT_ONLY','Opt-in somente em rascunho sem inscricoes legadas.');
    if((await c.query('SELECT 1 FROM promotion_entry WHERE campaign_id=$1 LIMIT 1',[id])).rowCount)throw fail('PROMOTION_RULES_FROZEN','Regulamento congelado apos a primeira inscricao.');
    const version=input.expectedVersion+1;
    await c.query(`INSERT INTO promotion_policy(campaign_id,current_version,enrollment_enabled) VALUES($1,$2,$3)
      ON CONFLICT(campaign_id) DO UPDATE SET current_version=$2,enrollment_enabled=$3`,[id,version,input.enrollmentEnabled]);
    await c.query('INSERT INTO promotion_rule(campaign_id,version,regulation,external_requirements,created_by,winner_count,alternate_count) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,version,input.regulation,input.externalRequirements,adminId,input.winnerCount??1,input.alternateCount??0]);
    return {version};
  });
}
export async function getPublicPromotion(slug:string) {
  const marker=(await pool.query('SELECT c.id FROM campaign c JOIN sweepstake_profile s ON s.campaign_id=c.id WHERE c.slug=$1',[slug])).rows[0];
  if(marker){if(!env.SWEEPSTAKES_ENABLED)throw new AppError(404,'PROMOTION_NOT_FOUND','Promocao indisponivel.');const client=await pool.connect();try{const{publishedDTO}=await import('../modules/sweepstakes/read-model.js');const page=await publishedDTO(client,marker.id);return{slug,title:page.title,version:page.ruleVersion,regulation:page.regulation,externalRequirements:page.externalRequirements,winnerCount:page.winnerCount,alternateCount:page.alternateCount,enrollmentEnabled:page.enrollmentEnabled,externalVerification:'manual_by_marketing'};}finally{client.release();}}
  const row=(await pool.query(`SELECT c.slug,c.title,r.version,r.regulation,r.external_requirements AS "externalRequirements",
    r.winner_count AS "winnerCount",r.alternate_count AS "alternateCount",
    (p.enrollment_enabled AND c.status='active' AND c.archived_at IS NULL AND c.starts_at<=clock_timestamp()
    AND (c.ends_at IS NULL OR c.ends_at>clock_timestamp())) AS "enrollmentEnabled"
    FROM campaign c JOIN promotion_policy p ON p.campaign_id=c.id JOIN promotion_rule r ON r.campaign_id=c.id AND r.version=p.current_version WHERE c.slug=$1 AND c.status<>'draft' AND c.archived_at IS NULL`,[slug])).rows[0];
  if(!row)throw new AppError(404,'PROMOTION_NOT_FOUND','Promocao indisponivel.');
  return {...row,enrollmentEnabled:env.LISTENER_PROMOTIONS_ENABLED && row.enrollmentEnabled,externalVerification:'manual_by_marketing'};
}
export async function enrollPromotion(token:string,transport:'web'|'native',slug:string,input:PromotionEntryInput): Promise<PromotionReceipt> {
  if(!env.LISTENER_PROMOTIONS_ENABLED)throw new AppError(404,'PROMOTION_UNAVAILABLE','Inscricoes indisponiveis.');
  return enrollPromotionWithProof(await createLegacyAuthProof(token,transport),slug,input);
}
export async function enrollPromotionWithProof(proof:ListenerAuthProof,slug:string,input:PromotionEntryInput): Promise<PromotionReceipt> {
  if(!env.LISTENER_PROMOTIONS_ENABLED)throw new AppError(404,'PROMOTION_UNAVAILABLE','Inscricoes indisponiveis.');
  const principal={...proof.principal};
  return transaction(async c=>{
    // Preserve account → legacy session (if any) → profile → campaign lock ordering.
    const locked=await c.query('SELECT id FROM listener_account WHERE id=$1 FOR UPDATE',[principal.listenerAccountId]);
    if(!locked.rowCount)throw new AppError(401,'LISTENER_SESSION_INVALID','Entre novamente.');
    let source:'web'|'expo'='web';
    if(principal.source==='legacy'){
      const sessionId=(proof as LegacyListenerAuthProof).legacySessionId;
      const session=(await c.query<{transport:string}>(
        'SELECT transport FROM listener_account_session WHERE id=$1 AND account_id=$2 FOR UPDATE',
        [sessionId,principal.listenerAccountId])).rows[0];
      if(!session)throw new AppError(401,'LISTENER_SESSION_INVALID','Entre novamente.');
      source=session.transport==='native'?'expo':'web';
    }
    await c.query('SELECT id FROM listener_profile WHERE id=$1 FOR UPDATE',[principal.profileId]);
    const campaign=(await c.query('SELECT id FROM campaign WHERE slug=$1 FOR UPDATE',[slug])).rows[0];
    if(campaign&&(await c.query('SELECT 1 FROM sweepstake_profile WHERE campaign_id=$1',[campaign.id])).rowCount){
      if(!env.SWEEPSTAKES_ENABLED)throw fail('SWEEPSTAKES_DISABLED','Inscricoes indisponiveis.');
      if(!(await c.query('SELECT 1 FROM sweepstake_profile s JOIN sweepstake_publication p ON p.campaign_id=s.campaign_id AND p.revision_id=s.current_revision_id WHERE s.campaign_id=$1 AND NOT s.archived AND p.active',[campaign.id])).rowCount)throw fail('SWEEPSTAKE_NOT_PUBLISHED','Pagina atual indisponivel.');
    }
    const revalidated=await proof.revalidate(c);
    assertSamePrincipal(principal,revalidated);
    const profile=(await c.query(`SELECT p.id FROM listener_account a JOIN listener_profile p ON p.id=a.listener_profile_id
      WHERE a.id=$1 AND p.id=$2 AND a.auth_mode=$3 AND a.public_account_id IS NOT DISTINCT FROM $4::uuid
      AND a.status='active' AND a.email_verified_at IS NOT NULL AND a.cpf_lookup IS NOT NULL AND a.cpf_ciphertext IS NOT NULL
      AND p.status='active' AND p.deleted_at IS NULL AND length(trim(p.name))>0 AND length(trim(p.neighborhood))>0 AND length(trim(p.city))>0 AND length(trim(p.phone))>0`,
      [principal.listenerAccountId,principal.profileId,principal.source,principal.publicAccountId])).rows[0];
    if(!profile)throw new AppError(401,'LISTENER_SESSION_INVALID','Entre novamente e complete seu perfil.');
    if(!campaign)throw fail('PROMOTION_UNAVAILABLE','Promocao indisponivel.');
    const policy=(await c.query(`SELECT p.* FROM promotion_policy p JOIN campaign c ON c.id=p.campaign_id
      WHERE c.id=$1 AND p.enrollment_enabled AND c.status='active' AND c.archived_at IS NULL AND c.starts_at<=clock_timestamp()
      AND (c.ends_at IS NULL OR c.ends_at>clock_timestamp())`,[campaign.id])).rows[0];
    if(!policy)throw fail('PROMOTION_CLOSED','Promocao encerrada ou indisponivel.');
    if(policy.current_version!==input.ruleVersion)throw fail('RULE_VERSION_CONFLICT','O regulamento mudou. Leia novamente.');
    const existing=(await c.query(`SELECT receipt,registration_number::text AS "registrationNumber",rule_version AS "ruleVersion",accepted_at AS "acceptedAt" FROM promotion_entry WHERE campaign_id=$1 AND listener_profile_id=$2`,[campaign.id,profile.id])).rows[0];
    if(existing)return {created:false,...existing};
    const participation=(await c.query(`INSERT INTO campaign_participation(campaign_id,listener_profile_id,source,status) VALUES($1,$2,$3,'eligible') RETURNING id`,[campaign.id,profile.id,source])).rows[0];
    const receipt=(await c.query(`INSERT INTO promotion_entry(campaign_id,listener_profile_id,participation_id,rule_version,registration_number) VALUES($1,$2,$3,$4,$5)
      RETURNING receipt,registration_number::text AS "registrationNumber",rule_version AS "ruleVersion",accepted_at AS "acceptedAt"`,[campaign.id,profile.id,participation.id,input.ruleVersion,policy.next_number])).rows[0];
    await c.query('UPDATE promotion_policy SET next_number=next_number+1 WHERE campaign_id=$1',[campaign.id]);
    return {created:true,...receipt};
  });
}

export async function rejectProtectedLegacyCampaign(id:string) {
  if((await pool.query('SELECT 1 FROM promotion_policy WHERE campaign_id=$1 UNION ALL SELECT 1 FROM sweepstake_profile WHERE campaign_id=$1 LIMIT 1',[id])).rowCount)
    throw new AppError(409,'AUTHENTICATED_PROMOTION_REQUIRED','Entre na sua conta para se inscrever nesta promocao.');
}
