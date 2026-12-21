import { beforeEach, describe, expect, it, vi } from 'vitest';
const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../src/database/client.js', () => ({ pool: { query } }));
import { listPromotionEntries, promotionEntriesQuerySchema } from '../../src/services/promotion-entry-query-service.js';

describe('B34 receipt query security contract', () => {
  beforeEach(() => query.mockReset());
  it('validates strict defaults and rejects unsupported filters', () => {
    expect(promotionEntriesQuerySchema.parse({})).toEqual({page:1,pageSize:20});
    for(const value of [{city:'X'},{page:0},{page:1000001},{pageSize:51},{status:'active'},{q:'x'.repeat(101)},{page:Number.MAX_SAFE_INTEGER}]) {
      expect(promotionEntriesQuerySchema.safeParse(value).success).toBe(false);
    }
  });
  it('checks existence before querying receipts', async () => {
    query.mockResolvedValueOnce({rowCount:0});
    await expect(listPromotionEntries('campaign',promotionEntriesQuerySchema.parse({}),false)).rejects.toMatchObject({statusCode:404});
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('parameterizes filters, omits deleted profiles and never selects CPF/contact without permission',async()=>{
    query.mockResolvedValueOnce({rowCount:1}).mockResolvedValueOnce({rows:[{count:'0'}]}).mockResolvedValueOnce({rows:[]});
    const result=await listPromotionEntries('campaign',promotionEntriesQuerySchema.parse({q:"%' OR 1=1 --",status:'entered',page:2,pageSize:3}),false);
    expect(result).toEqual({data:[],pagination:{page:2,pageSize:3,total:0,totalPages:0}});
    const [sql,params]=query.mock.calls[2]!;
    expect(sql).toContain('FROM promotion_entry e');expect(sql).toContain('JOIN listener_account');
    expect(sql).toContain('p.deleted_at IS NULL');expect(sql).toContain('e.accepted_at DESC,e.receipt DESC');
    expect(sql).not.toContain('cpf');expect(sql).not.toContain('a.email_normalized');expect(sql).not.toContain('p.phone');
    expect(sql).not.toContain('OR 1=1');expect(params).toEqual(['campaign',"%\\%' OR 1=1 --%",'entered',3,3]);
  });
  it('projects only the fixed DTO and contacts when authorized',async()=>{
    query.mockResolvedValueOnce({rowCount:1}).mockResolvedValueOnce({rows:[{count:'1'}]}).mockResolvedValueOnce({rows:[{
      receipt:'receipt',registrationNumber:'9007199254740993',acceptedAt:new Date('2026-11-23T00:00:00Z'),ruleVersion:2,status:'eligible',
      id:'profile',name:'Fixture',neighborhood:'Centro',city:'Test City',email:'fixture@example.test',phone:'00000000000',secret:'not returned',
    }]});
    const result=await listPromotionEntries('campaign',promotionEntriesQuerySchema.parse({}),true);
    expect(result.data[0]).toEqual({receipt:'receipt',registrationNumber:'9007199254740993',acceptedAt:'2026-11-23T00:00:00.000Z',ruleVersion:2,status:'eligible',listener:{id:'profile',name:'Fixture',neighborhood:'Centro',city:'Test City',email:'fixture@example.test',phone:'00000000000'}});
    expect(query.mock.calls[2]![0]).toContain('a.email_normalized AS email,p.phone');
  });
});
