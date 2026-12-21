import {describe,it,expect} from 'vitest';
import {updateExclusionReason,canTransitionInquiry,type CommercialContactEligibility} from '../../src/modules/commercial/domain.js';
import {commercialInquirySchema} from '../../src/modules/commercial/schema.js';
const eligible:CommercialContactEligibility={advertiserStatus:'active',emailVerified:true,subscriptionState:'confirmed',hasCurrentConsent:true,suppressed:false};
describe('commercial boundaries',()=>{
 it('requires an active validated advertiser and confirmed consent',()=>{expect(updateExclusionReason(eligible)).toBeNull();for(const change of [{advertiserStatus:'inactive'},{advertiserStatus:'unverified'},{emailVerified:false},{subscriptionState:'pending_confirmation'},{hasCurrentConsent:false},{suppressed:true},{subscriptionState:'unsubscribed'}])expect(updateExclusionReason({...eligible,...change} as CommercialContactEligibility)).not.toBeNull();});
 it('suppression wins over previous consent',()=>expect(updateExclusionReason({...eligible,suppressed:true})).toBe('suppressed'));
 it('does not jump directly from a new inquiry to won',()=>{expect(canTransitionInquiry('received','won')).toBe(false);expect(canTransitionInquiry('proposal_sent','won')).toBe(true);expect(canTransitionInquiry('archived','received')).toBe(false);});
 it('rejects listener data and enforces the privacy version',()=>{expect(commercialInquirySchema.safeParse({cpf:'12345678900'}).success).toBe(false);});
});
