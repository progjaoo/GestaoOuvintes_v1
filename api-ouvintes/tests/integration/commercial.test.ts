import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {buildApp} from '../../src/app.js';
import {pool} from '../../src/database/client.js';
import type {FastifyInstance} from 'fastify';
const suite=process.env.RUN_COMMERCIAL_TESTS==='true'?describe:describe.skip;
suite('commercial PostgreSQL isolated flow',()=>{
 let app:FastifyInstance;
 const input={schemaVersion:1,contact:{name:'Synthetic Commercial',email:'synthetic-'+randomUUID()+'@example.test',company:'Synthetic company',city:'Synthetic city',phone:null,role:null},campaign:{programId:null,format:null,desiredPeriod:null,message:null},preferences:{commercialUpdatesRequested:true},privacyVersion:'commercial-v1'};
 beforeAll(async()=>{const url=new URL(process.env.DATABASE_URL!);if(url.hostname!=='127.0.0.1'||url.pathname!=='/radio88_commercial_20261124_test')throw Error('Dedicated disposable DB required');app=await buildApp();await app.ready();});
 afterAll(async()=>{await app?.close();await pool.end();});
 it('persists once, returns no PII, records intent only and holds notification',async()=>{
  const key=randomUUID(),call=(payload:any)=>app.inject({method:'POST',url:'/api/public/commercial/inquiries',headers:{'idempotency-key':key},payload});
  const first=await call(input);expect(first.statusCode,first.body).toBe(201);expect(first.json()).toEqual({receipt:expect.stringMatching(/^88-[a-f0-9]{32}$/),status:'received'});
  const second=await call(input);expect(second.statusCode).toBe(200);expect(second.json()).toEqual(first.json());
  expect((await call({...input,contact:{...input.contact,company:'Changed'}})).statusCode).toBe(409);
  expect((await pool.query('SELECT count(*) FROM commercial_inquiries WHERE idempotency_key=$1',[key])).rows[0].count).toBe('1');
  const sub=await pool.query('SELECT s.state,c.advertiser_status,c.email_verified_at FROM commercial_update_subscriptions s JOIN commercial_contacts c ON c.id=s.contact_id WHERE c.email_normalized=$1',[input.contact.email]);expect(sub.rows[0]).toMatchObject({state:'pending_confirmation',advertiser_status:'unverified',email_verified_at:null});
  expect((await pool.query('SELECT state FROM commercial_outbox ORDER BY created_at DESC LIMIT 1')).rows[0].state).toBe('held');
 });
 it('rejects untrusted fields and denies admin access',async()=>{
  expect((await app.inject({method:'POST',url:'/api/public/commercial/inquiries',headers:{'idempotency-key':randomUUID()},payload:{...input,cpf:'12345678900'}})).statusCode).toBe(400);
  expect((await app.inject({method:'GET',url:'/api/admin/commercial/inquiries'})).statusCode).toBe(401);
 });
});
