import { describe,it,expect } from 'vitest';
import { buildApp } from '../../src/app.js';
describe('HTTP rate-limit error handling',()=>{
 it('preserves actual limiter 429 and Retry-After outside public polls',async()=>{
  const app=await buildApp();
  app.get('/synthetic-rate-limit',{config:{rateLimit:{max:1,timeWindow:'1 minute'}}},async()=>({ok:true}));
  try{
   expect((await app.inject({url:'/synthetic-rate-limit'})).statusCode).toBe(200);
   const r=await app.inject({url:'/synthetic-rate-limit'});
   expect(r.statusCode).toBe(429);expect(r.headers['retry-after']).toBeDefined();
   expect(r.json()).toEqual({statusCode:429,code:'RATE_LIMIT_EXCEEDED',message:'Muitas tentativas. Aguarde antes de tentar novamente.'});
  }finally{await app.close();}
 });
 it('never exposes arbitrary internal messages/details in generic 429 errors',async()=>{
  const app=await buildApp();
  app.get('/synthetic-sensitive-rate-limit',async()=>{throw Object.assign(new Error('PRIVATE_INTERNAL_TOKEN'),{statusCode:429,details:'PRIVATE_PII'});});
  try{
   const r=await app.inject({url:'/synthetic-sensitive-rate-limit'});expect(r.statusCode).toBe(429);
   expect(r.body).not.toContain('PRIVATE');expect(r.body).not.toContain('stack');expect(r.json().code).toBe('RATE_LIMIT_EXCEEDED');
  }finally{await app.close();}
 });
});
