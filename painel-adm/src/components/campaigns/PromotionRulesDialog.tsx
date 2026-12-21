import { useState, type FormEvent } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import type { Campaign } from "@/types/api";
import type { PromotionRule } from "@/types/promotion-draws";

export function PromotionRulesDialog(props: { campaign: Campaign; onClose: () => void }) {
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <RulesContent key={`${actorScope}:${props.campaign.id}`} {...props} actorScope={actorScope} />;
}

function RulesContent({ campaign, onClose, actorScope }: { campaign: Campaign; onClose: () => void; actorScope: string }) {
  const { user } = useAuth();
  const canRead = hasPermission(user, "campaign.read");
  const canUpdate = hasPermission(user, "campaign.update");
  const rules = useQuery({
    queryKey: ["promotion-rules", actorScope, campaign.id],
    queryFn: ({ signal }) => api.getPromotionRules(campaign.id, signal),
    enabled: canRead,
    gcTime: 0,
    retry: false,
  });
  return <Dialog open onOpenChange={(open) => !open && onClose()} title={`Regulamento: ${campaign.name}`} description="Configuração por versão, congelada após a primeira inscrição. Não publica a campanha.">
    {!canRead ? <p role="alert">Acesso não autorizado.</p> : rules.isPending ? <p role="status">Carregando regulamento...</p> : rules.isError ? <div role="alert"><p>Não foi possível consultar o regulamento.</p><Button variant="outline" onClick={() => void rules.refetch()}>Tentar novamente</Button></div> : rules.data && <div className="space-y-5">
      <p className="text-sm text-genesis-muted">Instagram, curtidas e compartilhamentos: conferência manual pelo marketing do contemplado. O cadastro e a apuração não comprovam essas condições.</p>
      {rules.data.frozen && <p role="status" className="text-sm font-semibold">Regulamento congelado: já existem inscrições. Quantidades e condições não podem ser alteradas.</p>}
      {rules.data.items[0] && <section aria-label="Regulamento atual" className="space-y-2 border-b border-genesis-border pb-4">
        <h3 className="font-semibold">Versão atual: {rules.data.items[0].currentVersion}</h3>
        <p className="whitespace-pre-wrap text-sm">{rules.data.items[0].regulation}</p>
        <p className="whitespace-pre-wrap text-sm">{rules.data.items[0].externalRequirements}</p>
        <p className="text-sm">{rules.data.items[0].winnerCount} contemplado(s) e {rules.data.items[0].alternateCount} suplente(s) no total, em ordem.</p>
      </section>}
      <RuleEditor key={rules.data.items[0]?.currentVersion ?? 0} campaign={campaign} current={rules.data.items[0]} locked={!canUpdate || rules.data.frozen !== false || campaign.status !== "draft"} onClose={onClose} />
      <details><summary className="cursor-pointer font-semibold">Histórico de versões</summary>{rules.data.items.map((rule) => <section key={rule.version} className="mt-3 space-y-2 border-t border-genesis-border pt-3"><h3>Versão {rule.version}</h3><p className="whitespace-pre-wrap text-sm">{rule.regulation}</p><p className="whitespace-pre-wrap text-sm">{rule.externalRequirements}</p><p className="text-sm">Contemplados: {rule.winnerCount}. Suplentes ordenados: {rule.alternateCount}.</p></section>)}</details>
    </div>}
  </Dialog>;
}

function RuleEditor({ campaign, current, locked, onClose }: { campaign: Campaign; current?: PromotionRule; locked: boolean; onClose: () => void }) {
  const [regulation, setRegulation] = useState(current?.regulation ?? "");
  const [external, setExternal] = useState(current?.externalRequirements ?? "");
  const [enabled, setEnabled] = useState(current?.enrollmentEnabled ?? false);
  const [winnerCount, setWinnerCount] = useState(String(current?.winnerCount ?? 1));
  const [alternateCount, setAlternateCount] = useState(String(current?.alternateCount ?? 0));
  const [denied, setDenied] = useState(false);
  const mutation = useMutation({
    mutationFn: () => api.setPromotionRules(campaign.id, { expectedVersion: current?.currentVersion ?? 0, regulation, externalRequirements: external, enrollmentEnabled: enabled, winnerCount: Number(winnerCount), alternateCount: Number(alternateCount) }),
    onSuccess: () => { toast.success("Nova versão do regulamento salva."); onClose(); },
    onError: (error) => { if (error instanceof ApiError && ([401, 403].includes(error.status) || error.code === "PROMOTION_RULES_FROZEN")) setDenied(true); },
  });
  const disabled = locked || denied || mutation.isPending;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !event.currentTarget.checkValidity()) return;
    mutation.mutate();
  }
  return <form className="space-y-4" onSubmit={submit}>
    {mutation.isError && <p role="alert">Não foi possível salvar. Reabra o regulamento para conferir sua permissão, versão atual e bloqueio por inscrições.</p>}
    <fieldset disabled={disabled} className="space-y-4">
      <label className="block text-sm font-medium">Novo regulamento<textarea className="mt-2 w-full rounded border border-genesis-border bg-genesis-bg p-3" required minLength={20} maxLength={12000} rows={8} value={regulation} onChange={(event) => setRegulation(event.target.value)} /></label>
      <label className="block text-sm font-medium">Condições externas declaradas<textarea className="mt-2 w-full rounded border border-genesis-border bg-genesis-bg p-3" maxLength={2000} value={external} onChange={(event) => setExternal(event.target.value)} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Quantidade de contemplados" htmlFor="rule-winners"><Input id="rule-winners" type="number" min={1} max={100} step={1} required value={winnerCount} onChange={(event) => setWinnerCount(event.target.value)} /></Field>
        <Field label="Total de suplentes ordenados" htmlFor="rule-alternates"><Input id="rule-alternates" type="number" min={0} max={100} step={1} required value={alternateCount} onChange={(event) => setAlternateCount(event.target.value)} /></Field>
      </div>
      <p className="text-xs text-genesis-muted">Suplentes são o total da promoção, não uma quantidade por contemplado. A ordem será registrada na apuração.</p>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />Permitir inscrições quando ativa (também depende do gate do servidor)</label>
      <Button type="submit">Salvar nova versão</Button>
    </fieldset>
    {locked && <p className="text-sm text-genesis-muted">Edição disponível apenas para operador autorizado, em rascunho e sem inscrições. A API valida essas condições novamente.</p>}
  </form>;
}
