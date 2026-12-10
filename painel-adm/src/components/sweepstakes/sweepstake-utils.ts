import { ApiError } from "@/services/api";
import type { SweepstakeDraft } from "@/types/sweepstakes";
export const pageStates = { draft: 'Rascunho', published: 'Publicada', unpublished: 'Fora do ar', archived: 'Arquivada' };
export const entryStates = { draft: 'Não abertas', upcoming: 'Agendadas', open: 'Abertas', paused: 'Pausadas', closed: 'Encerradas' };
export const emptyDraft: SweepstakeDraft = { internalName: '', slug: '', title: '', summary: '', description: '', prizeDescription: '', programId: null, startsAt: null, endsAt: null, privacyNoticeVersion: '1', privacyNoticeUrl: '/privacidade', termsUrl: null, regulation: '', externalRequirements: '', winnerCount: 1, alternateCount: 0, cover: null, gallery: [] };
export function editorError(error: unknown) {
  if (error instanceof ApiError) {
    const known: Record<string,string> = {
      MATERIAL_EDIT_REQUIRES_PAUSE: "Pause as inscrições com um operador autorizado antes de alterar condições materiais. Depois salve, publique e reabra explicitamente.",
      SWEEPSTAKES_DISABLED: "Módulo de sorteios desabilitado no servidor. Nenhuma alteração foi aplicada.",
      SWEEPSTAKE_INCOMPLETE: "Para publicar, complete capa e texto alternativo, período, descrição, apresentação do prêmio e regulamento (mínimo de 20 caracteres).",
      SWEEPSTAKE_MATERIAL_FROZEN: "Há inscrições: os campos materiais estão congelados. Recarregue e altere somente capa, galeria, texto alternativo ou ponto focal.",
      SLUG_CONFLICT: "Este endereço já pertence a outro sorteio. Edite o slug antes de publicar novamente.",
      ADOPTION_INVENTORY_CHANGED: "O inventário mudou. Feche a confirmação e simule novamente antes de adotar.",
      SWEEPSTAKE_ARCHIVED: "Sorteio arquivado. O histórico permanece disponível, sem novas alterações.",
      PROMOTION_ENROLLMENT_DISABLED: "Novas inscrições estão desabilitadas no servidor. A publicação da página não habilita esse recurso.",
      SWEEPSTAKE_NOT_OPENABLE: "Não foi possível abrir inscrições. Confira a revisão publicada, o período e se o sorteio já foi encerrado operacionalmente.",
      REGULATION_REQUIRED: "Salve um regulamento completo antes de publicar.",
      PROGRAM_NOT_FOUND: "O programa vinculado não está disponível. Confira a seleção antes de salvar.",
    };
    if (known[error.code]) return known[error.code];
    if ([401,403,404].includes(error.status)) return 'Acesso indisponível. Confira a sessão e suas permissões.';
    if (error.status === 409) return 'Conflito de versão ou de estado. Recarregue os dados antes de tentar novamente; suas alterações não foram aplicadas.';
    if (error.status === 503) return 'Serviço de mídia indisponível. Tente novamente mais tarde.';
  }
  return 'Não foi possível concluir. Confira os campos, o regulamento e a disponibilidade no servidor.';
}
export function isAccessError(error: unknown) { return error instanceof ApiError && [401,403,404].includes(error.status); }
export function brasiliaInput(iso: string | null) {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  return parts.replace(' ', 'T');
}
export function brasiliaIso(value: string) { return value ? new Date(`${value}:00-03:00`).toISOString() : null; }
