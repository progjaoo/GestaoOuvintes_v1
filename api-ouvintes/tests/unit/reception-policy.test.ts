import { describe, expect, it } from 'vitest';
import { canReadAwards } from '../../src/services/reception-policy.js';
import { createAuthorizationContext } from '../../src/services/authorization-service.js';

function ctx(keys: string[]) {
  return createAuthorizationContext(keys.map(permission_key => ({admin_user_id:'u',session_id:'s',authz_version:1,permission_key,scope_type:'global' as const,department_id:null,department_ids:[]})))!;
}
describe('reception prize read policy', () => {
  it('allows an explicit operational reader without legacy access', () => expect(canReadAwards(ctx(['promotion.operations.read']))).toBe(true));
  it('preserves the legacy permission combination', () => expect(canReadAwards(ctx(['campaign.read','listener.read','promotion.prize.read']))).toBe(true));
  it('denies incomplete or action-only grants', () => {
    expect(canReadAwards(ctx(['promotion.award.deliver']))).toBe(false);
    expect(canReadAwards(ctx(['campaign.read','listener.read']))).toBe(false);
  });
});
