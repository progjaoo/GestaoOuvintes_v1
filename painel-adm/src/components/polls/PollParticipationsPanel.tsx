import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ChevronRight, RefreshCw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/services/api";
import { hasPermission } from "@/services/permissions";
import { isParticipationAccessError } from "@/components/participations/participation-utils";
const formatInstant = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));
import { Button } from "@/components/ui/shadcn/button";
import { Field, FieldLabel } from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import { Select } from "@/components/ui/Select";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/shadcn/empty";

type Message = { id: string; displayName: string | null; neighborhood: string | null; message: string; receivedAt: string };
type MessagePage = { items: Message[]; nextCursor: string | null };
type Order = "newest" | "oldest";
type Position = { scrollTop: number; windowY: number; anchorId?: string; anchorTop?: number };
type Restore = { position: Position; kind: "refresh" | "row"; id?: string; ready: boolean };
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

type PanelProps = { pollId: string; embedded?: boolean; refreshRequest?: number; onCountChange?: (loaded:number,hasMore:boolean)=>void; onReadingChange?: (reading:boolean)=>void };
export function PollParticipationsPanel({ pollId, ...controls }: PanelProps) {
  const { user } = useAuth();
  if (!user || !hasPermission(user, "participation.read")) return null;
  const actorScope = JSON.stringify([user.id, [...(user.permissions ?? [])].sort()]);
  return <PanelScope key={`${actorScope}:${pollId}`} pollId={pollId} actorScope={actorScope} {...controls} />;
}

function PanelScope({ pollId, actorScope, ...controls }: PanelProps & { actorScope: string }) {
  const [order, setOrder] = useState<Order>("newest");
  return <Messages key={order} pollId={pollId} actorScope={actorScope} order={order} onOrder={setOrder} {...controls} />;
}

