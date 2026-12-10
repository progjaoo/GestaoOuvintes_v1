import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { api } from "@/services/api";
import type { Campaign } from "@/types/api";
import type { PromotionEntryFilters, PromotionEntryStatus } from "@/types/promotion-entries";
import { PromotionSurface } from "./PromotionSurface";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";
import { PaginationControls } from "@/components/registrations/PaginationControls";
import { formatDateTime, formatPhone } from "@/lib/formatters";

const statusLabels: Record<PromotionEntryStatus, string> = { eligible: "Elegível", entered: "Inscrito", withdrawn: "Retirado", disqualified: "Desclassificado" };
const statusVariants: Record<PromotionEntryStatus, "secondary" | "outline" | "destructive"> = {
  eligible: "secondary",
  entered: "outline",
  withdrawn: "outline",
  disqualified: "destructive",
};

type PromotionEntriesProps = { campaign: Pick<Campaign, "id" | "name">; onClose?: () => void; inline?: boolean };

export function PromotionEntriesDialog({ campaign, onClose, inline }: PromotionEntriesProps) {
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <PromotionEntriesContent key={`${actorScope}:${campaign.id}`} campaign={campaign} actorScope={actorScope} onClose={onClose} inline={inline} />;
}

export function PromotionEntriesPanel({ campaign }: Pick<PromotionEntriesProps, "campaign">) {
  return <PromotionEntriesDialog campaign={campaign} inline />;
}

