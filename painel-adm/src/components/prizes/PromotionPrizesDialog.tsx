import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { api } from "@/services/api";
import { PromotionSurface } from "../campaigns/PromotionSurface";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/shadcn/button";
import { Badge } from "@/components/ui/shadcn/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";
import { PaginationControls } from "@/components/registrations/PaginationControls";
import { formatDateTime } from "@/lib/formatters";
import type { Campaign } from "@/types/api";
import type { PromotionAward, PromotionPrize } from "@/types/promotion-prizes";
import { PrizeForm } from "./PrizeForm";
import { AwardDetail } from "./AwardDetail";
import { awardLabels, canReadPrizes, isConflict, isDenied, operationError } from "./prize-utils";

type PromotionPrizesProps = { campaign: Pick<Campaign, "id" | "name">; initialAwardId?: string; onClose?: () => void; inline?: boolean; receptionMode?: boolean };

export function PromotionPrizesDialog(props: PromotionPrizesProps) {
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <PrizeWorkspace key={`${actorScope}:${props.campaign.id}:${props.initialAwardId ?? "catalog"}`} {...props} actorScope={actorScope} />;
}

export function PromotionPrizesPanel(props: Omit<PromotionPrizesProps, "onClose" | "inline">) {
  return <PromotionPrizesDialog {...props} inline />;
}

function awardStatusVariant(status: PromotionAward["status"]): "default" | "secondary" | "outline" | "destructive" {
  if (status === "impeded") return "destructive";
  if (status === "ready_for_pickup") return "default";
  if (status === "pending_verification" || status === "delivered") return "secondary";
  return "outline";
}

