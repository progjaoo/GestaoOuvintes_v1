import {describe,it,expect,vi,beforeEach} from 'vitest';
const fixture=vi.hoisted(()=>({body:'',writes:[] as string[]}));
vi.mock('../../src/config/env.js',()=>({env:{PROGRAMMING_PUBLIC_LOCAL_ENABLED:true,PROGRAMMING_PUBLIC_LOCAL_FILE:'/var/lib/radio88/local-snapshots/programming.json',PROGRAMMING_NAMESPACE:'development/radio-88'}}));
vi.mock('node:fs/promises',()=>({readFile:async()=>fixture.body,mkdir:async()=>{},writeFile:async(_:string,body:string)=>{fixture.writes.push(body)},rename:async()=>{}}));
const snapshot=()=>({schemaVersion:1,radioKey:'radio-88',namespace:'development/radio-88',revision:1,generatedAt:new Date().toISOString(),validUntil:new Date(Date.now()+3600000).toISOString(),timezone:'America/Sao_Paulo',programs:[],slots:[],exceptions:[]});
beforeEach(()=>{vi.resetModules();fixture.writes=[]});
describe('local programming snapshot',()=>{
 it('reads validated local data without R2',async()=>{fixture.body=JSON.stringify(snapshot());const m=await import('../../src/services/programming-public-snapshot.js');expect((await m.readProgrammingSnapshot()).revision).toBe(1)});
 it.each(['expired','namespace','malformed'])('rejects %s data',async(kind)=>{const s=snapshot();if(kind==='expired'){s.generatedAt='2020-01-01T00:00:00.000Z';s.validUntil='2020-01-02T00:00:00.000Z'}if(kind==='namespace')s.namespace='test/radio-88';fixture.body=kind==='malformed'?'{}':JSON.stringify(s);const m=await import('../../src/services/programming-public-snapshot.js');await expect(m.readProgrammingSnapshot()).rejects.toMatchObject({statusCode:503})});
 it('writes a validated snapshot locally',async()=>{const m=await import('../../src/services/programming-public-snapshot.js');await m.putProgrammingSnapshot(snapshot() as any);expect(fixture.writes).toHaveLength(1)});
});
