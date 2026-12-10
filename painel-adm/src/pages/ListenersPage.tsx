import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { ListenerDetailDialog } from "@/components/listeners/ListenerDetailDialog";
import { listenerAccountLabels, listenerOriginLabels, listenerStatusLabel } from "@/components/listeners/listener-utils";
import { PaginationControls } from "@/components/registrations/PaginationControls";
import { RegistrationAreaNavigation } from "@/components/registrations/RegistrationAreaNavigation";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Field, FieldLabel } from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";
import { useAuth } from "@/contexts/AuthContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { formatDateTime, formatPhone } from "@/lib/formatters";
import { api } from "@/services/api";
import { hasPermission } from "@/services/permissions";
import type { ListenerAccountStatus, ListenerFilters, ListenerOrigin } from "@/types/listeners";

const emptyFilters = { q: "", origin: "" as ListenerOrigin | "", accountStatus: "" as ListenerAccountStatus | "" };
const firstPage: ListenerFilters = { page: 1, pageSize: 20 };

export function ListenersPage() {
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <ListenersContent key={actorScope} />;
}

function ListenersContent() {
  usePageTitle("Ouvintes");
  const { user } = useAuth();
  const canRead = hasPermission(user, "listener.read");
  const canReadPhone = hasPermission(user, "listener.phone.read");
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  const [filters, setFilters] = useState(emptyFilters);
  const [apiFilters, setApiFilters] = useState(firstPage);
  const [detailId, setDetailId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["listeners", actorScope, apiFilters],
    queryFn: ({ signal }) => api.listListeners(apiFilters, signal),
    enabled: canRead,
    gcTime: 0,
    retry: false,
  });

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const nextFilters: ListenerFilters = {
        ...firstPage,
        q: filters.q.trim() || undefined,
        origin: filters.origin || undefined,
        accountStatus: filters.accountStatus || undefined,
      };

      setApiFilters((current) =>
        current.page === nextFilters.page
          && current.q === nextFilters.q
          && current.origin === nextFilters.origin
          && current.accountStatus === nextFilters.accountStatus
          ? current
          : nextFilters,
      );
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [filters]);

  if (!canRead) return <AppShell><p role="alert">Acesso não autorizado. Seu perfil não possui permissão para consultar ouvintes.</p></AppShell>;

  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1500px] flex-col gap-6">
        <PageHeader eyebrow="Relacionamento" title="Cadastros" description="Perfis de ouvintes e submissões de formulários legados ficam em consultas próprias." actions={<Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw aria-hidden="true" data-icon="inline-start" className={query.isFetching ? "animate-spin" : undefined} />Atualizar</Button>} />
        <RegistrationAreaNavigation />
        <div className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div><h2 className="text-lg font-semibold">Perfis de ouvintes</h2><p className="mt-1 text-sm text-muted-foreground">Contas verificadas e perfis antigos sem conta mantêm seus próprios registros.</p></div>
          {query.data && !query.isError && <p className="text-sm text-muted-foreground">{query.data.pagination.total} {query.data.pagination.total === 1 ? "perfil neste filtro" : "perfis neste filtro"}</p>}
        </div>
        <section aria-label="Filtros de ouvintes" className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field className="gap-2"><FieldLabel htmlFor="listener-q">Buscar ouvinte</FieldLabel><Input id="listener-q" type="search" placeholder="Nome, cidade ou bairro" value={filters.q} onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))} className="min-h-11 text-base" /></Field>
          <Field className="gap-2"><FieldLabel htmlFor="listener-origin">Origem do perfil</FieldLabel><Select value={filters.origin || "all"} onValueChange={(value) => setFilters((current) => ({ ...current, origin: value === "all" ? "" : value as typeof current.origin }))}><SelectTrigger id="listener-origin" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todas as origens</SelectItem>{Object.entries(listenerOriginLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>
          <Field className="gap-2"><FieldLabel htmlFor="listener-account">Tipo de registro</FieldLabel><Select value={filters.accountStatus || "all"} onValueChange={(value) => setFilters((current) => ({ ...current, accountStatus: value === "all" ? "" : value as typeof current.accountStatus }))}><SelectTrigger id="listener-account" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todos os perfis</SelectItem>{Object.entries(listenerAccountLabels).filter(([value]) => value !== "pending").map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>
        </section>
        <div className="flex flex-col gap-1">
          <p className="text-xs leading-relaxed text-muted-foreground">Submissões de campanhas e participações anônimas não são convertidas em perfis. Contas pendentes ainda não possuem perfil e só aparecem após a confirmação do e-mail. O acesso a contatos exige permissão própria.</p>
          <p className="text-xs leading-relaxed text-muted-foreground">Conta verificada não significa inscrição em promoção. Votos anônimos permanecem anônimos, sem união ou reidentificação.</p>
          {hasPermission(user, "participation.read") && <Link className="w-fit text-sm font-semibold text-primary underline" to="/enquetes/gestao">Consultar mensagens no workspace de enquetes</Link>}
        </div>

        <section aria-label="Lista de ouvintes" aria-busy={query.isFetching} className="min-w-0">
          {query.isPending ? <p role="status" className="p-10 text-center text-sm text-muted-foreground">Carregando ouvintes...</p> : query.isError ? (
            <div role="alert" className="space-y-3 p-5 text-sm text-destructive"><p>Não foi possível carregar os ouvintes. Confira sua permissão e tente novamente.</p><Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>Tentar novamente</Button></div>
          ) : query.data?.data.length ? (
            <>
              <ul aria-label="Perfis de ouvintes em lista móvel" className="divide-y divide-border md:hidden">
                {query.data.data.map((item) => (
                  <li key={item.id} className="flex min-w-0 flex-col gap-2 py-4 first:pt-0">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words font-medium">{item.name}</h3>
                        <p className="mt-1 break-words text-sm text-muted-foreground">{item.city || "Cidade não informada"} · {item.neighborhood || "Bairro não informado"}</p>
                      </div>
                      <Badge variant={item.accountStatus === "verified" ? "default" : item.accountStatus === "pending" ? "secondary" : "outline"} className="shrink-0">{listenerAccountLabels[item.accountStatus] ?? item.accountStatus}</Badge>
                    </div>
                    <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <span>{listenerOriginLabels[item.origin] ?? item.origin}</span>
                      <span>{listenerStatusLabel(item.status)}</span>
                      <span>{formatDateTime(item.createdAt)}</span>
                    </p>
                    {canReadPhone && <p className="break-words text-sm text-muted-foreground">{item.email || "E-mail não informado ou restrito"} · {item.phone ? formatPhone(item.phone) : "Telefone não informado"}</p>}
                    <p className="text-xs text-muted-foreground">{item.participationsCount} participação(ões) vinculada(s). Inscrições avulsas de campanhas permanecem no histórico da submissão.</p>
                    <Button variant="outline" className="min-h-11 w-full" aria-label={`Ver perfil de ${item.name}`} onClick={() => setDetailId(item.id)}>Ver perfil</Button>
                  </li>
                ))}
              </ul>

              <div className="hidden min-w-0 overflow-x-auto md:block" role="region" aria-label="Tabela de perfis de ouvintes" tabIndex={0}>
                <Table aria-label="Ouvintes" className="min-w-[820px] [&_td]:px-4 [&_td]:py-4 [&_th]:px-4">
                  <TableHeader><TableRow><TableHead scope="col">Nome</TableHead><TableHead scope="col">Localidade</TableHead><TableHead scope="col">Origem</TableHead><TableHead scope="col">Conta</TableHead><TableHead scope="col">Situação</TableHead>{canReadPhone && <TableHead scope="col">Telefone</TableHead>}<TableHead scope="col">Cadastro</TableHead><TableHead scope="col">Participações vinculadas</TableHead><TableHead scope="col"><span className="sr-only">Detalhes</span></TableHead></TableRow></TableHeader>
                  <TableBody>{query.data.data.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="min-w-48 max-w-xs break-words"><p className="font-semibold">{item.name}</p><p className="mt-1 text-xs text-muted-foreground">{canReadPhone ? item.email || "E-mail não informado ou restrito" : "Contato restrito"}</p></TableCell>
                      <TableCell className="min-w-36 max-w-52 break-words"><p>{item.city || "Cidade não informada"}</p><p className="mt-1 text-xs text-muted-foreground">{item.neighborhood || "Bairro não informado"}</p></TableCell>
                      <TableCell>{listenerOriginLabels[item.origin] ?? item.origin}</TableCell>
                      <TableCell><Badge variant={item.accountStatus === "verified" ? "default" : item.accountStatus === "pending" ? "secondary" : "outline"}>{listenerAccountLabels[item.accountStatus] ?? item.accountStatus}</Badge></TableCell>
                      <TableCell>{listenerStatusLabel(item.status)}</TableCell>
                      {canReadPhone && <TableCell className="whitespace-nowrap">{item.phone ? formatPhone(item.phone) : "Não informado ou restrito"}</TableCell>}
                      <TableCell className="whitespace-nowrap">{formatDateTime(item.createdAt)}</TableCell>
                      <TableCell>{item.participationsCount}</TableCell>
                      <TableCell><Button variant="outline" className="min-h-11" size="sm" aria-label={`Ver perfil de ${item.name}`} onClick={() => setDetailId(item.id)}>Ver perfil</Button></TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table>
              </div>
            </>
          ) : <p className="border-y border-border py-8 text-center text-sm text-muted-foreground">Nenhum ouvinte encontrado. Ajuste os filtros.</p>}
        </section>
        {query.data && !query.isError && <PaginationControls pagination={query.data.pagination} onPageChange={(page) => setApiFilters((current) => ({ ...current, page }))} />}
      </div>
      {detailId && <ListenerDetailDialog key={`${actorScope}:${detailId}`} listenerId={detailId} actorScope={actorScope} canReadPhone={canReadPhone} onClose={() => setDetailId(null)} />}
    </AppShell>
  );
}
