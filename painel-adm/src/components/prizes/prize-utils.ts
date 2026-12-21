import type { AdminUser } from "@/types/api";
import { hasPermission } from "@/services/permissions";
import { ApiError } from "@/services/api";
export const verificationLabels = { pending: "Pendente", approved: "Aprovada", impeded: "Impedida" };
export const awardLabels = { pending_verification: "Conferência pendente", impeded: "Impedido", ready_for_pickup: "Pronto para retirada", delivered: "Entregue", expired: "Prazo expirado", replaced: "Substituído por suplente" };
export function canReadPrizes(user: AdminUser | null) { return hasPermission(user, "promotion.operations.read") || ["campaign.read", "listener.read", "promotion.prize.read"].every((key) => hasPermission(user, key)); }
export function isDenied(error: unknown) { return error instanceof ApiError && [401, 403].includes(error.status); }
export function isConflict(error: unknown) { return error instanceof ApiError && error.status === 409; }
export function operationError(error: unknown) { return isConflict(error) ? "Dados alterados ou operação bloqueada. Recarregue os dados e confira a versão, a disponibilidade e o prazo antes de tentar novamente." : "Não foi possível concluir a operação. Confira suas permissões e tente novamente. Nenhuma confirmação local substitui a validação do servidor."; }
