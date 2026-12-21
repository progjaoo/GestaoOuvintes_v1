import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { pool } from '../../src/database/client.js';
import { buildApp } from '../../src/app.js';
import { setPromotionRules } from '../../src/services/promotion-service.js';

const suite = process.env.RUN_PLAN016_B34_TESTS === 'true' ? describe : describe.skip;
suite('Plano016 B3/B4 - disposable PostgreSQL', () => {
  let app: FastifyInstance;
  let campaign: string, other: string, legacy: string, empty: string, admin: string;
  let reader: Record<string,string>, contacts: Record<string,string>;
  const profiles: string[] = [], receipts: string[] = [];
  const prefix = 'B34-' + randomUUID();
  const noNetwork = vi.fn(() => { throw new Error('Network forbidden in disposable fixture'); });

  async function operator(grants: Record<string, string>) {
    const user = randomUUID();
    await pool.query("INSERT INTO admin_user(id,name,username,password_hash,role) VALUES($1,'Fixture',$2,'fixture','viewer')", [user,user]);
    const role = (await pool.query("INSERT INTO role(key,name) VALUES($1,'Fixture B34') RETURNING id", [user])).rows[0].id;
    await pool.query('INSERT INTO admin_user_role(admin_user_id,role_id) VALUES($1,$2)',[user,role]);
    for (const [permission,scope] of Object.entries(grants)) {
      await pool.query('INSERT INTO role_permission(role_id,permission_id) SELECT $1,id FROM permission WHERE key=$2',[role,permission]);
      await pool.query('INSERT INTO role_permission_scope(role_id,permission_id,scope_type) SELECT $1,id,$3 FROM permission WHERE key=$2',[role,permission,scope]);
    }
    const session = (await pool.query("INSERT INTO admin_session(admin_user_id,authz_version,expires_at) VALUES($1,1,now()+interval '1 hour') RETURNING id",[user])).rows[0].id;
    return { authorization:'Bearer '+app.jwt.sign({sub:user,role:'viewer',name:'Fixture',username:user,sid:session,authzVersion:1}) };
  }
  async function newCampaign() {
    return (await pool.query("INSERT INTO campaign(slug,name,title,description,status,starts_at,privacy_notice_version,privacy_notice_url) VALUES($1,'Fixture','Fixture','Fixture','draft',now(),'fixture','/privacy') RETURNING id",[randomUUID()])).rows[0].id as string;
  }
  async function entry(campaignId: string, profile: string, number: number, status: string, receipt: string) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const cp = (await c.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id,status) VALUES($1,$2,$3) RETURNING id',[campaignId,profile,status])).rows[0].id;
      await c.query("INSERT INTO promotion_entry(receipt,campaign_id,listener_profile_id,participation_id,rule_version,registration_number,accepted_at) VALUES($1,$2,$3,$4,1,$5,'2026-11-23T10:00:00Z')",[receipt,campaignId,profile,cp,number]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  const url = (id = campaign, query = '') => '/api/admin/campaigns/'+id+'/promotion-entries'+query;
  beforeAll(async () => {
    const db = new URL(process.env.DATABASE_URL!);
    if (db.hostname !== '127.0.0.1' || db.port !== '55479' || db.pathname !== '/plan016_b34_test' || db.username !== 'plan016') throw Error('Dedicated B34 disposable database required');
    vi.stubGlobal('fetch', noNetwork);
    app = await buildApp(); await app.ready();
    admin = (await pool.query("INSERT INTO admin_user(name,username,password_hash) VALUES('Fixture',$1,'fixture') RETURNING id",[randomUUID()])).rows[0].id;
    campaign = await newCampaign(); other = await newCampaign(); legacy = await newCampaign(); empty = await newCampaign();
    for (const id of [campaign,other]) await setPromotionRules(id,{expectedVersion:0,regulation:'Synthetic promotion regulation for disposable tests.',externalRequirements:'Manual verification only',enrollmentEnabled:true},admin);
    for (let i=0;i<6;i++) {
      const p = (await pool.query('INSERT INTO listener_profile(name,neighborhood,city,phone) VALUES($1,$2,$3,$4) RETURNING id',[prefix+' Name '+i,i===1?'Target Neighborhood':'Centro',i===2?'Target City':'Fixture City','00000000000'])).rows[0].id;
      profiles.push(p);
      await pool.query("INSERT INTO listener_account(listener_profile_id,email_normalized,password_hash,email_verified_at,cpf_lookup,cpf_ciphertext,cpf_last_two,origin,status) VALUES($1,$2,'DO_NOT_EXPOSE_PASSWORD',now(),$3,'DO_NOT_EXPOSE_CIPHER','99','web',$4)",[p,randomUUID()+'@example.test',randomUUID(),i===5?'pending':'active']);
      const receipt = randomUUID(); receipts.push(receipt);
      await entry(campaign,p,i+1,['eligible','entered','withdrawn','disqualified'][i%4]!,receipt);
    }
    await pool.query("UPDATE listener_profile SET deleted_at=now(),status='deleted' WHERE id=$1",[profiles[4]]);
    await entry(other,profiles[0]!,1,'eligible',randomUUID());
    await pool.query('INSERT INTO campaign_participation(campaign_id,listener_profile_id) VALUES($1,$2)',[legacy,profiles[0]]);
    await pool.query("INSERT INTO listener_registration(campaign_id,name,neighborhood,city,submission_token,privacy_notice_version,privacy_acknowledged_at) VALUES($1,'Legacy fixture','Centro','Fixture City',$2,'fixture',now())",[legacy,randomUUID()]);
    await pool.query('INSERT INTO listener_profile(name,neighborhood,city) VALUES($1,\'Centro\',\'Fixture City\')',[prefix+' Legacy']);
    reader = await operator({'campaign.read':'global','listener.read':'global'});
    contacts = await operator({'campaign.read':'global','listener.read':'global','listener.phone.read':'global'});
  });
  afterAll(async () => { vi.unstubAllGlobals(); await app?.close(); await pool.end(); });

  it('requires authentication and BOTH global permissions, regardless of locutor scopes',async()=>{
    expect((await app.inject({url:url()})).statusCode).toBe(401);
    const cases: Record<string,string>[] = [ {}, {'campaign.read':'global'}, {'listener.read':'global'},
      ...['own','participation','department'].flatMap(scope=>[
        {'campaign.read':'global','listener.read':scope}, {'campaign.read':scope,'listener.read':'global'},
      ])];
    for (const grants of cases) {
      const headers=await operator(grants);
      const result=await app.inject({url:url(),headers}); expect(result.statusCode,result.body).toBe(403);
      expect(result.headers['cache-control']).toContain('no-store');
      expect((await app.inject({url:url(randomUUID()),headers})).statusCode).toBe(403);
    }
  });
  it('returns exact DTO, string number, ISO date, no extra PII; omits deleted profiles',async()=>{
    const r=await app.inject({url:url(),headers:reader}); expect(r.statusCode,r.body).toBe(200);
    expect(r.headers['cache-control']).toContain('no-store');
    expect(r.json().pagination).toEqual({page:1,pageSize:20,total:5,totalPages:1});
    for(const row of r.json().data) {
      expect(Object.keys(row).sort()).toEqual(['acceptedAt','listener','receipt','registrationNumber','ruleVersion','status']);
      expect(Object.keys(row.listener).sort()).toEqual(['city','email','id','name','neighborhood','phone']);
      expect(typeof row.registrationNumber).toBe('string'); expect(row.ruleVersion).toBe(1);
      expect(row.acceptedAt).toBe('2026-11-23T10:00:00.000Z');
      expect(row.listener.email).toBeNull(); expect(row.listener.phone).toBeNull();
      expect(row.listener.id).not.toBe(profiles[4]);
    }
    for(const secret of ['DO_NOT_EXPOSE','cpf','password','device','ipHash','submissionToken']) expect(r.body).not.toContain(secret);
  });
  it('exposes contacts only with global phone read, never scoped phone read',async()=>{
    for(const scope of ['own','participation','department']) {
      const headers=await operator({'campaign.read':'global','listener.read':'global','listener.phone.read':scope});
      const r=await app.inject({url:url(),headers}); expect(r.statusCode).toBe(200);
      for(const row of r.json().data){expect(row.listener.email).toBeNull();expect(row.listener.phone).toBeNull();}
    }
    const r=await app.inject({url:url(),headers:contacts});
    for(const row of r.json().data){expect(row.listener.email).toMatch(/@example\.test$/);expect(row.listener.phone).toBe('00000000000');}
  });
  it('paginates in stable descending receipt order on equal timestamps',async()=>{
    const seen:string[]=[];
    for(let page=1;page<=3;page++) {
      const r=await app.inject({url:url(campaign,`?page=${page}&pageSize=2`),headers:reader});
      expect(r.json().pagination).toEqual({page,pageSize:2,total:5,totalPages:3});
      seen.push(...r.json().data.map((row:{receipt:string})=>row.receipt));
    }
    expect(seen).toEqual(receipts.filter((_,i)=>i!==4).sort().reverse());
    expect((await app.inject({url:url(campaign,'?page=99'),headers:reader})).json().data).toEqual([]);
  });
  it('filters by name/neighborhood/city/status and escapes SQL LIKE metacharacters',async()=>{
    for(const q of [prefix+' Name 0','Target Neighborhood','Target City']) {
      const r=await app.inject({url:url(campaign,'?q='+encodeURIComponent(q)),headers:reader});expect(r.json().pagination.total).toBe(1);
    }
    for(const status of ['eligible','entered','withdrawn','disqualified']) {
      const r=await app.inject({url:url(campaign,'?status='+status),headers:reader});
      expect(r.json().data.length).toBeGreaterThan(0);for(const row of r.json().data)expect(row.status).toBe(status);
    }
    for(const q of ['%', '_', '\\', "' OR 1=1 --"])expect((await app.inject({url:url(campaign,'?q='+encodeURIComponent(q)),headers:reader})).json().data).toEqual([]);
    expect((await app.inject({url:url(campaign,'?q=Target%20City&status=entered'),headers:reader})).json().data).toEqual([]);
  });
  it('isolates campaigns/legacy and distinguishes empty 200 from missing 404',async()=>{
    expect((await app.inject({url:url(other),headers:reader})).json().pagination.total).toBe(1);
    for(const id of [legacy,empty]) {
      const r=await app.inject({url:url(id),headers:reader});expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({data:[],pagination:{page:1,pageSize:20,total:0,totalPages:0}});
    }
    expect((await app.inject({url:url(randomUUID()),headers:reader})).statusCode).toBe(404);
  });
  it('rejects invalid params, strict/oversized/duplicate queries',async()=>{
    for(const query of ['page=0','page=-1','page=1.5','page=NaN','page=1000001','page=9007199254740992','pageSize=0','pageSize=51','status=active','q='+('a'.repeat(101)),'city=Centro','phone=000','page=1&page=2','q=a&q=b']) {
      const r=await app.inject({url:url(campaign,'?'+query),headers:reader});expect(r.statusCode,query+' '+r.body).toBe(400);
      expect(r.headers['cache-control']).toContain('no-store');
    }
    expect((await app.inject({url:url('invalid'),headers:reader})).statusCode).toBe(400);
  });
  it('B4 directory/detail reject all non-global readers and preserve accountStatus filters',async()=>{
    for(const scope of ['own','participation','department']) {
      const headers=await operator({'listener.read':scope});
      for(const path of ['/api/admin/listeners','/api/admin/listeners/'+profiles[0]])expect((await app.inject({url:path,headers})).statusCode).toBe(403);
    }
    for(const [status,total] of [['verified',4],['pending',1],['legacy',1]] as const) {
      const r=await app.inject({url:'/api/admin/listeners?q='+prefix+'&accountStatus='+status,headers:reader});
      expect(r.statusCode,r.body).toBe(200);expect(r.json().pagination.total).toBe(total);
      for(const row of r.json().data){expect(row.accountStatus).toBe(status);expect(row.phone).toBeNull();expect(row.email).toBeNull();expect(row.cpfMasked).toBeNull();}
    }
    const detail=await app.inject({url:'/api/admin/listeners/'+profiles[0],headers:reader});
    expect(detail.statusCode).toBe(200);expect(detail.json().profile.email).toBeNull();expect(detail.json().profile.phone).toBeNull();
    const contactDetail=await app.inject({url:'/api/admin/listeners/'+profiles[0],headers:contacts});
    expect(contactDetail.statusCode).toBe(200);expect(contactDetail.json().profile.email).toMatch(/@example\.test$/);
    expect(contactDetail.json().profile.phone).toBe('00000000000');
    const scopedContacts=await operator({'listener.read':'global','listener.phone.read':'own'});
    const maskedDetail=await app.inject({url:'/api/admin/listeners/'+profiles[0],headers:scopedContacts});
    expect(maskedDetail.statusCode).toBe(200);expect(maskedDetail.json().profile.email).toBeNull();expect(maskedDetail.json().profile.phone).toBeNull();
    expect((await app.inject({url:'/api/admin/listeners/'+profiles[4],headers:contacts})).statusCode).toBe(404);
    expect(noNetwork).not.toHaveBeenCalled();
  });
});
