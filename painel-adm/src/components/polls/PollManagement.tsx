import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ListFilter } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/shadcn/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/shadcn/card";
import { Input } from "@/components/ui/shadcn/input";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem } from "@/components/ui/shadcn/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/shadcn/field";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/shadcn/empty";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { api } from "@/services/api";
import { usePageTitle } from "@/hooks/usePageTitle";
import { cn } from "@/lib/utils";
import type { PollState } from "@/types/polls";
import { PollAreaNavigation } from "./PollAreaNavigation";
import { PollActions } from "./PollActions";
import { PollError, PollLoading } from "./PollFeedback";
import { usePollPrograms } from "./usePollPrograms";
import { clearParticipationCache } from "@/components/participations/participation-utils";
import { pollStates } from "./poll-utils";
import { PollWorkspace } from "./PollWorkspace";
import { pollEdition, pollStateLabel } from "./poll-operations-utils";
import "./poll-management.css";

export function PollManagement() {
  const { user } = useAuth();
  usePageTitle("Gestão de enquetes");
  if (!user || !hasPermission(user, "poll.read")) return null;
  const capabilities = ["poll.read", "poll.results.read", "participation.read"].map(p => hasPermission(user, p)).join(":");
  return <AppShell><Management key={`${user.id}:${capabilities}`} actorId={user.id} /></AppShell>;
}
function Management({ actorId }: { actorId: string }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const programId = params.get("programId") ?? "";
  const state = params.get("state") ?? "";
  const edition = params.get("edition") ?? "";
  const q = params.get("q") ?? "";
  const [searchState, setSearchState] = useState({ source: q, value: q });
  const searchDraft = searchState.source === q ? searchState.value : q;
  const selectedParam = params.get("pollId");
  const stage = selectedParam ? "workspace" : "library";
  const [showDate, setShowDate] = useState(!!edition);
  const selectedRef = useRef<HTMLButtonElement | null>(null);
  const pagePosition = useRef(0);
  const scope = ["polls", "operations-list", actorId];
  useEffect(() => () => clearParticipationCache(client, ["polls", "operations-list", actorId]), [client, actorId]);
  const serializedParams = params.toString();
  useEffect(() => {
    if (searchDraft.trim() === q) return;
    const timer = setTimeout(() => {
      const next = new URLSearchParams(serializedParams);
      next.delete("after");
      if (selectedParam) next.set("pollId", selectedParam);
      else next.delete("pollId");
      if (searchDraft.trim()) next.set("q", searchDraft.trim());
      else next.delete("q");
      setParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft, q, serializedParams, selectedParam, setParams]);
  const programs = usePollPrograms();
  const query = useInfiniteQuery({
    queryKey: [...scope, programId, state, edition, q],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => api.listPolls({ programId: programId || undefined, state: state || undefined, edition: edition || undefined, q: q || undefined, after: pageParam || undefined }, signal),
    getNextPageParam: (page, _pages, _lastParam, allParams) => {
      const next = page.nextCursor ?? undefined;
      return next && !allParams.includes(next) ? next : undefined;
    },
    gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchInterval: false,
  });
  const items = useMemo(() => [...new Map(query.data?.pages.flatMap(p => p.items).map(p => [p.id, p]) ?? []).values()].sort((a, b) => a.editionStartsAt.localeCompare(b.editionStartsAt) || a.id.localeCompare(b.id)), [query.data]);
  const selectedId = selectedParam ?? items[0]?.id ?? "";
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params); next.delete("after");
    if (selectedId) next.set("pollId", selectedId);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }
  function search(event: FormEvent<HTMLFormElement>) { event.preventDefault(); filter("q", String(new FormData(event.currentTarget).get("q") ?? "").trim()); }
  function selectPoll(id: string) {
    pagePosition.current = window.scrollY;
    const next = new URLSearchParams(params); next.set("pollId", id); setParams(next, { replace: true });
  }
  function backToLibrary() {
    const next = new URLSearchParams(params);
    next.delete("pollId");
    setParams(next, { replace: true });
    requestAnimationFrame(() => { window.scrollTo({ top: pagePosition.current, behavior: "instant" }); selectedRef.current?.focus({ preventScroll: true }); });
  }
  const canPrograms = hasPermission(user, "program.read");
  const programSelectValue = programId || (programs.isPending ? "loading" : programs.isError ? "error" : "all");
  const programPlaceholder = programs.isPending ? "Carregando…" : programs.isError ? "Indisponível" : programId ? "Programa selecionado" : "Todos";
  const canCalendar = ["calendar_integration.read", "calendar_integration.manage", "calendar_integration.sync"].some(p => hasPermission(user, p));
  return <div className="poll-management mx-auto flex w-full min-w-0 max-w-[88rem] flex-col gap-5">
    <header className="poll-management-header flex flex-wrap items-center justify-between gap-4">
      <div className="poll-management-intro"><h1 className="text-2xl font-semibold tracking-tight text-pretty sm:text-3xl">Enquetes</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Agenda de pautas e acompanhamento de votação e participações em uma única área.</p></div>
      <div className="poll-management-actions">
        <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" className="min-h-11" aria-label="Gerenciar enquetes"><span className="hidden sm:inline">Gerenciar enquetes</span><span className="sm:hidden">Gerenciar</span></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuGroup>{hasPermission(user,"poll.manage") && <DropdownMenuItem asChild><Link to="/enquetes/nova">Nova enquete</Link></DropdownMenuItem>}{selectedId && <DropdownMenuItem asChild><Link to={`/enquetes/${selectedId}`}>Abrir cadastro da enquete</Link></DropdownMenuItem>}{canCalendar && <DropdownMenuItem asChild><Link to="/enquetes/integracao"><CalendarDays aria-hidden="true" />Agenda Google</Link></DropdownMenuItem>}<DropdownMenuItem onSelect={()=>setShowDate(value=>!value)}>Filtrar por data da edição</DropdownMenuItem></DropdownMenuGroup></DropdownMenuContent></DropdownMenu>
      </div>
    </header>
    <PollAreaNavigation />
    <div className="poll-management-layout" data-stage={stage}>
      <Card className="poll-management-card poll-library-card shadow-none">
      <section className="poll-library-panel" aria-labelledby="poll-library-heading">
        <CardHeader className="poll-library-heading p-4 pb-3 sm:p-5 sm:pb-3">
          <div className="flex items-center justify-between gap-2"><CardTitle id="poll-library-heading" role="heading" aria-level={2}>Todas as enquetes</CardTitle><span className="text-xs tabular-nums text-muted-foreground">{items.length}{query.hasNextPage ? "+" : ""}</span></div>
        </CardHeader>
        <form onSubmit={search} className="poll-library-filters border-b border-border px-4 pb-4 sm:px-5 sm:pb-5" aria-label="Filtros de enquetes">
          <FieldGroup className="gap-3">
            <Field className="gap-1.5"><FieldLabel htmlFor="poll-query-filter">Buscar enquete</FieldLabel><Input id="poll-query-filter" name="q" type="search" autoComplete="off" maxLength={200} placeholder="Pergunta ou programa…" value={searchDraft} onChange={event=>setSearchState({ source: q, value: event.target.value })} className="min-h-11" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field className="min-w-0 gap-1.5"><FieldLabel htmlFor="poll-program-filter">Programa</FieldLabel>{canPrograms ? <Select value={programSelectValue} disabled={programs.isPending || programs.isError} onValueChange={value => filter("programId", value === "all" ? "" : value)}><SelectTrigger id="poll-program-filter" className="min-h-11 min-w-0"><SelectValue placeholder={programPlaceholder} /></SelectTrigger><SelectContent><SelectGroup>{programs.isPending && <SelectItem value="loading">Carregando…</SelectItem>}{programs.isError && <SelectItem value="error">Indisponível</SelectItem>}<SelectItem value="all">Todos</SelectItem>{programId && !programs.data?.some(p => p.id === programId) && <SelectItem value={programId}>Programa selecionado</SelectItem>}{programs.data?.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectGroup></SelectContent></Select> : <Input id="poll-program-filter" name="programId" autoComplete="off" value={programId} placeholder="ID do programa…" className="min-h-11 min-w-0" onChange={e => filter("programId", e.target.value)} />}</Field>
              <Field className="min-w-0 gap-1.5"><FieldLabel htmlFor="poll-state-filter">Situação</FieldLabel><Select value={state || "all"} onValueChange={value => filter("state", value === "all" ? "" : value)}><SelectTrigger id="poll-state-filter" className="min-h-11 min-w-0"><SelectValue placeholder="Todas" /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todas</SelectItem>{Object.keys(pollStates).map(s => <SelectItem key={s} value={s}>{pollStateLabel(s as PollState)}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>
            </div>
            {canPrograms && programs.isError && <p role="status" className="text-xs text-destructive">Não foi possível carregar os programas. <button type="button" className="min-h-11 underline" onClick={() => void programs.refetch()}>Tentar novamente</button></p>}
            {showDate && <div><Field className="gap-1.5"><FieldLabel htmlFor="poll-edition-filter">Data da edição (Brasília)</FieldLabel><Input id="poll-edition-filter" name="edition" type="date" className="min-h-11" value={edition} onChange={e => filter("edition", e.target.value)} /></Field></div>}
          </FieldGroup>
        </form>
        <div className="poll-library-scroll">
          {query.isPending ? <div className="p-5"><PollLoading /></div> : query.isError ? <div className="p-5"><PollError error={query.error} /><Button className="mt-3 min-h-11" variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button></div> : !items.length ? <Empty><EmptyHeader><EmptyTitle>Nenhuma enquete encontrada</EmptyTitle><EmptyDescription>Altere a busca ou os filtros para encontrar outra edição.</EmptyDescription></EmptyHeader><Button variant="outline" className="min-h-11" onClick={() => { const next = new URLSearchParams(); if(selectedId) next.set("pollId", selectedId); setSearchState({ source: q, value: "" }); setParams(next, {replace:true}); }}>Limpar filtros</Button></Empty> : <ol aria-label="Lista de enquetes" className="divide-y divide-border">{items.map(poll => <li key={poll.id} style={{ contentVisibility: "auto", containIntrinsicSize: "100px" }} className={cn("relative", selectedId === poll.id && "bg-primary/5")}>
            <button type="button" ref={selectedId === poll.id ? selectedRef : undefined} className={cn("poll-library-row", selectedId === poll.id && "is-selected")} aria-pressed={selectedId === poll.id} aria-controls="selected-poll-panel" onClick={() => selectPoll(poll.id)}>
              <span className="block text-xs text-muted-foreground">{poll.programName} · <time dateTime={poll.editionStartsAt}>{pollEdition(poll.editionStartsAt)}</time></span>
              <strong className="mt-1 block break-words text-sm font-medium leading-snug">{poll.question}</strong><span className="flex flex-wrap items-center gap-2 pr-10 text-xs text-muted-foreground"><span className="font-medium text-foreground">{pollStateLabel(poll.state)}</span><span>{poll.mode === "message" ? "Por mensagem" : `${poll.totalVotes.toLocaleString("pt-BR")} votos`}</span></span>
            </button>
            <div className="absolute bottom-3 right-3"><PollActions poll={poll} /></div>
          </li>)}</ol>}
          {query.hasNextPage && !query.isError && <div className="p-4"><Button variant="outline" className="min-h-11 w-full" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais enquetes"}</Button></div>}
        </div>
      </section>
      </Card>
      <Card className="poll-management-card poll-detail-card shadow-none">
        <section id="selected-poll-panel" className="poll-selected-panel" aria-label="Resultados e participações">
          <CardHeader className="poll-detail-heading p-4 sm:p-5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-2"><ListFilter aria-hidden="true" className="size-4 shrink-0 text-primary" /><CardTitle role="heading" aria-level={2}>Resultados e participações</CardTitle></div>{selectedId && <Button variant="outline" className="min-h-11 shrink-0" asChild><Link to={`/enquetes/${encodeURIComponent(selectedId)}/resultados`}>Abrir detalhe</Link></Button>}</div>
          </CardHeader>
          <CardContent className="poll-detail-content !p-0">
            {selectedId ? <PollWorkspace key={selectedId} id={selectedId} onBack={backToLibrary} active={stage === "workspace"} /> : <Empty><EmptyHeader><EmptyTitle>Selecione uma enquete</EmptyTitle><EmptyDescription>Os votos e as participações da edição aparecerão aqui.</EmptyDescription></EmptyHeader></Empty>}
          </CardContent>
        </section>
      </Card>
    </div>
  </div>;
}