function PromotionEntriesContent({ campaign, actorScope, onClose, inline }: PromotionEntriesProps & { actorScope: string }) {
  const { user } = useAuth();
  const allowed = hasPermission(user, "campaign.read") && hasPermission(user, "listener.read");
  const contacts = hasPermission(user, "listener.phone.read");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<PromotionEntryStatus | "">("");
  const [filters, setFilters] = useState<PromotionEntryFilters>({ page: 1, pageSize: 20 });
  const query = useQuery({
    queryKey: ["promotion-entries", actorScope, campaign.id, filters],
    queryFn: ({ signal }) => api.listPromotionEntries(campaign.id, filters, signal),
    enabled: allowed,
    gcTime: 0,
    retry: false,
  });
  function apply(event: FormEvent) {
    event.preventDefault();
    setFilters({ page: 1, pageSize: 20, q: q.trim() || undefined, status: status || undefined });
  }
  return <PromotionSurface inline={inline} onClose={onClose} title={inline ? "Inscritos" : `Inscritos · ${campaign.name}`} description="Consulta somente leitura. A API valida o acesso global. Condições externas são conferidas manualmente pelo marketing." className="sm:max-w-6xl">
    {!allowed ? <Alert variant="destructive"><AlertTitle>Acesso não autorizado</AlertTitle><AlertDescription>Você não tem permissão para consultar os inscritos deste sorteio.</AlertDescription></Alert> : <div className="flex min-w-0 flex-col gap-4">
      <form onSubmit={apply} aria-label="Filtros de inscritos" className="grid min-w-0 gap-3 border-y border-border py-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,15rem)_auto] sm:items-end">
        <Field className="min-w-0 gap-2">
          <FieldLabel htmlFor="entry-q">Buscar inscrito</FieldLabel>
          <Input id="entry-q" type="search" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Nome, número ou recibo" className="min-h-11" />
          <FieldDescription>Pesquise dentro deste sorteio.</FieldDescription>
        </Field>
        <Field className="min-w-0 gap-2">
          <FieldLabel htmlFor="entry-status">Situação da inscrição</FieldLabel>
          <Select value={status || "all"} onValueChange={(value) => setStatus(value === "all" ? "" : value as PromotionEntryStatus)}>
            <SelectTrigger id="entry-status" className="min-h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as situações</SelectItem>
              {Object.entries(statusLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <Button type="submit" className="col-span-2 min-h-11 sm:col-span-1">Aplicar filtros</Button>
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setQ(""); setStatus(""); setFilters({ page: 1, pageSize: 20 }); }}>Limpar filtros</Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={query.isFetching} onClick={() => void query.refetch()}>Atualizar</Button>
        </div>
      </form>
      {query.isPending ? <p role="status" className="border-y border-border py-8 text-center text-sm text-muted-foreground">Carregando inscritos…</p> : query.isError ? <Alert variant="destructive" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><AlertTitle>Não foi possível carregar os inscritos</AlertTitle><AlertDescription>Confira sua permissão e tente novamente.</AlertDescription></div>
        <Button variant="outline" className="min-h-11 shrink-0" onClick={() => void query.refetch()}>Tentar novamente</Button>
      </Alert> : query.data && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">Cadastro não comprova condições externas.</p>
          <Badge variant="outline">{query.data.pagination.total.toLocaleString("pt-BR")} {query.data.pagination.total === 1 ? "inscrição" : "inscrições"}</Badge>
        </div>
        {query.data.data.length ? <>
          <div className="hidden min-w-0 overflow-x-auto md:block">
            <Table aria-label="Inscritos do sorteio" className="min-w-[920px]">
              <TableHeader><TableRow>{["Número / recibo", "Aceite", "Regulamento", "Situação", "Nome", "Bairro / cidade", ...(contacts ? ["Contatos"] : [])].map((label) => <TableHead scope="col" key={label}>{label}</TableHead>)}</TableRow></TableHeader>
              <TableBody>{query.data.data.map((entry) => <TableRow key={entry.receipt}>
                <TableCell><p className="font-semibold tabular-nums">{entry.registrationNumber}</p><p className="break-all font-mono text-xs text-muted-foreground">{entry.receipt}</p></TableCell>
                <TableCell className="whitespace-nowrap">{formatDateTime(entry.acceptedAt)}</TableCell><TableCell>Versão {entry.ruleVersion}</TableCell><TableCell><Badge variant={statusVariants[entry.status]}>{statusLabels[entry.status] ?? entry.status}</Badge></TableCell><TableCell className="max-w-48 break-words">{entry.listener.name}</TableCell><TableCell className="max-w-48 break-words">{entry.listener.neighborhood || "Bairro não informado"}<br />{entry.listener.city || "Cidade não informada"}</TableCell>
                {contacts && <TableCell className="max-w-64 break-words"><p>{entry.listener.email || "E-mail não informado"}</p><p className="text-sm text-muted-foreground">{entry.listener.phone ? formatPhone(entry.listener.phone) : "Telefone não informado"}</p></TableCell>}
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <ul className="divide-y divide-border md:hidden" aria-label="Inscritos em lista móvel">
            {query.data.data.map((entry) => <li key={entry.receipt} className="flex min-w-0 flex-col gap-3 py-4 first:pt-0">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-medium">{entry.listener.name}</h3><p className="mt-1 text-sm text-muted-foreground">Inscrição nº <span className="font-semibold tabular-nums text-foreground">{entry.registrationNumber}</span></p></div><Badge variant={statusVariants[entry.status]} className="shrink-0">{statusLabels[entry.status] ?? entry.status}</Badge></div>
              <dl className="grid min-w-0 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
                <div className="min-w-0"><dt className="text-muted-foreground">Recibo</dt><dd className="break-all font-mono text-xs">{entry.receipt}</dd></div>
                <div><dt className="text-muted-foreground">Aceite</dt><dd>{formatDateTime(entry.acceptedAt)}</dd></div>
                <div><dt className="text-muted-foreground">Regulamento</dt><dd>Versão {entry.ruleVersion}</dd></div>
                <div className="min-w-0"><dt className="text-muted-foreground">Bairro / cidade</dt><dd className="break-words">{entry.listener.neighborhood || "Bairro não informado"}<br />{entry.listener.city || "Cidade não informada"}</dd></div>
                {contacts && <div className="min-w-0 sm:col-span-2"><dt className="text-muted-foreground">Contatos</dt><dd className="break-words">{entry.listener.email || "E-mail não informado"}</dd><dd>{entry.listener.phone ? formatPhone(entry.listener.phone) : "Telefone não informado"}</dd></div>}
              </dl>
            </li>)}
          </ul>
        </> : <div className="border-y border-border py-8 text-center"><h3 className="font-medium">Nenhum inscrito encontrado</h3><p className="mt-2 text-sm text-muted-foreground">Altere a busca ou a situação selecionada.</p></div>}
        <PaginationControls pagination={query.data.pagination} onPageChange={(page) => setFilters((current) => ({ ...current, page }))} />
      </>}
    </div>}
  </PromotionSurface>;
}
