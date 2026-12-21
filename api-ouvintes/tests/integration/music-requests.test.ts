import {randomUUID} from 'node:crypto';
import {describe,it,expect,afterAll,vi} from 'vitest';
vi.mock('../../src/modules/account88/clerk-adapter.js',()=>({revalidateClerkIdentity:async(identity:unknown)=>identity}));
import {pool} from '../../src/database/client.js';
import {assertDisposableDatabase} from '../../src/lib/disposable-database.js';
import {completeAccount88Profile} from '../../src/modules/account88/profile-service.js';
import {createMusicRequest,listOwnMusicRequests} from '../../src/modules/music-requests/service.js';
import type {ListenerAuthProof} from '../../src/modules/account88/types.js';
assertDisposableDatabase(process.env.DATABASE_URL!);
async function proofs(){
 const identity={issuer:process.env.ACCOUNT88_CLERK_ISSUER!,subject:'user_'+randomUUID(),sessionId:'sess_'+randomUUID(),verifiedEmail:randomUUID()+'@example.test'};
 const state=await completeAccount88Profile(identity,{name:'Synthetic concurrency',neighborhood:'Centro',city:'Test City',phone:'24999999999',cpf:'52998224725',privacyAccepted:true});
 const row=(await pool.query('SELECT id,public_account_id FROM listener_account WHERE listener_profile_id=$1',[state.id])).rows[0];
 const principal={listenerAccountId:row.id,profileId:state.id,publicAccountId:row.public_account_id,source:'clerk' as const};
 return [1,2].map(()=>({principal:{...principal},revalidate:async()=>({...principal})} satisfies ListenerAuthProof));
}
afterAll(()=>pool.end());
describe('music requests concurrent sessions PostgreSQL',()=>{
 it('serializes two device requests, replays retries and isolates history',async()=>{
  const [a,b]=await proofs();const input={songTitle:'Homologacao local nao veicular',artist:'Synthetic'};const key=randomUUID();
  const pair=await Promise.allSettled([createMusicRequest(a!,input,key),createMusicRequest(b!,input,randomUUID())]);
  expect(pair.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(pair.filter(r=>r.status==='rejected')).toHaveLength(1);
  const rejected=pair.find(r=>r.status==='rejected') as PromiseRejectedResult;expect(rejected.reason.code).toBe('MUSIC_REQUEST_QUOTA_REACHED');expect(rejected.reason.details.nextAllowedAt).toBeTruthy();
  const winner=pair.find(r=>r.status==='fulfilled') as PromiseFulfilledResult<any>;
  const stored=(await pool.query('SELECT idempotency_key FROM music_request WHERE id=$1',[winner.value.id])).rows[0];
  const replay=await Promise.all([createMusicRequest(a!,input,stored.idempotency_key),createMusicRequest(b!,input,stored.idempotency_key)]);
  expect(replay.every(r=>r.id===winner.value.id&&r.replayed)).toBe(true);
  expect(Number((await pool.query('SELECT count(*) FROM music_request')).rows[0].count)).toBe(1);
  await expect(createMusicRequest(a!,{...input,artist:'Changed'},stored.idempotency_key)).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'});
  const history=await listOwnMusicRequests(a!,{page:1,pageSize:10});expect(JSON.stringify(history)).toContain(winner.value.receipt);
 });
});
