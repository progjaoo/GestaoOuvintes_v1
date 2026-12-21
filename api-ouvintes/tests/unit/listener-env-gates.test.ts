import {beforeEach,afterEach,it,expect,vi} from 'vitest';
vi.mock('dotenv/config',()=>({}));
beforeEach(()=>{
 vi.resetModules();
 for(const key of Object.keys(process.env))if(/^(LISTENER_|RESEND_|ADMIN_APP_BASE_URL|VERCEL_ENV)$|^(LISTENER_|RESEND_)/.test(key))vi.stubEnv(key,undefined);
 const values={NODE_ENV:'test',DATABASE_URL:'postgresql://127.0.0.1:1/fixture_test',JWT_SECRET:'fixture-jwt-secret-longer-than-32-characters',IP_HASH_SECRET:'fixture-ip-secret',ADMIN_INITIAL_PASSWORD:'synthetic-admin-password',CAMPAIGN_STARTS_AT:'2026-01-01T00:00:00Z',LISTENER_ACCOUNTS_ENABLED:'false'};
 for(const [k,v]of Object.entries(values))vi.stubEnv(k,v);
});
afterEach(()=>vi.unstubAllEnvs());
async function configured(extra:Record<string,string>={}){
 const values={LISTENER_ACCOUNTS_ENABLED:'true',LISTENER_APP_BASE_URL:'https://www.radio88fm.com',LISTENER_CPF_ENCRYPTION_KEY:'1'.repeat(64),LISTENER_CPF_HMAC_KEY:'2'.repeat(64),LISTENER_WEB_PROXY_SECRET:'fixture-server-proxy-secret-32-characters',RESEND_API_KEY:'fixture-not-real',RESEND_FROM_EMAIL:'fixture@example.test',ADMIN_APP_BASE_URL:'https://admin.example.test',...extra};
 for(const[k,v]of Object.entries(values))vi.stubEnv(k,v);
 return (await import('../../src/config/env.js')).env;
}
it('leaves listener auth disabled by default while directory can be enabled',async()=>{
 vi.stubEnv('LISTENER_DIRECTORY_ENABLED','true');const {env}=await import('../../src/config/env.js');expect(env.LISTENER_ACCOUNTS_ENABLED).toBe(false);expect(env.LISTENER_DIRECTORY_ENABLED).toBe(true);
});
it('requires separate document keys and server facade authentication',async()=>{
 await expect(configured({LISTENER_CPF_HMAC_KEY:'1'.repeat(64)})).rejects.toThrow('two distinct');
 vi.resetModules();await expect(configured({LISTENER_WEB_PROXY_SECRET:''})).rejects.toThrow('two distinct');
});
it('fails closed when either personal-data key is absent',async()=>{
 await expect(configured({LISTENER_CPF_ENCRYPTION_KEY:''})).rejects.toThrow('two distinct');
 vi.resetModules();await expect(configured({LISTENER_CPF_HMAC_KEY:''})).rejects.toThrow('two distinct');
});
it('accepts an exact HTTPS origin with complete configuration',async()=>{expect((await configured()).LISTENER_ACCOUNTS_ENABLED).toBe(true);});
it('rejects unencrypted hosted auth, non-origin URLs and public HTTP hosts',async()=>{
 for(const url of ['http://example.test','https://example.test/path','https://user:password@example.test','https://example.test?token=secret']){vi.resetModules();await expect(configured({LISTENER_APP_BASE_URL:url})).rejects.toThrow('HTTPS origin');}
 vi.resetModules();await expect(configured({LISTENER_APP_BASE_URL:'http://127.0.0.1:8086',VERCEL_ENV:'production'})).rejects.toThrow('HTTPS origin');
});
