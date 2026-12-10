import { hasGlobalPermission, type AuthorizationContext } from './authorization-service.js';

export function canReadAwards(ctx: AuthorizationContext | null | undefined) {
  return hasGlobalPermission(ctx, 'promotion.operations.read') ||
    hasLegacyAwardRead(ctx);
}

export function hasLegacyAwardRead(ctx: AuthorizationContext | null | undefined) {
  return ['campaign.read', 'listener.read', 'promotion.prize.read'].every(key => hasGlobalPermission(ctx, key));
}
