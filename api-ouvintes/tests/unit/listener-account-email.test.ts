import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/config/env.js',()=>({env:{RESEND_API_KEY:'synthetic-key',RESEND_FROM_EMAIL:'Radio <test@example.test>',LISTENER_APP_BASE_URL:'http://127.0.0.1:8086'}}));
import { sendListenerEmail } from '../../src/services/listener-account-email.js';
afterEach(()=>vi.unstubAllGlobals());
const input={email:'recipient@example.test',token:'synthetic-token',kind:'verify' as const,id:'job-1'};
describe('listener transactional email',()=>{
 it('uses stable idempotency, a private fragment and a provider acceptance id',async()=>{
  const f=vi.fn().mockResolvedValue(Response.json({id:'provider-id'}));vi.stubGlobal('fetch',f);
  expect(await sendListenerEmail(input)).toBe('sent');
  const [url,opts]=f.mock.calls[0]!;expect(url).toBe('https://api.resend.com/emails');expect(opts.headers['Idempotency-Key']).toBe('listener-account/job-1');
  const body=JSON.parse(opts.body);expect(body.to).toEqual([input.email]);expect(body.text).toContain('/minha-conta#action=verify&token=synthetic-token');expect(body.text).not.toContain('?token=');
 });
 it('changes the recovery action without mixing token purposes',async()=>{
  const f=vi.fn().mockResolvedValue(Response.json({id:'provider-id'}));vi.stubGlobal('fetch',f);await sendListenerEmail({...input,kind:'reset'});expect(JSON.parse(f.mock.calls[0]![1].body).text).toContain('#action=reset&token=');
 });
 it('does not claim delivery when the provider refuses or times out',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}',{status:429})));expect(await sendListenerEmail(input)).toBe('failed');
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('timeout')));expect(await sendListenerEmail(input)).toBe('uncertain');
 });
 it('does not accept empty or malformed provider acknowledgements',async()=>{
  for(const body of ['{}','not json']){vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(body,{status:200})));expect(await sendListenerEmail(input)).toBe('uncertain');}
 });
});
