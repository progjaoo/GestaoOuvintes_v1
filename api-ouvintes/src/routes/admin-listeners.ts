import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { pool } from '../database/client.js';
import { requireAuthentication,requirePermission } from '../plugins/auth.js';
import { hasGlobalPermission } from '../services/authorization-service.js';
import { AppError } from '../lib/errors.js';
import { promotionOperationsQuery } from '../schemas/promotion-query.js';
import { queryPromotionOperations } from '../services/promotion-operations-service.js';
import { awardReadPermissions } from '../services/promotion-award-service.js';
import { recordSecurityEvent } from '../services/security/audit-event.js';
const projection=`p.id,p.name,p.neighborhood,p.city,p.status,p.created_at AS "createdAt",COALESCE(a.origin,'legacy') AS origin,
 CASE WHEN a.status='active' THEN 'verified' WHEN a.id IS NOT NULL THEN 'pending' ELSE 'legacy' END AS "accountStatus",
 a.email_normalized AS email,p.phone,CASE WHEN a.cpf_last_two IS NULL THEN NULL ELSE '***.***.***-'||a.cpf_last_two END AS "cpfMasked",
 (SELECT count(*)::int FROM campaign_participation cp WHERE cp.listener_profile_id=p.id) AS "participationsCount"`;
const from='FROM listener_profile p LEFT JOIN listener_account a ON a.listener_profile_id=p.id';
const historyQuerySchema=z.object({page:z.coerce.number().int().min(1).max(1000000).default(1),pageSize:z.coerce.number().int().min(1).max(50).default(20)}).strict();
const querySchema=z.object({page:z.coerce.number().int().min(1).default(1),pageSize:z.coerce.number().int().min(1).max(50).default(20),q:z.string().trim().max(100).default(''),city:z.string().trim().max(120).default(''),origin:z.enum(['web','expo_ios','expo_android','legacy']).optional(),accountStatus:z.enum(['verified','pending','legacy']).optional()}).strict();
export const adminListenerRoutes:FastifyPluginAsync=async app=>{
  app.addHook('preHandler',requireAuthentication);
  // Directory and persisted account history require GLOBAL read, never a host/program scope.
  app.addHook('preHandler',requirePermission('listener.read'));
  app.addHook('onRequest',async(_request,reply)=>{reply.header('Cache-Control','private, no-store');});
  app.get('/:id/promotion-awards', { preHandler: awardReadPermissions.map(requirePermission) }, async request => {
    const {id}=z.object({id:z.uuid()}).strict().parse(request.params);
    return queryPromotionOperations({adminUserId:request.user.sub,sessionId:request.user.sid,authzVersion:request.user.authzVersion},promotionOperationsQuery.parse(request.query),id);
  });
  app.get('/',async request=>{
    const f=querySchema.parse(request.query);
    const params:unknown[]=[];const where=['p.deleted_at IS NULL'];
    const add=(value:unknown)=>{params.push(value);return '$'+params.length;};
    if(f.q) {const k=add('%'+f.q.replace(/[\\%_]/g,'\\$&')+'%');where.push(`(p.name ILIKE ${k} OR p.neighborhood ILIKE ${k} OR p.city ILIKE ${k})`);}
    if(f.city)where.push('p.city='+add(f.city));
    if(f.origin)where.push("COALESCE(a.origin,'legacy')="+add(f.origin));
    if(f.accountStatus)where.push(`(CASE WHEN a.status='active' THEN 'verified' WHEN a.id IS NOT NULL THEN 'pending' ELSE 'legacy' END)=`+add(f.accountStatus));
    const filter=' WHERE '+where.join(' AND ');
    const total=Number((await pool.query('SELECT count(*) '+from+filter,params)).rows[0].count);
    const rows=(await pool.query('SELECT '+projection+' '+from+filter+' ORDER BY p.created_at DESC,p.id LIMIT '+add(f.pageSize)+' OFFSET '+add((f.page-1)*f.pageSize),params)).rows;
    const canRead=hasGlobalPermission(request.authz,'listener.phone.read');
    recordSecurityEvent(request.log,{
      type:'privacy.data.read',actorId:request.authz?.adminUserId,resourceType:'listener_directory',
      outcome:'success',requestId:request.id,fieldNames:canRead?['name','neighborhood','city','phone','email','cpf','status']:['name','neighborhood','city','status'],
    });
    return {data:rows.map(r=>({...r,...(!canRead?{phone:null,email:null,cpfMasked:null}:{})})),pagination:{page:f.page,pageSize:f.pageSize,total,totalPages:Math.ceil(total/f.pageSize)}};
  });
  app.get('/:id',async request=>{
    const {id}=z.object({id:z.uuid()}).parse(request.params);
    const history=historyQuerySchema.parse(request.query);
    const profile=(await pool.query('SELECT '+projection+' '+from+' WHERE p.id=$1 AND p.deleted_at IS NULL',[id])).rows[0];
    if(!profile)throw new AppError(404,'LISTENER_NOT_FOUND','Ouvinte nao encontrado.');
    if(!hasGlobalPermission(request.authz,'listener.phone.read')){profile.phone=null;profile.email=null;profile.cpfMasked=null;}
    const participations=(await pool.query(`SELECT cp.id,c.name AS "campaignName",cp.status,cp.created_at AS "createdAt",cp.source
      FROM campaign_participation cp JOIN campaign c ON c.id=cp.campaign_id WHERE cp.listener_profile_id=$1 ORDER BY cp.created_at DESC,cp.id DESC LIMIT $2 OFFSET $3`,[id,history.pageSize,(history.page-1)*history.pageSize])).rows;
    const n=(await pool.query('SELECT count(*)::int AS n FROM radio_poll_submission WHERE listener_profile_id=$1 AND participation_id IS NOT NULL',[id])).rows[0].n;
    recordSecurityEvent(request.log,{
      type:'privacy.data.read',actorId:request.authz?.adminUserId,resourceType:'listener_profile',resourceId:id,
      outcome:'success',requestId:request.id,fieldNames:hasGlobalPermission(request.authz,'listener.phone.read')?
        ['name','neighborhood','city','phone','email','cpf','status']:['name','neighborhood','city','status'],
    });
    return {profile,participations,pollParticipationsCount:n,participationsPagination:{...history,total:profile.participationsCount,totalPages:Math.ceil(profile.participationsCount/history.pageSize)}};
  });
};
