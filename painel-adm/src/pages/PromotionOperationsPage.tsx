import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { api } from "@/services/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { PaginationControls } from "@/components/registrations/PaginationControls";
import { PromotionPrizesDialog } from "@/components/prizes/PromotionPrizesDialog";
import { OperationTable } from "@/components/prizes/OperationTable";
import { invalidOperationParams, operationId, operationParams, readOperationFilters } from "@/components/prizes/operation-links";
import { awardLabels, canReadPrizes } from "@/components/prizes/prize-utils";
import type { PromotionOperationFilters } from "@/types/promotion-operations";

const linkClass = "inline-flex min-h-10 items-center rounded-md px-3 text-sm font-semibold hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-genesis-primary";
export function PromotionOperationsPage({ receptionMode = false }: { receptionMode?: boolean }) {
  usePageTitle(receptionMode ? "Conferência e entregas" : "Operação de promoções");
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <OperationsContent key={`${actorScope}:${receptionMode}`} actorScope={actorScope} receptionMode={receptionMode} />;
}
function OperationsContent({ actorScope, receptionMode }: { actorScope: string; receptionMode: boolean }) {
  const { user } = useAuth();
  const allowed = canReadPrizes(user);
  const [params, setParams] = useSearchParams();
  const filters = readOperationFilters(params);
  const invalidParams = invalidOperationParams(params);
  const invalidPeriod = Boolean(filters.fromDate && filters.toDate && filters.fromDate > filters.toDate);
  const query = useQuery({ queryKey: ["promotion-operations", actorScope, filters], queryFn: ({ signal }) => api.getPromotionOperations(filters, signal), enabled: allowed && !invalidPeriod && !invalidParams, gcTime: 0, retry: false });
  const awardId = operationId(params.get("award"));
  const campaignId = operationId(params.get("awardCampaign")) ?? filters.campaignId;
  const selected = query.data?.data.find((row) => row.id === awardId && row.campaign.id === campaignId);
  const canOpen = allowed && !query.isError && !invalidPeriod && !invalidParams && awardId && campaignId;
  function update(next: PromotionOperationFilters) { setParams(operationParams(next)); }
  function queueLink(queue?: PromotionOperationFilters["queue"]) { return `/campanhas/operacao?${operationParams({ ...filters, queue, page: 1 })}`; }
  if (!allowed) return <AppShell><p role="alert">Acesso não autorizado para consultar a operação de promoções.</p></AppShell>;
  return <AppShell><div className="mx-auto max-w-[1500px] space-y-6">
    <PageHeader eyebrow={receptionMode ? "Recepção" : "Campanhas"} title={receptionMode ? "Conferência e entregas" : "Operação de promoções"} description={receptionMode ? "Fila de contemplados para conferência manual e registro de retirada. A API revalida as permissões e as regras de entrega." : "Fila de alocações, conferências e retiradas. Período pela data da alocação, em dias civis de Brasília, incluindo as duas datas."} actions={<><Link className={linkClass} to={receptionMode ? "/recepcao" : "/campanhas"}>{receptionMode ? "Voltar à Recepção" : "Voltar a Campanhas"}</Link><Button variant="outline" disabled={query.isFetching || invalidPeriod || invalidParams} onClick={() => void query.refetch()}>Atualizar fila</Button></>} />
    <OperationsFilters key={JSON.stringify(filters)} actorScope={actorScope} filters={filters} receptionMode={receptionMode} onApply={update} />
    <nav aria-label="Filas operacionais" className="flex flex-wrap gap-1 border-b border-genesis-border pb-2">{([{ label: "Todos", queue: undefined }, { label: "Conferência", queue: "verification" }, { label: "Retirada", queue: "delivery" }] as const).map((tab) => <Link key={tab.label} to={queueLink(tab.queue)} className={`${linkClass} ${filters.queue === tab.queue ? "bg-accent text-genesis-primary" : "text-genesis-muted"}`} aria-current={filters.queue === tab.queue ? "page" : undefined}>{tab.label}</Link>)}</nav>
    {invalidParams ? <p role="alert">Link operacional contém filtros inválidos. Limpe os filtros ou abra a fila por Campanhas.</p> : invalidPeriod ? <p role="alert">A data inicial não pode ser posterior à final. Ajuste o período da alocação.</p> : query.isPending ? <p role="status" className="py-10 text-center text-sm text-genesis-muted">Carregando fila operacional...</p> : query.isError ? <div role="alert" className="space-y-3"><p>Não foi possível carregar a fila. Confira suas permissões e tente novamente. Resultados anteriores foram ocultados.</p><Button variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button></div> : query.data && <section aria-label="Fila operacional" aria-busy={query.isFetching} className="space-y-4">
      <div className="space-y-1"><h2 className="font-display text-lg font-semibold">Alocações encontradas</h2><p className="text-sm text-genesis-muted">{query.data.pagination.total} alocação(ões) nos filtros atuais.</p>{!query.data.enabled && <p className="text-sm text-genesis-muted">Operações desabilitadas no servidor. A consulta histórica permanece disponível; alterações dependem do gate da API.</p>}</div>
      {query.data.data.length ? <OperationTable rows={query.data.data} base={params} /> : <p className="py-8 text-center text-sm text-genesis-muted">Nenhuma alocação encontrada. Ajuste a promoção, o prêmio, o período, a situação ou a fila.</p>}
      <PaginationControls pagination={query.data.pagination} onPageChange={(page) => update({ ...filters, page })} />
    </section>}
  </div>{canOpen && <PromotionPrizesDialog key={`${actorScope}:${campaignId}:${awardId}`} campaign={{ id: campaignId, name: selected?.campaign.title ?? "Sorteio selecionado" }} initialAwardId={awardId} receptionMode={receptionMode} onClose={() => { const next = operationParams(filters); setParams(next); void query.refetch(); }} />}</AppShell>;
}
function OperationsFilters({ actorScope, filters, receptionMode, onApply }: { actorScope: string; filters: PromotionOperationFilters; receptionMode: boolean; onApply: (filters: PromotionOperationFilters) => void }) {
  const [draft, setDraft] = useState(filters);
  const [invalid, setInvalid] = useState(false);
  const campaigns = useQuery({ queryKey: ["operation-campaign-options", actorScope, receptionMode], queryFn: async () => {
    if (receptionMode) {
      const response = await api.listReceptionPromotions({ page: 1, pageSize: 50 });
      return { items: response.items.map(item => ({ id: item.id, name: item.name, type: "sweepstake" as const })) };
    }
    const response = await api.listCampaigns();
    return { items: response.items.map(item => ({ id: item.id, name: item.name, type: item.type })) };
  }, gcTime: 0, retry: false });
  const prizes = useQuery({ queryKey: ["operation-prize-options", actorScope, draft.campaignId], queryFn: ({ signal }) => api.getPromotionPrizes(draft.campaignId!, signal), enabled: Boolean(draft.campaignId), gcTime: 0, retry: false });
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const invalidDates = Boolean(draft.fromDate && draft.toDate && draft.fromDate > draft.toDate); setInvalid(invalidDates); if (invalidDates) document.getElementById("operation-to")?.focus(); if (!invalidDates) onApply({ ...draft, page: 1 }); }
  return <form aria-label="Filtros da operação" onSubmit={submit} className="space-y-4 border-b border-genesis-border pb-5">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <Field label="Promoção" htmlFor="operation-promotion"><Select id="operation-promotion" name="promotion" autoComplete="off" value={draft.campaignId ?? ""} onChange={(e) => setDraft({ ...draft, campaignId: e.target.value || undefined, prizeId: undefined })}><option value="">Todas as promoções</option>{draft.campaignId && !campaigns.data?.items.some((item) => item.id === draft.campaignId) && <option value={draft.campaignId}>Promoção selecionada</option>}{campaigns.data?.items.filter((item) => item.type === "sweepstake").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
      <Field label="Prêmio" htmlFor="operation-prize" hint={!draft.campaignId ? "Escolha uma promoção para listar o catálogo." : undefined}><Select id="operation-prize" name="prize" autoComplete="off" disabled={!draft.campaignId || prizes.isFetching} value={draft.prizeId ?? ""} onChange={(e) => setDraft({ ...draft, prizeId: e.target.value || undefined })}><option value="">Todos os prêmios</option>{draft.prizeId && !prizes.data?.items.some((item) => item.id === draft.prizeId) && <option value={draft.prizeId}>Prêmio selecionado</option>}{prizes.data?.items.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</Select></Field>
      <Field label="Alocação de (Brasília)" htmlFor="operation-from"><Input id="operation-from" name="fromDate" type="date" autoComplete="off" value={draft.fromDate ?? ""} onChange={(e) => setDraft({ ...draft, fromDate: e.target.value || undefined })} /></Field>
      <Field label="Alocação até (Brasília)" htmlFor="operation-to"><Input id="operation-to" name="toDate" type="date" autoComplete="off" value={draft.toDate ?? ""} onChange={(e) => setDraft({ ...draft, toDate: e.target.value || undefined })} /></Field>
      <Field label="Situação da alocação" htmlFor="operation-status"><Select id="operation-status" name="status" autoComplete="off" value={draft.status ?? ""} onChange={(e) => setDraft({ ...draft, status: e.target.value as typeof draft.status || undefined })}><option value="">Todas as situações</option>{Object.entries(awardLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
    </div>
    {invalid && <p role="alert">Informe uma data inicial anterior ou igual à final.</p>}
    {(campaigns.isError || (draft.campaignId && prizes.isError)) && <div className="space-y-2"><p role="status" className="text-sm text-genesis-muted">Não foi possível carregar todas as opções de filtro. Os filtros selecionados foram preservados.</p><Button variant="outline" disabled={campaigns.isFetching || prizes.isFetching} onClick={() => { void campaigns.refetch(); if (draft.campaignId) void prizes.refetch(); }}>Recarregar opções</Button></div>}
    <div className="flex flex-wrap gap-2"><Button type="submit">Aplicar filtros</Button><Button variant="ghost" onClick={() => onApply({ page: 1, pageSize: 20 })}>Limpar filtros</Button></div>
  </form>;
}
