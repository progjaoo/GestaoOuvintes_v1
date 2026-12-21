import type { PoolClient } from 'pg';

export interface VerifiedClerkIdentity {
  issuer: string;
  subject: string;
  sessionId: string;
  verifiedEmail: string;
}

export interface ListenerPrincipal {
  listenerAccountId: string;
  profileId: string;
  publicAccountId: string | null;
  source: 'legacy' | 'clerk';
}

export interface ListenerAuthProof {
  principal: ListenerPrincipal;
  revalidate(client?: PoolClient): Promise<ListenerPrincipal>;
}

export interface ProfileDto {
  id: string;
  name: string;
  neighborhood: string;
  city: string;
  phone: string;
  email: string;
  cpfMasked: string;
  origin: string;
}

export interface Account88State {
  state: 'onboarding' | 'active' | 'blocked';
  publicAccountId: string | null;
  profile: ProfileDto | null;
}

export interface CompleteProfileInput {
  name: string;
  neighborhood: string;
  city: string;
  phone: string;
  cpf: string;
  privacyAccepted: true;
}
