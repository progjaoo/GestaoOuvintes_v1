import { enrollPromotion, getPublicPromotion, promotionSlug, promotionEntryInput } from '../services/promotion-service.js';
import {listenerSessionSummary} from '../services/listener-session-summary-service.js';
import { promotionPageQuery } from '../schemas/promotion-query.js';
import { listOwnPromotionEntries } from '../services/public-promotion-query-service.js';
import { isIP } from 'node:net';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { csrfForToken, emailSchema, listenerProfileSchema, listenerSignupSchema, passwordSchema, sameSecret } from '../lib/listener-security.js';
import { getListenerSession, loginListener, logoutListener, requestListenerEmail, resetListenerPassword, signupListener, updateListenerProfile, verifyListenerEmail } from '../services/listener-account-service.js';
import { createRequestBudgetEnforcer, enforceNamedRequestBudget } from '../services/security/request-budget.js';
import { recordSecurityEvent } from '../services/security/audit-event.js';

const tokenSchema=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const message={message:'Se os dados permitirem, enviaremos as instrucoes para o e-mail informado.'};
const requestBudget=createRequestBudgetEnforcer();
const clientIps=new WeakMap<FastifyRequest,string>();
function transport(request:FastifyRequest):'web'|'native' {
  const client=request.headers['x-listener-client'];
  if(client!=='web' && client!=='native')throw new AppError(400,'LISTENER_CLIENT_REQUIRED','Informe o tipo de cliente.');
  return client;
}
function sessionToken(request:FastifyRequest) {
  const type=transport(request);
  if(type==='native') {
    if(request.headers.cookie)throw new AppError(400,'LISTENER_TRANSPORT_INVALID','Requisicao invalida.');
    const parsed=tokenSchema.safeParse(request.headers.authorization?.replace(/^Bearer /,''));
    if(!parsed.success)throw new AppError(401,'LISTENER_SESSION_INVALID','Entre novamente.');
    return {token:parsed.data,type};
  }
  if(request.headers.authorization)throw new AppError(400,'LISTENER_TRANSPORT_INVALID','Requisicao invalida.');
  const cookies=(request.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('radio88_listener='));
  const parsed=tokenSchema.safeParse(cookies.length===1?cookies[0]!.slice('radio88_listener='.length):'');
  if(!parsed.success)throw new AppError(401,'LISTENER_SESSION_INVALID','Entre novamente.');
  return {token:parsed.data,type};
}
function validateMutation(request:FastifyRequest) {
  const type=transport(request);
  if(type==='native') {
    // Browser requests cannot switch to native transport to bypass Origin/CSRF checks.
    if(request.headers.origin || request.headers.cookie || request.headers['sec-fetch-site'])throw new AppError(403,'LISTENER_ORIGIN_INVALID','Origem nao autorizada.');
  } else if(request.headers.origin!==new URL(env.LISTENER_APP_BASE_URL!).origin) {
    throw new AppError(403,'LISTENER_ORIGIN_INVALID','Origem nao autorizada.');
  }
}
function checkCsrf(request:FastifyRequest,token:string,type:'web'|'native') {
  if(type==='web' && !sameSecret(String(request.headers['x-csrf-token']??''),csrfForToken(token)))throw new AppError(403,'LISTENER_CSRF_INVALID','Atualize a pagina e tente novamente.');
}
function cookie(token:string,clear=false) {
  const secure=new URL(env.LISTENER_APP_BASE_URL!).protocol==='https:';
  return `radio88_listener=${token}; HttpOnly; SameSite=Lax; Path=/api/listener-account; Max-Age=${clear?0:43200}${secure?'; Secure':''}`;
}
export const listenerAccountRoutes:FastifyPluginAsync=async app=>{
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('Cache-Control','private, no-store').header('Pragma','no-cache').header('X-Robots-Tag','noindex, nofollow');
    transport(request);
    if(request.method!=='GET')validateMutation(request);
    let clientIp=request.raw.socket.remoteAddress??'unknown';
    if(transport(request)==='web') {
      if(!sameSecret(String(request.headers['x-listener-proxy-authorization']??''),env.LISTENER_WEB_PROXY_SECRET!))throw new AppError(403,'LISTENER_PROXY_INVALID','Origem nao autorizada.');
      const forwarded=request.headers['x-listener-client-ip'];
      if(typeof forwarded!=='string'||!isIP(forwarded))throw new AppError(403,'LISTENER_PROXY_INVALID','Origem nao autorizada.');
      clientIp=forwarded;
    } else if(env.VERCEL_ENV) {
      const edgeIp=request.headers['x-vercel-forwarded-for'];
      if(typeof edgeIp!=='string'||!isIP(edgeIp))throw new AppError(403,'LISTENER_PROXY_INVALID','Origem nao autorizada.');
      clientIp=edgeIp;
    }
    clientIps.set(request,clientIp);
    await enforceNamedRequestBudget('ip:'+clientIp,80,900);
  });
  const limited=async(email:string,action:string)=>{
    await enforceNamedRequestBudget(action+':'+email,8,900);
  };
  app.get('/promotion-entries',async request=>{
    const {token,type}=sessionToken(request);
    if(type==='native' && (request.headers.origin || request.headers['sec-fetch-site']))throw new AppError(403,'LISTENER_ORIGIN_INVALID','Origem nao autorizada.');
    return listOwnPromotionEntries(token,type,promotionPageQuery.parse(request.query));
  });
  app.get('/session-summary',async request=>{
    z.object({}).strict().parse(request.query);
    const {token,type}=sessionToken(request);
    if(type==='native'&&(request.headers.origin||request.headers['sec-fetch-site']))throw new AppError(403,'LISTENER_ORIGIN_INVALID','Origem nao autorizada.');
    return listenerSessionSummary(token,type);
  });
  app.get('/promotions/:slug',async request=>{
    const {slug}=z.object({slug:promotionSlug}).strict().parse(request.params);
    return getPublicPromotion(slug);
  });
  app.post('/promotions/:slug/entries',async(request,reply)=>{
    const {slug}=z.object({slug:promotionSlug}).strict().parse(request.params);
    const input=promotionEntryInput.parse(request.body);
    const {token,type}=sessionToken(request);checkCsrf(request,token,type);
    const result=await enrollPromotion(token,type,slug,input);
    return reply.code(result.created?201:200).send(result);
  });
  app.post('/signup',async(request,reply)=>{
    if(env.ACCOUNT88_SIGNUP_ENABLED)throw new AppError(409,'ACCOUNT88_SIGNUP_REQUIRED','Crie sua conta pela Conta 88.');
    const input=listenerSignupSchema.parse(request.body);
    if(transport(request)==='web' && input.origin!=='web')throw new AppError(400,'LISTENER_ORIGIN_INVALID','Canal invalido.');
    if(transport(request)==='native' && input.origin==='web')throw new AppError(400,'LISTENER_ORIGIN_INVALID','Canal invalido.');
    const clientIp=clientIps.get(request);if(!clientIp)throw new AppError(503,'REQUEST_BUDGET_UNAVAILABLE','Servico temporariamente indisponivel.');
    await requestBudget.enforceIp({bucket:'listener.signup',ipKey:clientIp,ip:{limit:10,windowSeconds:900}});
    await limited(input.email,'signup');await signupListener(input);return reply.code(202).send(message);
  });
  app.post('/login',async(request,reply)=>{
    const input=z.object({email:emailSchema,password:z.string().min(1).max(128)}).strict().parse(request.body);
    await limited(input.email,'login');
    const result=await loginListener(input.email,input.password,transport(request));
    recordSecurityEvent(request.log,{type:'auth.login',actorId:result.accountId,resourceType:'listener_account',resourceId:result.accountId,outcome:'success',requestId:request.id});
    if(transport(request)==='native')return {accessToken:result.token,expiresAt:result.expiresAt};
    reply.header('Set-Cookie',cookie(result.token));return {csrfToken:csrfForToken(result.token),expiresAt:result.expiresAt};
  });
  app.get('/session',async request=>{
    const {token,type}=sessionToken(request),s=await getListenerSession(token,type);
    return {profile:{id:s.profile_id,name:s.name,neighborhood:s.neighborhood,city:s.city,phone:s.phone,email:s.email,cpfMasked:'***.***.***-'+s.cpf_last_two,origin:s.origin},expiresAt:s.expires_at,...(type==='web'?{csrfToken:csrfForToken(token)}:{})};
  });
  app.post('/logout',async(request,reply)=>{
    const {token,type}=sessionToken(request);checkCsrf(request,token,type);const accountId=await logoutListener(token);
    if(accountId)recordSecurityEvent(request.log,{type:'auth.logout',actorId:accountId,resourceType:'listener_account',resourceId:accountId,outcome:'success',requestId:request.id});
    if(type==='web')reply.header('Set-Cookie',cookie('',true));return reply.code(204).send();
  });
  app.patch('/profile',async(request,reply)=>{
    const {token,type}=sessionToken(request);checkCsrf(request,token,type);
    await updateListenerProfile(token,type,listenerProfileSchema.parse(request.body));return reply.code(204).send();
  });
  for(const [path,kind] of [['request-verification','verify'],['forgot-password','reset']] as const) {
    app.post('/'+path,async(request,reply)=>{
      const {email}=z.object({email:emailSchema}).strict().parse(request.body);
      if(kind==='reset') {
        const clientIp=clientIps.get(request);if(!clientIp)throw new AppError(503,'REQUEST_BUDGET_UNAVAILABLE','Servico temporariamente indisponivel.');
        await requestBudget.enforcePrincipal({bucket:'listener.password-recovery',principal:{key:email.trim().toLowerCase(),limit:3,windowSeconds:900}});
        await requestBudget.enforceIp({bucket:'listener.password-recovery',ipKey:clientIp,ip:{limit:10,windowSeconds:900}});
      }
      await limited(email,'email');await requestListenerEmail(email,kind);return reply.code(202).send(message);
    });
  }
  app.post('/verify-email',async(request,reply)=>{
    const input=z.object({token:tokenSchema,password:z.string().min(1).max(128)}).strict().parse(request.body);
    await requestBudget.enforcePrincipal({bucket:'listener.verify.consume',principal:{key:input.token,limit:10,windowSeconds:60}});
    const clientIp=clientIps.get(request);if(!clientIp)throw new AppError(503,'REQUEST_BUDGET_UNAVAILABLE','Servico temporariamente indisponivel.');
    await requestBudget.enforceIp({bucket:'listener.verify.consume',ipKey:clientIp,ip:{limit:10,windowSeconds:60}});
    await verifyListenerEmail(input.token,input.password);return reply.code(204).send();
  });
  app.post('/reset-password',async(request,reply)=>{
    const input=z.object({token:tokenSchema,password:passwordSchema}).strict().parse(request.body);
    await requestBudget.enforcePrincipal({bucket:'listener.reset.consume',principal:{key:input.token,limit:10,windowSeconds:60}});
    const clientIp=clientIps.get(request);if(!clientIp)throw new AppError(503,'REQUEST_BUDGET_UNAVAILABLE','Servico temporariamente indisponivel.');
    await requestBudget.enforceIp({bucket:'listener.reset.consume',ipKey:clientIp,ip:{limit:10,windowSeconds:60}});
    await resetListenerPassword(input.token,input.password);return reply.code(204).send();
  });
};
