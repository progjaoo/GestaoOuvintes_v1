import {createHash} from 'node:crypto';
import {verifyWebhook} from '@clerk/backend/webhooks';
import type {WebhookEvent} from '@clerk/backend';
import {pool} from '../../database/client.js';
import {AppError} from '../../lib/errors.js';
import {env} from '../../config/env.js';
import {getClerkUserAccessState} from './clerk-adapter.js';

function invalid():never{throw new AppError(400,'ACCOUNT88_WEBHOOK_INVALID','Evento de identidade invalido.');}
const unavailable=()=>new AppError(503,'ACCOUNT88_WEBHOOK_RETRY','Nao foi possivel confirmar o estado da Conta 88.');
type UserEvent=WebhookEvent & {type:'user.created'|'user.updated'|'user.deleted';data:{id:string}};
function webhookEvent(value:unknown):{type:string;subject:string|null;timestamp:Date}{
 if(typeof value!=='object'||value===null)return invalid();
 const event=value as {type?:unknown;timestamp?:unknown;data?:{id?:unknown}};
 if(typeof event.type!=='string'||typeof event.timestamp!=='number'||!Number.isFinite(event.timestamp)||event.timestamp<=0)return invalid();
 const subject=typeof event.data?.id==='string'&&event.data.id.length>0&&event.data.id.length<=255?event.data.id:null;
 if(event.type.startsWith('user.')&&!subject)return invalid();
 const milliseconds=event.timestamp<100_000_000_000?event.timestamp*1000:event.timestamp;
 const timestamp=new Date(milliseconds);if(!Number.isFinite(timestamp.getTime()))return invalid();
 return{type:event.type,subject,timestamp};
}
function header(value:string|string[]|undefined):string|undefined{return typeof value==='string'?value:undefined;}
async function providerState(subject:string,eventType:string):Promise<'active'|'blocked'|'deleted'>{
 if(eventType==='user.deleted')return'deleted';
 try{return await getClerkUserAccessState(subject);}catch{throw unavailable();}
}
export async function processAccount88Event(rawBody:Buffer,headers:Record<string,string|string[]|undefined>):Promise<{duplicate:boolean}>{
 const secret=env.ACCOUNT88_CLERK_WEBHOOK_SIGNING_SECRET;
 if(!secret||rawBody.length===0||rawBody.length>65_536)throw invalid();
 const id=header(headers['svix-id']);
 if(!id||id.length>255)throw invalid();
 let parsed:WebhookEvent;
 try{
  const request=new Request('https://account88-webhook.invalid/api/webhooks/account88',{method:'POST',headers:{'svix-id':id,'svix-timestamp':header(headers['svix-timestamp'])??'','svix-signature':header(headers['svix-signature'])??''},body:rawBody});
  parsed=await verifyWebhook(request,{signingSecret:secret});
 }catch{throw invalid();}
 const event=webhookEvent(parsed),digest=createHash('sha256').update(rawBody).digest('hex');
 if((await pool.query('SELECT 1 FROM public_account_webhook_event WHERE event_id=$1',[id])).rowCount)return{duplicate:true};
 const state=event.subject&&parsed.type.startsWith('user.')?await providerState(event.subject,event.type):null;
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  if(event.subject){
   await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`account88-provider:${env.ACCOUNT88_CLERK_ISSUER}:${event.subject}`]);
  }
  const inserted=await client.query(`INSERT INTO public_account_webhook_event(event_id,issuer,subject,event_type,event_timestamp,payload_sha256)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(event_id) DO NOTHING RETURNING event_id`,
    [id,env.ACCOUNT88_CLERK_ISSUER,event.subject,parsed.type,event.timestamp,digest]);
  if(!inserted.rowCount){await client.query('COMMIT');return{duplicate:true};}
  if(!event.subject||!state){await client.query('COMMIT');return{duplicate:false};}
  const latest=(await client.query<{state:string;event_timestamp:Date}>(`SELECT state,event_timestamp FROM public_account_provider_state WHERE issuer=$1 AND subject=$2 FOR UPDATE`,[env.ACCOUNT88_CLERK_ISSUER,event.subject])).rows[0];
  if(latest&&(latest.state==='deleted'||latest.event_timestamp>=event.timestamp)){
   await client.query('COMMIT');return{duplicate:true};
  }
  await client.query(`INSERT INTO public_account_provider_state(issuer,subject,state,event_timestamp)
    VALUES($1,$2,$3,$4) ON CONFLICT(issuer,subject) DO UPDATE SET state=EXCLUDED.state,event_timestamp=EXCLUDED.event_timestamp,updated_at=clock_timestamp()`,
    [env.ACCOUNT88_CLERK_ISSUER,event.subject,state,event.timestamp]);
  if(state==='blocked'||state==='deleted'){
   const terminal=state==='deleted'?'closed':'blocked';
   await client.query(`UPDATE public_account_credential c SET status='revoked',updated_at=clock_timestamp()
    FROM public_account p WHERE p.id=c.public_account_id AND c.issuer=$1 AND c.subject=$2`,[env.ACCOUNT88_CLERK_ISSUER,event.subject]);
   await client.query(`UPDATE public_account p SET state=CASE WHEN p.state='closed' THEN 'closed' ELSE $3 END,updated_at=clock_timestamp()
    FROM public_account_credential c WHERE c.public_account_id=p.id AND c.issuer=$1 AND c.subject=$2`,[env.ACCOUNT88_CLERK_ISSUER,event.subject,terminal]);
  }
  await client.query('COMMIT');return{duplicate:false};
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
export async function reconcileAccount88(publicAccountId:string):Promise<void>{
 const result=await pool.query<{issuer:string;subject:string;state:string}>(`SELECT c.issuer,c.subject,p.state FROM public_account p JOIN public_account_credential c ON c.public_account_id=p.id WHERE p.id=$1`,[publicAccountId]);
 const identity=result.rows[0];if(!identity)throw new AppError(404,'ACCOUNT88_NOT_FOUND','Conta 88 indisponivel.');
 if(identity.state==='closed')return;
 let state:'active'|'blocked';try{state=await getClerkUserAccessState(identity.subject);}catch{throw unavailable();}
 if(state!=='blocked')return;
 const client=await pool.connect();try{await client.query('BEGIN');await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`account88-provider:${identity.issuer}:${identity.subject}`]);
  await client.query(`UPDATE public_account_credential SET status='revoked',updated_at=clock_timestamp() WHERE issuer=$1 AND subject=$2`,[identity.issuer,identity.subject]);
  await client.query(`UPDATE public_account SET state=CASE WHEN state='closed' THEN 'closed' ELSE 'blocked' END,updated_at=clock_timestamp() WHERE id=$1`,[publicAccountId]);
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
