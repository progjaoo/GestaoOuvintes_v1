import { PaginationControls } from "@/components/registrations/PaginationControls";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { api, ApiError } from "@/services/api";
import { formatDateTime } from "@/lib/formatters";
import { PromotionSurface } from "./PromotionSurface";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/shadcn/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";
import { Textarea } from "@/components/ui/shadcn/textarea";
import type { Campaign } from "@/types/api";
import type { PromotionDraw } from "@/types/promotion-draws";

type PromotionDrawProps = { campaign: Pick<Campaign, "id" | "name" | "status">; onClose?: () => void; inline?: boolean; readOnly?: boolean };

export function PromotionDrawDialog(props: PromotionDrawProps) {
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <DrawContent key={`${actorScope}:${props.campaign.id}`} {...props} actorScope={actorScope} />;
}

export function PromotionDrawPanel(props: Omit<PromotionDrawProps, "onClose" | "inline">) {
  return <PromotionDrawDialog {...props} inline />;
}

function DrawContent({ campaign, onClose, actorScope, inline, readOnly }: PromotionDrawProps & { actorScope: string }) {
  const { user } = useAuth();
  const canRead = ["campaign.read", "listener.read", "sweepstake.read"].every((key) => hasPermission(user, key));
  const canDraw = canRead && hasPermission(user, "sweepstake.draw");
  const canRedraw = canRead && hasPermission(user, "sweepstake.redraw");
  const [historyPage, setHistoryPage] = useState(1);
  const [reason, setReason] = useState("");
  const [confirmApproval, setConfirmApproval] = useState(false);
  const [denied, setDenied] = useState(false);
  const tokens = useRef<Record<string, string>>({});
  function token(action: string) { return tokens.current[action] ??= crypto.randomUUID(); }
  const query = useQuery({
    queryKey: ["promotion-apuration", actorScope, campaign.id, { page: historyPage, pageSize: 20 }],
    queryFn: async ({ signal }) => {
      const [status, rules] = await Promise.all([api.getPromotionDraws(campaign.id, { page: historyPage, pageSize: 20 }, signal), api.getPromotionRules(campaign.id, signal)]);
      return { status, rules };
    },
    enabled: canRead,
    gcTime: 0,
    retry: false,
  });
  const status = query.data?.status;
  const currentRule = query.data?.rules.items[0];
  const draw = status?.currentDraw;
  const pending = status?.pendingRedrawRequest;
  const mutable = !readOnly && canRead && status?.enabled === true && campaign.status === "closed" && !query.isFetching && !query.isError && !denied;
  const mutation = useMutation({
    mutationFn: async (action: "draw" | "request" | "approve") => {
      if (!mutable) throw new Error("Unavailable");
      if (action === "draw" && canDraw && currentRule && !draw) return api.drawPromotion(campaign.id, currentRule.currentVersion, token(`draw:${currentRule.currentVersion}`));
      if (action === "request" && canRedraw && draw && !pending && reason.trim().length >= 10 && reason.trim().length <= 1000) return api.requestPromotionRedraw(campaign.id, draw.drawId, reason.trim(), token(`request:${draw.drawId}:${reason.trim()}`));
      if (action === "approve" && canRedraw && pending && pending.requestedBy !== user?.id && confirmApproval) return api.approvePromotionRedraw(campaign.id, pending.requestId, token(`approve:${pending.requestId}`));
      throw new Error("Unavailable");
    },
    onSuccess: async () => { setReason(""); setConfirmApproval(false); await query.refetch(); },
    onError: (error) => { if (error instanceof ApiError && [401, 403].includes(error.status)) setDenied(true); },
  });
  const busy = mutation.isPending || query.isFetching;
  function requestRedraw(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && event.currentTarget.checkValidity()) mutation.mutate("request");
  }
  return <PromotionSurface inline={inline} onClose={onClose} title={inline ? "Apuração" : `Apuração · ${campaign.name}`} description="Promoções com inscrição autenticada. Resultados provisórios, sujeitos à conferência manual; não confirmam prêmio ou entrega." className="sm:max-w-5xl">
    {!canRead ? <Alert variant="destructive"><AlertTitle>Acesso não autorizado</AlertTitle><AlertDescription>Você não tem permissão para consultar a apuração deste sorteio.</AlertDescription></Alert> : denied ? <Alert variant="destructive"><AlertTitle>Acesso negado</AlertTitle><AlertDescription>Feche e reabra a apuração após conferir suas permissões.</AlertDescription></Alert> : query.isPending ? <p role="status" className="border-y border-border py-8 text-center text-sm text-muted-foreground">Carregando apuração…</p> : query.isError ? <Alert variant="destructive" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><AlertTitle>Não foi possível consultar a apuração</AlertTitle><AlertDescription>Confira suas permissões e se a campanha utiliza inscrições autenticadas.</AlertDescription></div><Button variant="outline" className="min-h-11 shrink-0" onClick={() => void query.refetch()}>Tentar novamente</Button></Alert> : status && <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-3 border-y border-border py-4 sm:flex-row sm:items-center sm:justify-between"><p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">A API valida permissões, regulamento, participantes e gate a cada operação.</p><Button variant="outline" className="min-h-11 shrink-0" disabled={busy} onClick={() => { mutation.reset(); void query.refetch(); }}>Atualizar</Button></div>
      <dl className="grid min-w-0 gap-x-8 gap-y-4 sm:grid-cols-3"><div><dt className="text-sm text-muted-foreground">Apuração no servidor</dt><dd className="mt-1"><Badge variant={status.enabled ? "secondary" : "outline"}>{status.enabled ? "Habilitada" : "Desabilitada"}</Badge></dd></div><div><dt className="text-sm text-muted-foreground">Campanha</dt><dd className="mt-1 font-medium">{campaign.status === "closed" ? "Encerrada" : "Em andamento"}</dd></div><div><dt className="text-sm text-muted-foreground">Regulamento vigente</dt><dd className="mt-1 break-words font-medium">{currentRule ? `Versão ${currentRule.currentVersion} · ${currentRule.winnerCount} contemplado(s) · ${currentRule.alternateCount} suplente(s)` : "Ainda não configurado"}</dd></div></dl>
      {readOnly && <Alert><AlertTitle>Sorteio arquivado</AlertTitle><AlertDescription>Consulta histórica. Novas apurações e ressorteios não são permitidos.</AlertDescription></Alert>}
      {!status.enabled && <Alert><AlertTitle>Apuração desabilitada no servidor</AlertTitle><AlertDescription>Nenhuma operação de sorteio ou ressorteio está disponível.</AlertDescription></Alert>}
      {campaign.status !== "closed" && <p className="text-sm text-muted-foreground">Encerre a campanha antes de apurar.</p>}
      {mutation.isError && <Alert variant="destructive"><AlertTitle>Não foi possível concluir a operação</AlertTitle><AlertDescription>O servidor pode ter bloqueado o acesso, o gate ou um resultado desatualizado. Atualize a consulta antes de tentar novamente.</AlertDescription></Alert>}
      {!draw ? <section className="flex min-w-0 flex-col gap-3 border-y border-border py-5" aria-label="Preparar apuração">
        <h3 className="text-lg font-semibold">Nenhuma apuração registrada</h3>
        {currentRule ? <p className="max-w-4xl text-sm leading-relaxed text-muted-foreground">O regulamento versão {currentRule.currentVersion} prevê {currentRule.winnerCount} contemplado(s) e {currentRule.alternateCount} suplente(s), nessa ordem. A seleção será feita pelo servidor, sem repetição.</p> : <p className="text-sm text-muted-foreground">Configure o regulamento antes de apurar.</p>}
        {canDraw && <Button className="min-h-11 w-full sm:w-fit" disabled={!mutable || !currentRule || busy} onClick={() => mutation.mutate("draw")}>Executar apuração</Button>}
      </section> : <DrawResult draw={draw} />}
      {pending ? <section aria-label="Solicitação de ressorteio" className="flex min-w-0 flex-col gap-4 border-t border-border pt-5">
        <div><h3 className="text-lg font-semibold">Ressorteio aguardando outro operador</h3><p className="mt-1 text-sm text-muted-foreground">A aprovação precisa ser feita por uma pessoa diferente de quem abriu a solicitação.</p></div>
        <dl className="grid min-w-0 gap-3 border-y border-border py-4 text-sm sm:grid-cols-2">
          <div className="min-w-0"><dt className="text-muted-foreground">Solicitação</dt><dd className="break-all font-mono text-xs">{pending.requestId}</dd></div>
          <div className="min-w-0"><dt className="text-muted-foreground">Solicitante</dt><dd className="break-all font-mono text-xs">{pending.requestedBy}</dd></div>
          <div><dt className="text-muted-foreground">Data da solicitação</dt><dd>{formatDateTime(pending.requestedAt)}</dd></div>
          <div className="min-w-0"><dt className="text-muted-foreground">Resultado anterior</dt><dd className="break-all font-mono text-xs">{pending.previousDrawId}</dd></div>
          <div className="min-w-0 sm:col-span-2"><dt className="text-muted-foreground">Motivo</dt><dd className="whitespace-pre-wrap break-words">{pending.reason}</dd></div>
        </dl>
        {pending.requestedBy === user?.id ? <p className="text-sm font-medium">Você solicitou este ressorteio. Outro operador autorizado deve aprovar.</p> : canRedraw && <div className="flex min-w-0 flex-col gap-3">
          <label className="flex min-w-0 items-start gap-3 text-sm leading-relaxed"><input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={confirmApproval} disabled={!mutable || busy} onChange={(event) => setConfirmApproval(event.target.checked)} /><span>Revisei o motivo e aprovo substituir todo o conjunto de contemplados e suplentes. Todos os sorteados anteriores serão excluídos; não há promoção automática de suplentes. O resultado anterior permanece auditado.</span></label>
          <Button className="min-h-11 w-full sm:w-fit" disabled={!mutable || busy || !confirmApproval} onClick={() => mutation.mutate("approve")}>Aprovar e executar ressorteio</Button>
        </div>}
      </section> : draw && canRedraw && <form onSubmit={requestRedraw} aria-label="Solicitar ressorteio" className="flex min-w-0 flex-col gap-3 border-t border-border pt-5">
        <div><h3 className="text-lg font-semibold">Solicitar ressorteio</h3><p className="mt-1 max-w-4xl text-sm leading-relaxed text-muted-foreground">A solicitação não altera o resultado. O ressorteio substitui todo o conjunto de contemplados e suplentes, exclui todos os sorteados de apurações anteriores e usa candidatos do snapshot inicial ainda elegíveis. Não promove suplentes automaticamente. Outro operador autorizado deve aprovar.</p></div>
        <Field className="min-w-0 gap-2"><FieldLabel htmlFor="promotion-redraw-reason">Motivo do ressorteio</FieldLabel><Textarea id="promotion-redraw-reason" required minLength={10} maxLength={1000} rows={4} value={reason} disabled={!mutable || busy} onChange={(event) => setReason(event.target.value)} className="min-h-28" /><FieldDescription>Informe de 10 a 1.000 caracteres. O motivo será registrado na auditoria.</FieldDescription></Field>
        <Button type="submit" className="min-h-11 w-full sm:w-fit" disabled={!mutable || busy || reason.trim().length < 10}>Solicitar aprovação de ressorteio</Button>
      </form>}
      <section aria-label="Histórico de apurações" className="flex min-w-0 flex-col gap-4 border-t border-border pt-5">
        <div><h3 className="text-lg font-semibold">Histórico e aprovações</h3><p className="mt-1 text-sm text-muted-foreground">Resultados anteriores e decisões de ressorteio permanecem disponíveis para auditoria.</p></div>
        {status.history.length ? status.history.map((historical) => <details key={historical.drawId} className="border-b border-border pb-4">
          <summary className="cursor-pointer py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Apuração nº {historical.sequence} · {formatDateTime(historical.createdAt)}</summary>
          <div className="mt-4 flex min-w-0 flex-col gap-4"><DrawResult draw={historical} />
            {status.redrawRequests.filter((request) => request.previousDrawId === historical.drawId).map((request) => <dl key={request.requestId} className="grid min-w-0 gap-3 border-t border-border pt-4 text-sm sm:grid-cols-2" aria-label={`Auditoria da solicitação ${request.requestId}`}>
              {[ ["Solicitação", request.requestId], ["Motivo registrado", request.reason], ["Solicitante", request.requestedBy], ["Solicitado em", formatDateTime(request.requestedAt)], ["Aprovador", request.approvedBy ?? "Aguardando aprovação"], ["Aprovado em", request.approvedAt ? formatDateTime(request.approvedAt) : "Ainda não aprovado"], ["Resultado gerado", request.drawId ?? "Ainda não executado"] ].map(([label, value]) => <div key={label}><dt className="text-genesis-muted">{label}</dt><dd className="whitespace-pre-wrap break-all">{value}</dd></div>)}
            </dl>)}
          </div>
        </details>) : <p className="border-y border-border py-8 text-center text-sm text-muted-foreground">Nenhuma apuração registrada no histórico.</p>}
        <PaginationControls pagination={status.historyPagination} onPageChange={setHistoryPage} />
      </section>
      {mutation.isPending && <p role="status" className="text-sm text-muted-foreground">Registrando operação auditada…</p>}
    </div>}
  </PromotionSurface>;
}

