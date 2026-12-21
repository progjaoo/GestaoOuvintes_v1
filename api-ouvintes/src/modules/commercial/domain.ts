export type CommercialContactEligibility = {
 advertiserStatus: 'unverified' | 'active' | 'inactive';
 emailVerified: boolean;
 subscriptionState: 'pending_confirmation' | 'confirmed' | 'unsubscribed' | 'suppressed';
 hasCurrentConsent: boolean;
 suppressed: boolean;
};
export function updateExclusionReason(value: CommercialContactEligibility): string | null {
 if (value.suppressed || value.subscriptionState === 'suppressed') return 'suppressed';
 if (value.subscriptionState === 'unsubscribed') return 'unsubscribed';
 if (!value.emailVerified) return 'email_unverified';
 if (value.advertiserStatus !== 'active') return 'advertiser_inactive';
 if (value.subscriptionState !== 'confirmed' || !value.hasCurrentConsent) return 'consent_missing';
 return null;
}
export const inquiryStates = ['received','assigned','in_progress','proposal_sent','won','lost','archived'] as const;
export type InquiryState = typeof inquiryStates[number];
const transitions: Record<InquiryState, readonly InquiryState[]> = {
 received:['assigned','in_progress','archived'], assigned:['in_progress','archived'],
 in_progress:['proposal_sent','lost','archived'], proposal_sent:['in_progress','won','lost','archived'],
 won:['archived'],lost:['in_progress','archived'],archived:[],
};
export function canTransitionInquiry(from: InquiryState, to: InquiryState) { return transitions[from].includes(to); }
