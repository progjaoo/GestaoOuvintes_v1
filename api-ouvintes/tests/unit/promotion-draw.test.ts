import { describe,it,expect } from 'vitest';
import { selectPromotionCandidates,promotionCandidateHash } from '../../src/services/promotion-draw-service.js';
import { promotionApprovalInput,promotionDrawInput,promotionRedrawInput } from '../../src/schemas/promotion-draw.js';
import { promotionRuleInput } from '../../src/services/promotion-service.js';

describe('promotion audited selection',()=>{
  it('partial Fisher-Yates is without replacement and does not mutate snapshot',()=>{
    const input=[1,2,3,4,5];const bounds:number[]=[];
    expect(selectPromotionCandidates(input,3,max=>{bounds.push(max);return max-1;})).toEqual([5,1,2]);
    expect(bounds).toEqual([5,4,3]);expect(input).toEqual([1,2,3,4,5]);
  });
  it('selects full candidate count with unique results using crypto',()=>{
    const result=selectPromotionCandidates(Array.from({length:200},(_,i)=>i),200);
    expect(result).toHaveLength(200);expect(new Set(result).size).toBe(200);
  });
  it('fails closed for insufficient/invalid candidate counts',()=>{
    for(const n of [0,-1,1.5,3])expect(()=>selectPromotionCandidates([1,2],n)).toThrow();
  });
  it('hash commits the exact canonical snapshot and membership metadata',()=>{
    const snapshot=[{receipt:'a',registrationNumber:'1',participationId:'p',profileId:'l',ruleVersion:1}];
    expect(promotionCandidateHash(snapshot)).toMatch(/^[a-f0-9]{64}$/);
    expect(promotionCandidateHash(snapshot)).toBe(promotionCandidateHash([...snapshot]));
    expect(promotionCandidateHash(snapshot)).toBe(promotionCandidateHash([{ruleVersion:1,profileId:'l',participationId:'p',registrationNumber:'1',receipt:'a'}]));
    expect(promotionCandidateHash(snapshot)).not.toBe(promotionCandidateHash([{...snapshot[0]!,ruleVersion:2}]));
  });
  it('strict draw and independent approval bodies reject injected configuration/actor',()=>{
    expect(promotionDrawInput.safeParse({ruleVersion:1,winnerCount:10}).success).toBe(false);
    expect(promotionApprovalInput.safeParse({approvedBy:'self'}).success).toBe(false);
    expect(promotionRedrawInput.safeParse({previousDrawId:'invalid',reason:'no'}).success).toBe(false);
  });
  it('versioned rule counts default compatibly and enforce operational limits',()=>{
    const base={expectedVersion:0,regulation:'A sufficiently long synthetic regulation.',externalRequirements:'',enrollmentEnabled:false};
    expect(promotionRuleInput.parse(base)).toMatchObject({winnerCount:1,alternateCount:0});
    expect(promotionRuleInput.parse({...base,winnerCount:100,alternateCount:100})).toMatchObject({winnerCount:100,alternateCount:100});
    for(const fields of [{winnerCount:0},{winnerCount:101},{alternateCount:-1},{alternateCount:101},{winnerCount:1.5}])expect(promotionRuleInput.safeParse({...base,...fields}).success).toBe(false);
  });
});
