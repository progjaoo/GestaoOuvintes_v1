import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/services/api";
import { Button } from "@/components/ui/Button";
import { PaginationControls } from "@/components/registrations/PaginationControls";
import { OperationTable } from "@/components/prizes/OperationTable";
import { canReadPrizes } from "@/components/prizes/prize-utils";
export function ListenerPromotionAwards({ listenerId, actorScope }: { listenerId: string; actorScope: string }) {
  return <ProfileAwards key={`${actorScope}:${listenerId}`} listenerId={listenerId} actorScope={actorScope} />;
}
function ProfileAwards({ listenerId, actorScope }: { listenerId: string; actorScope: string }) {
  const { user } = useAuth();
  const allowed = canReadPrizes(user);
  const [page, setPage] = useState(1);
  const filters = { page, pageSize: 20 };
  const query = useQuery({ queryKey: ["listener-promotion-awards", actorScope, listenerId, filters], queryFn: ({ signal }) => api.getListenerPromotionAwards(listenerId, filters, signal), enabled: allowed, gcTime: 0, retry: false });
  if (!allowed) return null;
  return <section aria-label="Histórico de prêmios do perfil" className="space-y-4 border-t border-genesis-border pt-5">
    <h3 className="font-display font-semibold">Prêmios e entregas deste perfil</h3><p className="text-sm text-genesis-muted">Somente alocações vinculadas ao ID deste perfil. Sem associação por CPF, telefone ou votos de enquetes.</p>
    {query.isPending ? <p role="status">Carregando histórico de prêmios...</p> : query.isError ? <div role="alert"><p>Não foi possível consultar os prêmios deste perfil. Confira suas permissões e tente novamente.</p><Button variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button></div> : query.data && <>
      {!query.data.enabled && <p className="text-sm text-genesis-muted">Consulta histórica. Operações desabilitadas no servidor.</p>}
      <p className="text-sm text-genesis-muted">{query.data.pagination.total} alocação(ões) vinculada(s) a este perfil.</p>
      {query.data.data.length ? <OperationTable rows={query.data.data} label="Prêmios do perfil" /> : <p className="text-sm text-genesis-muted">Nenhum prêmio alocado a este perfil.</p>}
      <PaginationControls pagination={query.data.pagination} onPageChange={setPage} />
    </>}
  </section>;
}