function PrizeWorkspace({ campaign, initialAwardId, actorScope, onClose, inline, receptionMode = false }: PromotionPrizesProps & { actorScope: string }) {
  const { user } = useAuth();
  const canRead = canReadPrizes(user);
  const manage = !receptionMode && hasPermission(user, "promotion.prize.manage");
  const allocate = !receptionMode && hasPermission(user, "promotion.award.allocate");
  const readDraw = !receptionMode && ["campaign.read", "listener.read", "sweepstake.read"].every((key) => hasPermission(user, key));
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<PromotionPrize | "new" | null>(null);
  const [detailId, setDetailId] = useState<string | null>(initialAwardId ?? null);
  const [denied, setDenied] = useState(false);
  const [prizeId, setPrizeId] = useState("");
  const [receipt, setReceipt] = useState("");
  const token = useRef(crypto.randomUUID());
  const query = useQuery({ queryKey: ["promotion-prizes", actorScope, campaign.id, { page, pageSize: 20 }], queryFn: async ({ signal }) => { const [prizes, awards] = await Promise.all([api.getPromotionPrizes(campaign.id, signal), api.getPromotionAwards(campaign.id, { page, pageSize: 20 }, signal)]); return { prizes, awards }; }, enabled: canRead, gcTime: 0, retry: false });
  const draws = useQuery({ queryKey: ["prize-current-draw", actorScope, campaign.id], queryFn: ({ signal }) => api.getPromotionDraws(campaign.id, { page: 1, pageSize: 20 }, signal), enabled: canRead && allocate && readDraw, gcTime: 0, retry: false });
  const enabled = query.data?.prizes.enabled === true && query.data.awards.enabled === true && !query.isFetching && !query.isError && !denied;
  const fail = (error: unknown) => { if (isDenied(error)) setDenied(true); };
  const refresh = async () => { setEditing(null); setPrizeId(""); setReceipt(""); await query.refetch(); if (allocate && readDraw) await draws.refetch(); };
  const mutation = useMutation({ gcTime: 0, mutationFn: () => api.allocatePromotionAward(campaign.id, { prizeId, drawId: draws.data!.currentDraw!.drawId, receipt }, token.current), onSuccess: async () => { setPrizeId(""); setReceipt(""); await refresh(); }, onError: fail });
  function allocatePrize(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (enabled && allocate && draws.data?.currentDraw && !draws.isError && !draws.isFetching && !mutation.isPending && !isConflict(mutation.error) && event.currentTarget.checkValidity()) mutation.mutate(); }

  return <PromotionSurface inline={inline} onClose={onClose} title={`Contemplados e entregas: ${campaign.name}`} description="Conferência manual, contatos e retirada registrados por operador autorizado. A API é a autoridade; nenhuma ação concede permissões." className="sm:max-w-6xl">
    {!canRead || denied ? <Alert variant="destructive"><AlertTitle>Acesso não autorizado</AlertTitle><AlertDescription>Não foi possível consultar contemplados e entregas com as permissões disponíveis.</AlertDescription></Alert> : query.isPending ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">Carregando contemplados e entregas...</p> : query.isError ? <Alert variant="destructive"><AlertTitle>Não foi possível carregar contemplados e entregas</AlertTitle><AlertDescription className="flex flex-wrap items-center justify-between gap-3"><span>Confira suas permissões e tente novamente. Resultados anteriores foram ocultados.</span><Button variant="outline" onClick={() => void refresh()}>Tentar novamente</Button></AlertDescription></Alert> : query.data && <div className="flex min-w-0 flex-col gap-5">
      {(!query.data.prizes.enabled || !query.data.awards.enabled) && <Alert role="status"><AlertTitle>Operação temporariamente desabilitada</AlertTitle><AlertDescription>O servidor bloqueou alterações e entregas. A consulta disponível permanece preservada.</AlertDescription></Alert>}
      {detailId ? <AwardDetail key={`${actorScope}:${detailId}`} campaignId={campaign.id} awardId={detailId} actorScope={actorScope} parentEnabled={enabled} receptionMode={receptionMode} onOpenAward={setDetailId} onBack={() => { setDetailId(null); void refresh(); }} onError={fail} /> : <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">{receptionMode ? "Consulta de conferências e retiradas. Novas alocações, sorteios e substituições não estão disponíveis na Recepção." : "Alocar um prêmio bloqueia novos sorteios e ressorteios desta promoção. Kits devem ser cadastrados como um único prêmio."}</p>
          <Button variant="outline" className="min-h-11" disabled={query.isFetching} onClick={() => { mutation.reset(); void refresh(); }}>Atualizar</Button>
        </div>

        <section aria-label="Catálogo de prêmios" className="min-w-0 space-y-3">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1"><h3 className="text-lg font-semibold">Catálogo de prêmios</h3><p className="text-sm text-muted-foreground">Disponibilidade, regras e local de retirada.</p></div>
            {manage && <Button className="min-h-11" disabled={!enabled} onClick={() => setEditing("new")}>Configurar prêmio</Button>}
          </header>
              {query.data.prizes.items.length ? <div className="max-w-full overflow-x-auto rounded-md border">
                <Table aria-label="Prêmios" className="min-w-[700px]">
                  <TableHeader><TableRow>{["Prêmio", "Disponíveis / total", "Retirada", "Prazo", "Configuração"].map((label) => <TableHead key={label} scope="col">{label}</TableHead>)}</TableRow></TableHeader>
                  <TableBody>{query.data.prizes.items.map((prize) => <TableRow key={prize.id}>
                    <TableCell className="max-w-56 break-words font-medium">{prize.title}</TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{prize.availableCount} / {prize.quantity}</TableCell>
                    <TableCell className="max-w-56 break-words"><p>{prize.pickupLocation}</p><p className="mt-1 text-xs text-muted-foreground">{prize.pickupAddress}</p></TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(prize.pickupDeadline)}</TableCell>
                    <TableCell>{prize.frozen ? <Badge variant="outline">Congelada após alocação</Badge> : manage ? <Button variant="outline" size="sm" className="min-h-10" disabled={!enabled} onClick={() => setEditing(prize)}>Editar {prize.title}</Button> : <span className="text-sm text-muted-foreground">Somente leitura</span>}</TableCell>
                  </TableRow>)}</TableBody>
                </Table>
              </div> : <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Nenhum prêmio configurado.</p>}
              {editing && <PrizeForm key={editing === "new" ? "new" : `${editing.id}:${editing.version}`} campaignId={campaign.id} prize={editing === "new" ? undefined : editing} enabled={enabled && manage} onSaved={refresh} onError={fail} onCancel={() => setEditing(null)} />}
        </section>

          {allocate && <section aria-label="Alocação ao contemplado" className="space-y-3 border-t border-border pt-5">
            <div><h3 className="text-lg font-semibold">Alocar ao contemplado atual</h3><p className="mt-1 text-sm text-muted-foreground">Esta operação reserva um prêmio para uma inscrição titular da apuração atual.</p></div>
              {!readDraw ? <Alert><AlertTitle>Consulta da apuração necessária</AlertTitle><AlertDescription>Consulte a apuração com a permissão <code>sweepstake.read</code> antes de alocar.</AlertDescription></Alert> : draws.isPending ? <p role="status" className="py-4 text-sm text-muted-foreground">Carregando contemplados...</p> : draws.isError ? <Alert variant="destructive"><AlertTitle>Não foi possível consultar o resultado atual</AlertTitle><AlertDescription>Atualize a consulta antes de alocar.</AlertDescription></Alert> : draws.data?.currentDraw ? <form onSubmit={allocatePrize} onChange={() => { token.current = crypto.randomUUID(); }} className="flex min-w-0 flex-col gap-4">
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <Field label="Prêmio disponível" htmlFor="allocation-prize"><Select id="allocation-prize" required value={prizeId} disabled={!enabled || mutation.isPending} onChange={(e) => setPrizeId(e.target.value)}><option value="">Selecione</option>{query.data.prizes.items.filter((prize) => prize.availableCount > 0).map((prize) => <option key={prize.id} value={prize.id}>{prize.title}</option>)}</Select></Field>
                  <Field label="Inscrição contemplada" htmlFor="allocation-winner"><Select id="allocation-winner" required value={receipt} disabled={!enabled || mutation.isPending} onChange={(e) => setReceipt(e.target.value)}><option value="">Selecione</option>{draws.data.currentDraw.selections.filter((selection) => selection.kind === "winner").map((selection) => <option key={selection.receipt} value={selection.receipt}>{selection.position} · {selection.registrationNumber}</option>)}</Select></Field>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">Suplentes não podem receber uma alocação direta. A convocação passa pela conferência e substituição auditadas.</p>
                {mutation.isError && <Alert variant="destructive"><AlertTitle>Alocação não confirmada</AlertTitle><AlertDescription>{operationError(mutation.error)}</AlertDescription></Alert>}
                <Button type="submit" className="min-h-11 w-fit" disabled={!enabled || mutation.isPending || draws.isFetching || isConflict(mutation.error)}>Confirmar alocação</Button>
              </form> : <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Nenhuma apuração atual. Realize a apuração antes de alocar.</p>}
          </section>}

        <section aria-label="Contemplados e entregas" className="min-w-0 space-y-3 border-t border-border pt-5">
          <header className="flex flex-wrap items-start justify-between gap-2"><div className="space-y-1"><h3 className="text-lg font-semibold">Contemplados e entregas</h3><p className="text-sm text-muted-foreground">Confira a situação da alocação e abra o registro operacional correspondente.</p></div><Badge variant="outline">{query.data.awards.pagination.total.toLocaleString("pt-BR")} registro(s)</Badge></header>
            {query.data.awards.data.length ? <div className="max-w-full overflow-x-auto rounded-md border">
              <Table aria-label="Contemplados e entregas" className="min-w-[680px]">
                <TableHeader><TableRow>{["Inscrição", "Prêmio", "Situação", "Versão", "Operação"].map((label) => <TableHead key={label} scope="col">{label}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{query.data.awards.data.map((award) => <TableRow key={award.id}>
                  <TableCell className="font-mono tabular-nums">{award.registrationNumber}</TableCell>
                  <TableCell className="max-w-56 break-words font-medium">{award.prize.title}</TableCell>
                  <TableCell><Badge variant={awardStatusVariant(award.status)}>{awardLabels[award.status]}</Badge></TableCell>
                  <TableCell className="tabular-nums">{award.version}</TableCell>
                  <TableCell><Button variant="outline" size="sm" className="min-h-10" onClick={() => setDetailId(award.id)}>Operar inscrição {award.registrationNumber}</Button></TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </div> : <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Nenhuma alocação encontrada nesta página.</p>}
            <PaginationControls pagination={query.data.awards.pagination} onPageChange={setPage} />
        </section>
      </>}
    </div>}
  </PromotionSurface>;
}