function Messages({ pollId, actorScope, order, onOrder, embedded=false, refreshRequest=0, onCountChange, onReadingChange }: PanelProps & { actorScope:string; order: Order; onOrder: (order:Order)=>void }) {
  const client = useQueryClient();
  const id = useId();
  const key = useMemo(() => ["poll-private", actorScope, pollId, "messages", order] as const, [actorScope, pollId, order]);
  const scope = useMemo(() => key.slice(0, 4), [key]);
  const [denied, setDenied] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [, renderRestoration] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const reader = useRef<HTMLElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const listPosition = useRef<Position>({ scrollTop: 0, windowY: 0 });
  const restore = useRef<Restore | null>(null);
  const focusReader = useRef(false);
  const mounted = useRef(true);
  const operationPending = useRef(false);
  const query = useInfiniteQuery({
    queryKey: key,
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }): Promise<MessagePage> => {
      try {
        const page = await api.listParticipations({ pollId, order, after: pageParam || undefined }, signal);
        if (signal.aborted) throw new Error("Consulta cancelada.");
        // Project before caching: legacy notes, states, contacts and other poll records never enter this query.
        return { items: page.items.filter((item) => item.pollId === pollId).map((item) => ({ id: item.id, displayName: item.displayName, neighborhood: item.neighborhood ?? null, message: item.message, receivedAt: item.receivedAt })), nextCursor: page.nextCursor };
      } catch (error) {
        if (!signal.aborted && isParticipationAccessError(error)) {
          setDenied(true);
          void client.cancelQueries({ queryKey: scope });
          client.removeQueries({ queryKey: scope });
        }
        throw new Error("Não foi possível carregar as participações.");
      }
    },
    getNextPageParam: (last, _pages, _lastParam, pageParams) => last.nextCursor && !pageParams.includes(last.nextCursor) ? last.nextCursor : undefined,
    enabled: !denied,
    gcTime: 0,
    retry: false,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      restore.current = null;
      void client.cancelQueries({ queryKey: key, exact: true });
      client.removeQueries({ queryKey: key, exact: true });
    };
  }, [client, key]);

  const messages = useMemo(() => {
    const unique = new Map<string, Message>();
    for (const page of query.data?.pages ?? []) for (const item of page.items) if (!unique.has(item.id)) unique.set(item.id, item);
    return [...unique.values()];
  }, [query.data]);
  const term = normalize(search.trim());
  const filtered = messages.filter((item) => normalize(`${item.displayName || "Participação anônima"} ${item.neighborhood || ""} ${item.message}`).includes(term));
  const selectedIndex = filtered.findIndex((item) => item.id === selectedId);
  const selected = filtered[selectedIndex];
  const repeatedCursor = Boolean(query.data?.pages.at(-1)?.nextCursor && query.data.pageParams.includes(query.data.pages.at(-1)!.nextCursor!));

  function capturePosition(): Position {
    const container = body.current;
    if (!container) return { scrollTop: 0, windowY: window.scrollY };
    const top = Math.max(0, container.getBoundingClientRect().top);
    const anchor = [...rows.current.entries()].find(([, element]) => element.getBoundingClientRect().bottom > top);
    return { scrollTop: container.scrollTop, windowY: window.scrollY, ...(anchor ? { anchorId: anchor[0], anchorTop: anchor[1].getBoundingClientRect().top } : {}) };
  }
  useLayoutEffect(() => {
    if (focusReader.current && reader.current) {
      focusReader.current = false;
      if (body.current) body.current.scrollTop = 0;
      reader.current.focus({ preventScroll: true });
      reader.current.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
    const pending = restore.current;
    if (!pending?.ready || query.isFetching || denied || !body.current) return;
    restore.current = null;
    body.current.scrollTop = pending.position.scrollTop;
    window.scrollTo({ top: pending.position.windowY, behavior: "instant" });
    const anchor = pending.position.anchorId && rows.current.get(pending.position.anchorId);
    if (anchor && pending.position.anchorTop !== undefined) {
      const delta = anchor.getBoundingClientRect().top - pending.position.anchorTop;
      if (body.current.scrollHeight > body.current.clientHeight) body.current.scrollTop += delta;
      else if (delta) window.scrollTo({ top: pending.position.windowY + delta, behavior: "instant" });
    }
    if (pending.kind === "row" && pending.id) {
      const row = rows.current.get(pending.id);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  });
  function openMessage(messageId: string) {
    listPosition.current = capturePosition();
    focusReader.current = true;
    setSelectedId(messageId);
  }
  function back() {
    restore.current = { position: listPosition.current, kind: "row", id: selectedId ?? undefined, ready: true };
    setSelectedId(null);
  }
  function step(index: number) {
    if (!filtered[index]) return;
    focusReader.current = true;
    setSelectedId(filtered[index].id);
  }
  const fetchManually = useCallback(async (nextPage: boolean) => {
    if (query.isFetching || operationPending.current || denied) return;
    operationPending.current = true;
    restore.current = { position: capturePosition(), kind: "refresh", ready: false };
    try { if (nextPage) await query.fetchNextPage(); else await query.refetch(); }
    finally {
      operationPending.current = false;
      if (mounted.current && restore.current) { restore.current.ready = true; renderRestoration((value) => value + 1); }
    }
  }, [query, denied]);
  const lastRefresh = useRef(refreshRequest);
  useEffect(()=>{if(lastRefresh.current!==refreshRequest){lastRefresh.current=refreshRequest;void fetchManually(false);}},[refreshRequest,fetchManually]);
  useEffect(()=>{onCountChange?.(messages.length,!!query.hasNextPage);},[messages.length,query.hasNextPage,onCountChange]);
  useEffect(()=>{onReadingChange?.(!!selectedId);},[selectedId,onReadingChange]);
  const loadMore = query.hasNextPage && <Button type="button" variant="outline" className="min-h-11 self-start whitespace-normal" disabled={query.isFetching} onClick={() => void fetchManually(true)}>{query.isFetchingNextPage ? "Carregando participações…" : "Carregar mais participações"}</Button>;
  if (denied) return <section aria-label="Participações privadas" className="flex min-h-0 flex-1 flex-col"><p role="alert">Acesso às participações indisponível. Reabra a enquete após conferir sua sessão e permissão.</p></section>;
  return <section aria-label="Participações privadas" className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
    <div className="poll-participation-toolbar flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-semibold">Participações privadas {embedded && <span className="font-normal text-muted-foreground">({messages.length}{query.hasNextPage?"+":""})</span>}</h2>{embedded ? <Field className="w-auto min-w-0 gap-1.5"><FieldLabel className="sr-only" htmlFor={`${id}-order`}>Ordem das participações</FieldLabel><Select id={`${id}-order`} name="participation-order" className="min-h-11" value={order} onChange={event=>onOrder(event.target.value as Order)}><option value="newest">Mais recentes</option><option value="oldest">Mais antigas</option></Select></Field> : <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="Atualizar participações" title="Atualizar participações" disabled={query.isFetching} onClick={() => void fetchManually(false)}><RefreshCw aria-hidden="true" /></Button>}</div>
    <div className="flex items-start gap-3">
      {!selectedId && <Field className="min-w-0 flex-1 gap-1.5"><FieldLabel className="sr-only" htmlFor={`${id}-search`}>Buscar nas participações carregadas</FieldLabel><Input id={`${id}-search`} type="search" name="loaded-participations-search" placeholder="Nome, bairro ou mensagem…" autoComplete="off" className="min-h-11" value={search} onChange={(event) => setSearch(event.target.value)} /></Field>}
      {!embedded && <Field className="w-40 min-w-0 shrink-0 gap-1.5"><FieldLabel className="sr-only" htmlFor={`${id}-order`}>Ordem das participações</FieldLabel><Select id={`${id}-order`} name="participation-order" className="min-h-11" value={order} onChange={(event) => onOrder(event.target.value as Order)}><option value="newest">Mais recentes</option><option value="oldest">Mais antigas</option></Select></Field>}
    </div>
    {!selectedId && <p className={embedded && !query.hasNextPage ? "sr-only" : "text-xs text-muted-foreground"}>Busca somente nos {messages.length} registros carregados.</p>}
    <p className="text-xs text-muted-foreground">Privadas para a equipe, sem aprovação. Horários em Brasília.</p>
    <div ref={body} className="poll-participations-scroll min-h-0 min-w-0 flex-1" aria-busy={query.isFetching}>
      {query.isPending ? <p role="status">Carregando participações…</p> : query.isError && (!query.data || !messages.length) ? <div role="alert" className="flex flex-col gap-3"><p>Não foi possível carregar as participações. Confira a conexão e tente novamente.</p><Button type="button" variant="outline" className="min-h-11" onClick={() => void fetchManually(false)}>Tentar novamente</Button></div> : <>
        {query.isError && <p role="alert" className="mb-4 text-sm">Não foi possível atualizar ou carregar mais. Os registros já carregados foram mantidos; tente a operação novamente.</p>}
        {selectedId ? selected ? <section ref={reader} tabIndex={-1} aria-labelledby={`${id}-reader-title`} className="flex flex-col gap-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3"><Button type="button" variant="ghost" className="min-h-11 whitespace-normal" onClick={back}><ArrowLeft aria-hidden="true" />Voltar às participações</Button><div className="flex items-center gap-2"><span className="text-xs tabular-nums text-muted-foreground">{selectedIndex + 1} de {filtered.length} carregadas</span><Button type="button" variant="outline" size="icon" className="h-11 min-w-11" aria-label="Participação anterior" disabled={selectedIndex <= 0} onClick={() => step(selectedIndex - 1)}><ArrowLeft aria-hidden="true" /></Button><Button type="button" variant="outline" size="icon" className="h-11 min-w-11" aria-label="Próxima participação" disabled={selectedIndex >= filtered.length - 1} onClick={() => step(selectedIndex + 1)}><ArrowRight aria-hidden="true" /></Button></div></div>
          <div><h3 id={`${id}-reader-title`} className="break-words text-lg font-semibold">{selected.displayName || "Participação anônima"}</h3>{selected.neighborhood && <p className="mt-1 break-words text-sm text-muted-foreground">{selected.neighborhood}</p>}<time className="text-xs text-muted-foreground" dateTime={selected.receivedAt}>{formatInstant(selected.receivedAt)}</time></div>
          <p className="max-w-[70ch] whitespace-pre-wrap break-words text-lg leading-relaxed [overflow-wrap:anywhere]">{selected.message}</p><p className="border-t border-border pt-4 text-xs text-muted-foreground">Mensagem privada da enquete. A equipe decide o que lê no ar.</p>{loadMore}
        </section> : <Empty><EmptyHeader><EmptyTitle>Participação não disponível nos registros carregados</EmptyTitle><EmptyDescription>A lista pode ter mudado após a atualização. Nenhuma mensagem anterior foi mantida aqui.</EmptyDescription></EmptyHeader><Button type="button" variant="outline" className="min-h-11" onClick={back}>Voltar às participações</Button></Empty> : filtered.length ? <><ol className="divide-y divide-border" aria-label="Participações carregadas">{filtered.map((item) => <li key={item.id}><button ref={(element) => { if (element) rows.current.set(item.id, element); else rows.current.delete(item.id); }} type="button" data-message-id={item.id} aria-label={`Abrir participação de ${item.displayName || "participante anônimo"}, ${formatInstant(item.receivedAt)}`} className="flex min-h-11 w-full min-w-0 items-center gap-3 py-5 text-left hover:bg-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => openMessage(item.id)}><span className="min-w-0 flex-1"><span className="flex flex-wrap justify-between gap-2"><strong className="break-words">{item.displayName || "Participação anônima"}</strong><time className="text-xs text-muted-foreground" dateTime={item.receivedAt}>{formatInstant(item.receivedAt)}</time></span>{item.neighborhood && <span className="mt-1 block break-words text-xs text-muted-foreground">{item.neighborhood}</span>}<span className="mt-2 line-clamp-2 whitespace-pre-wrap break-words text-sm leading-relaxed [overflow-wrap:anywhere]">{item.message}</span><span className="mt-2 block text-xs font-semibold text-primary">Abrir participação</span></span><ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" /></button></li>)}</ol><div className="mt-4">{loadMore}</div></> : <Empty><EmptyHeader><EmptyTitle>{search.trim() ? "Nenhuma participação corresponde à busca nos registros carregados" : "Nenhuma participação carregada"}</EmptyTitle><EmptyDescription>{search.trim() ? "Tente outro nome, bairro ou trecho. A busca não consulta mensagens ainda não carregadas." : "As participações autorizadas desta enquete aparecerão aqui."}</EmptyDescription></EmptyHeader>{search && <Button type="button" variant="outline" className="min-h-11" onClick={() => setSearch("")}>Limpar busca</Button>}{loadMore}</Empty>}
        {repeatedCursor && <p role="alert" className="mt-4 text-sm">A paginação retornou um cursor repetido. Atualize a consulta antes de continuar.</p>}
      </>}
    </div>
  </section>;
}
