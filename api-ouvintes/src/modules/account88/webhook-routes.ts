import type {FastifyPluginAsync} from 'fastify';
import {AppError} from '../../lib/errors.js';
import {processAccount88Event} from './webhook-service.js';
export const account88WebhookRoutes:FastifyPluginAsync=async app=>{
 app.removeContentTypeParser('application/json');
 app.addContentTypeParser('application/json',{parseAs:'buffer',bodyLimit:65_536},(_request,body,done)=>done(null,body));
 app.post('/',async(request,reply)=>{
  if(!Buffer.isBuffer(request.body))throw new AppError(400,'ACCOUNT88_WEBHOOK_INVALID','Evento de identidade invalido.');
  const result=await processAccount88Event(request.body,request.headers);
  return reply.code(200).send(result);
 });
};
