import { ListenerPromotionAwards } from "./ListenerPromotionAwards";
import { useState } from "react";
import { PaginationControls } from "@/components/registrations/PaginationControls";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/shadcn/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/shadcn/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";
import { formatDateTime, formatPhone, sourceLabel } from "@/lib/formatters";
import { api } from "@/services/api";
import { listenerAccountLabels, listenerOriginLabels, listenerStatusLabel, maskedCpfLabel } from "./listener-utils";

export function ListenerDetailDialog({ listenerId, actorScope, canReadPhone, onClose }: {
  listenerId: string;
  actorScope: string;
  canReadPhone: boolean;
  onClose: () => void;
}) {
  const [historyPage, setHistoryPage] = useState(1);
  const query = useQuery({
    queryKey: ["listener-detail", actorScope, listenerId, historyPage],
    queryFn: ({ signal }) => historyPage === 1 ? api.getListener(listenerId, signal) : api.getListener(listenerId, signal, { page: historyPage, pageSize: 20 }),
    gcTime: 0,
    retry: false,
  });
  const profile = query.data?.profile;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Perfil do ouvinte</SheetTitle>
          <SheetDescription>Consulta dos dados de conta e dos vínculos já registrados. Somente leitura.</SheetDescription>
        </SheetHeader>
      {query.isPending ? <p role="status" className="py-10 text-center text-sm text-genesis-muted">Carregando perfil do ouvinte...</p> : query.isError ? (
        <div role="alert" className="space-y-3 text-sm text-genesis-error">
          <p>Não foi possível carregar o perfil. Confira sua permissão e tente novamente.</p>
          <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>Tentar novamente</Button>
        </div>
      ) : profile && query.data ? (
        <div className="mt-6 flex flex-col gap-6">
          <section aria-label="Dados do perfil" className="flex flex-col gap-3">
            <h3 className="break-words text-xl font-semibold text-foreground">{profile.name}</h3>
            <dl className="grid gap-x-6 gap-y-4 border-y border-border py-4 text-sm sm:grid-cols-2">
              <div><dt className="text-muted-foreground">E-mail</dt><dd className="break-words font-medium">{!canReadPhone ? "Contato restrito" : profile.email || "Não informado ou acesso restrito"}</dd></div>
              <div><dt className="text-muted-foreground">Telefone</dt><dd className="break-words font-medium">{!canReadPhone ? "Acesso restrito" : profile.phone ? formatPhone(profile.phone) : "Não informado ou acesso restrito"}</dd></div>
              <div><dt className="text-muted-foreground">CPF mascarado</dt><dd className="font-medium">{maskedCpfLabel(canReadPhone ? profile.cpfMasked : null)}</dd></div>
              <div><dt className="text-muted-foreground">Cidade</dt><dd className="break-words font-medium">{profile.city || "Não informada"}</dd></div>
              <div><dt className="text-muted-foreground">Bairro</dt><dd className="break-words font-medium">{profile.neighborhood || "Não informado"}</dd></div>
              <div><dt className="text-muted-foreground">Origem</dt><dd className="font-medium">{listenerOriginLabels[profile.origin] ?? profile.origin}</dd></div>
              <div><dt className="text-muted-foreground">Status da conta</dt><dd className="font-medium">{listenerAccountLabels[profile.accountStatus] ?? profile.accountStatus}</dd></div>
              <div><dt className="text-muted-foreground">Situação do perfil</dt><dd className="font-medium">{listenerStatusLabel(profile.status)}</dd></div>
              <div><dt className="text-muted-foreground">Cadastrado em</dt><dd className="font-medium">{formatDateTime(profile.createdAt)}</dd></div>
            </dl>
          </section>
          <ListenerPromotionAwards listenerId={listenerId} actorScope={actorScope} />
          <section className="flex flex-col gap-3 border-t border-border pt-5" aria-labelledby="listener-participations-title">
            <h3 id="listener-participations-title" className="font-display font-semibold">Participações vinculadas</h3>
            <dl className="text-sm"><dt className="text-muted-foreground">Mensagens identificadas em enquetes</dt><dd className="font-medium">{query.data.pollParticipationsCount}</dd></dl>
            <p className="text-sm text-muted-foreground">Participações vinculadas ({profile.participationsCount}). Vínculos existentes, sem associação por nome ou contato.</p>
            {query.data.participations.length ? (
              <Table aria-label="Participações em campanhas" className="min-w-[560px]">
                <TableHeader><TableRow><TableHead scope="col">Campanha</TableHead><TableHead scope="col">Situação</TableHead><TableHead scope="col">Origem</TableHead><TableHead scope="col">Data</TableHead></TableRow></TableHeader>
                <TableBody>{query.data.participations.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="max-w-xs break-words font-medium">{item.campaignName}</TableCell>
                    <TableCell>{listenerStatusLabel(item.status)}</TableCell>
                    <TableCell>{listenerOriginLabels[item.source as keyof typeof listenerOriginLabels] ?? sourceLabel(item.source)}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDateTime(item.createdAt)}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            ) : <p className="text-sm text-muted-foreground">Nenhuma participação em campanhas registrada.</p>}
            {query.data.participationsPagination && <PaginationControls pagination={query.data.participationsPagination} onPageChange={setHistoryPage} />}
          </section>

          <section aria-label="Privacidade do perfil" className="flex flex-col gap-2 border-t border-border pt-5"><h3 className="font-display font-semibold">Privacidade e vínculos</h3><p className="text-sm text-muted-foreground">Somente vínculos registrados para este perfil. Conta verificada não comprova inscrição. Mensagens identificadas não incluem votos anônimos; nenhum voto é reidentificado. Contatos dependem de permissão e não são combinados por CPF ou telefone.</p></section>
        </div>
      ) : null}
      </SheetContent>
    </Sheet>
  );
}
