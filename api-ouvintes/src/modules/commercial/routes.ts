import {receiveCommercialInquiry,CommercialIntakeError} from './application.js';
import {PostgresCommercialIntake} from './repository.js';
import type {FastifyPluginAsync} from 'fastify';
import {z} from 'zod';
import {pool} from '../../database/client.js';
import {AppError} from '../../lib/errors.js';
import {requireAuthentication,requirePermission} from '../../plugins/auth.js';
import {readProgrammingSnapshot} from '../../services/programming-public-snapshot.js';
import {commercialInquirySchema} from './schema.js';
import {canTransitionInquiry,inquiryStates,type InquiryState} from './domain.js';

export const commercialRoutes:FastifyPluginAsync=async app=>{
 app.addHook('onSend',async(_request,reply)=>{reply.header('Cache-Control','private,no-store').header('X-Robots-Tag','noindex');});
 app.post('/public/commercial/inquiries',{bodyLimit:16384,config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(req,reply)=>{
  if(process.env.COMMERCIAL_CAPTURE_ENABLED!=='true')throw new AppError(503,'COMMERCIAL_DISABLED','Atendimento pelo formulario indisponivel.');
  const input=commercialInquirySchema.parse(req.body),key=z.uuid().parse(req.headers['idempotency-key']);
  try {const result=await receiveCommercialInquiry(input,key,new PostgresCommercialIntake(),async id=>{const snapshot=await readProgrammingSnapshot();const program=snapshot.programs.find(p=>p.id===id);return program?{...program,slots:snapshot.slots.filter(slot=>slot.programId===id),revision:snapshot.revision}:null;});return reply.code(result.created?201:200).send({receipt:result.receipt,status:'received'});}catch(error){if(error instanceof CommercialIntakeError)throw new AppError(error.status,error.code,error.message);throw error;}
 });
 await app.register(async admin=>{
  admin.addHook('preHandler',requireAuthentication);
  admin.get('/inquiries',{preHandler:requirePermission('commercial.inquiries.read')},async req=>{
   const q=z.object({state:z.enum(inquiryStates).optional(),page:z.coerce.number().int().min(1).max(100000).default(1)}).strict().parse(req.query);
   const result=await pool.query('SELECT id,receipt,state,version,assigned_to,created_at,payload FROM commercial_inquiries WHERE ($1::text IS NULL OR state=$1) ORDER BY created_at DESC,id DESC LIMIT 26 OFFSET $2',[q.state??null,(q.page-1)*25]);
   return {items:result.rows.slice(0,25),hasMore:result.rows.length>25,page:q.page};
  });
  admin.patch('/inquiries/:id/state',{preHandler:requirePermission('commercial.inquiries.manage')},async req=>{
   const {id}=z.object({id:z.uuid()}).parse(req.params),body=z.object({state:z.enum(inquiryStates),version:z.number().int().positive(),reason:z.string().trim().min(3).max(500)}).strict().parse(req.body);
   const client=await pool.connect();try{await client.query('BEGIN');
    const found=await client.query<{state:InquiryState;version:number}>('SELECT state,version FROM commercial_inquiries WHERE id=$1 FOR UPDATE',[id]);const row=found.rows[0];
    if(!row)throw new AppError(404,'NOT_FOUND','Pedido nao encontrado.');if(row.version!==body.version)throw new AppError(409,'REVISION_CONFLICT','O pedido foi alterado. Atualize a tela.');
    if(!canTransitionInquiry(row.state,body.state))throw new AppError(409,'INVALID_TRANSITION','Mudanca de situacao nao permitida.');
    await client.query('UPDATE commercial_inquiries SET state=$2,version=version+1,updated_at=now() WHERE id=$1',[id,body.state]);
    await client.query("INSERT INTO commercial_inquiry_history(inquiry_id,actor_id,kind,details) VALUES($1,$2,'state_changed',$3::jsonb)",[id,req.user.sub,JSON.stringify({from:row.state,to:body.state,reason:body.reason})]);await client.query('COMMIT');return {state:body.state,version:row.version+1};
   }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  });
 },{prefix:'/admin/commercial'});
};