function DrawResult({ draw }: { draw: PromotionDraw }) {
  return <section aria-label="Resultado da apuração" className="flex min-w-0 flex-col gap-4 border-y border-border py-5">
    <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-semibold">Resultado nº {draw.sequence}</h3><Badge variant="outline">Provisório</Badge></div><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Aguarda conferência das condições do regulamento. O resultado não confirma prêmio ou entrega.</p></div>
    <dl className="grid min-w-0 gap-4 sm:grid-cols-3">
      <div><dt className="text-sm text-muted-foreground">Candidatos na apuração</dt><dd className="mt-1 font-semibold tabular-nums">{draw.candidateCount.toLocaleString("pt-BR")}</dd></div>
      <div><dt className="text-sm text-muted-foreground">Versão do regulamento</dt><dd className="mt-1 font-medium">{draw.ruleVersion}</dd></div>
      <div><dt className="text-sm text-muted-foreground">Contemplados / suplentes</dt><dd className="mt-1 font-medium">{draw.winnerCount} / {draw.alternateCount}</dd></div>
    </dl>
    {(["winner", "alternate"] as const).map((kind) => <section key={kind} aria-label={kind === "winner" ? "Contemplados provisórios" : "Suplentes ordenados"} className="space-y-2">
      <h4 className="font-medium">{kind === "winner" ? "Contemplados provisórios" : "Suplentes em ordem de chamada"}</h4>
      {draw.selections.some((item) => item.kind === kind) ? <>
        <div className="hidden min-w-0 overflow-x-auto md:block"><Table className="min-w-[500px]" aria-label={kind === "winner" ? "Contemplados" : "Suplentes"}>
          <TableHeader><TableRow><TableHead scope="col">Ordem</TableHead><TableHead scope="col">Número de inscrição</TableHead><TableHead scope="col">Recibo</TableHead></TableRow></TableHeader>
          <TableBody>{draw.selections.filter((item) => item.kind === kind).sort((a, b) => a.position - b.position).map((item) => <TableRow key={item.receipt}><TableCell>{item.position}</TableCell><TableCell className="font-semibold tabular-nums">{item.registrationNumber}</TableCell><TableCell className="break-all font-mono text-xs">{item.receipt}</TableCell></TableRow>)}</TableBody>
        </Table></div>
        <ul className="divide-y divide-border md:hidden" aria-label={kind === "winner" ? "Contemplados em lista móvel" : "Suplentes em lista móvel"}>{draw.selections.filter((item) => item.kind === kind).sort((a, b) => a.position - b.position).map((item) => <li key={item.receipt} className="flex min-w-0 flex-col gap-2 py-3 first:pt-0"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{kind === "winner" ? "Contemplado" : `Suplente nº ${item.position}`}</span><Badge variant="outline" className="shrink-0">Ordem {item.position}</Badge></div><dl className="grid min-w-0 gap-2 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Número de inscrição</dt><dd className="font-semibold tabular-nums">{item.registrationNumber}</dd></div><div className="min-w-0"><dt className="text-muted-foreground">Recibo</dt><dd className="break-all font-mono text-xs">{item.receipt}</dd></div></dl></li>)}</ul>
      </> : <p className="text-sm text-muted-foreground">{kind === "winner" ? "Nenhum contemplado registrado neste resultado." : "Nenhum suplente previsto neste resultado."}</p>}
    </section>)}
    <details className="border-t border-border pt-4"><summary className="cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Identificadores de auditoria</summary>
      <dl className="mt-4 grid min-w-0 gap-3 text-sm sm:grid-cols-2">{[
        ["Apuração", draw.drawId], ["Campanha", draw.campaignId], ["Snapshot de candidatos (hash)", draw.candidateHash], ["Algoritmo", draw.algorithm], ["Executado por", draw.executedBy], ["Data", formatDateTime(draw.createdAt)], ["Apuração anterior", draw.previousDrawId ?? "Primeira apuração"], ["Situação técnica", draw.status],
      ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="break-all font-mono text-xs">{value}</dd></div>)}</dl>
    </details>
  </section>;
}
