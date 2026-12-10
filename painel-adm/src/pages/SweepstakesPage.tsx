import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, Trophy } from 'lucide-react';
import { AppShell, PageHeader } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/shadcn/badge';
import { Button } from '@/components/ui/shadcn/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/shadcn/field';
import { Input } from '@/components/ui/shadcn/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/shadcn/select';
import { Dialog } from '@/components/ui/Dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/shadcn/table';
import { PaginationControls } from '@/components/registrations/PaginationControls';
import { useAuth } from '@/contexts/AuthContext';
import { usePageTitle } from '@/hooks/usePageTitle';
import { hasPermission } from '@/services/permissions';
import { api } from '@/services/api';
import type { Sweepstake, SweepstakeAdoptionInventory, SweepstakeFilters, SweepstakeState } from '@/types/sweepstakes';
import { editorError, entryStates, pageStates } from '@/components/sweepstakes/sweepstake-utils';

export function SweepstakesPage() {
  const { user } = useAuth();
  const scope = JSON.stringify([user?.id,[...(user?.permissions ?? [])].sort()]);
  return <SweepstakesContent key={scope} scope={scope} />;
}
function pageBadge(state: SweepstakeState): "default" | "secondary" | "outline" {
  if (state === "published") return "default";
  if (state === "archived") return "outline";
  return "secondary";
}
function entryBadge(state: Sweepstake["entriesState"]): "default" | "secondary" | "outline" {
  if (state === "open") return "default";
  if (state === "closed") return "outline";
  return "secondary";
}
function SweepstakesContent({scope}:{scope:string}) {
  usePageTitle('Sorteios');
  const {user} = useAuth();
  const allowed = hasPermission(user,'sweepstake.page.read');
  const [q,setQ] = useState('');
  const [state,setState] = useState<SweepstakeState | ''>('');
  const [filters,setFilters] = useState<SweepstakeFilters>({page:1,pageSize:20});
  const [adoption,setAdoption] = useState(false);
  const query = useQuery({queryKey:['sweepstakes',scope,filters],queryFn:({signal})=>api.listSweepstakes(filters,signal),enabled:allowed,gcTime:0,retry:false});
  function apply(event:FormEvent) {event.preventDefault();setFilters({page:1,pageSize:20,q:q.trim()||undefined,state:state||undefined});}
  return <AppShell><div className="mx-auto flex w-full max-w-[88rem] min-w-0 flex-col gap-5 sm:gap-6"><PageHeader eyebrow="Operação / Sorteios" title="Sorteios" description="Páginas, inscrições e operação de promoções autenticadas. Publicação e inscrições têm controles independentes." actions={hasPermission(user,'sweepstake.adopt') ? <Button variant="outline" onClick={()=>setAdoption(true)}>Adotar promoções existentes</Button> : undefined} />
    {!allowed ? <p role="alert">Acesso não autorizado para consultar sorteios.</p> : <>
    <section aria-label="Filtros de sorteios" className="flex min-w-0 flex-col gap-3 border-y border-border py-4">
        <form onSubmit={apply} className="flex min-w-0 flex-col gap-4" aria-label="Filtros de sorteios">
          <FieldGroup className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(16rem,1fr)_16rem_auto] xl:items-end">
            <Field><FieldLabel htmlFor="sweep-q">Buscar sorteio</FieldLabel><Input id="sweep-q" type="search" maxLength={200} value={q} onChange={e=>setQ(e.target.value)} placeholder="Nome ou título do sorteio" /></Field>
            <Field><FieldLabel htmlFor="sweep-state">Publicação</FieldLabel><Select value={state || "all"} onValueChange={value=>setState(value === "all" ? "" : value as SweepstakeState)}><SelectTrigger id="sweep-state"><SelectValue placeholder="Todas as situações" /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todas as situações</SelectItem>{Object.entries(pageStates).map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>
            {hasPermission(user,'sweepstake.page.edit') && <Button asChild className="w-full sm:w-auto xl:row-start-1 xl:col-start-3"><Link to="/sorteios/novo"><Plus data-icon="inline-start" />Novo sorteio</Link></Button>}
          </FieldGroup>
          <div className="flex flex-wrap gap-2"><Button type="submit">Aplicar filtros</Button><Button type="button" variant="outline" onClick={()=>{setQ('');setState('');setFilters({page:1,pageSize:20});}}>Limpar</Button><Button type="button" variant="ghost" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw data-icon="inline-start" className={query.isFetching ? "animate-spin" : undefined} />Atualizar</Button></div>
        </form>
    </section>
    {query.isPending ? <p role="status">Carregando sorteios...</p> : query.isError ? <div role="alert"><p>{editorError(query.error)}</p><Button variant="outline" onClick={()=>void query.refetch()}>Tentar novamente</Button></div> : query.data && <>
      {!query.data.enabled && <p role="status">Módulo desabilitado no servidor. Consultas históricas não autorizam novas inscrições ou apurações.</p>}
      <section aria-label="Sorteios cadastrados" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-lg font-semibold">Sorteios cadastrados</h2><p className="text-sm text-muted-foreground">{query.data.pagination.total} sorteio(s) encontrado(s). Campanhas e formulários legados ficam em <Link className="underline underline-offset-4" to="/campanhas">Campanhas</Link>.</p></div></div>
        {query.data.items.length ? <>
          <div className="hidden min-w-0 overflow-x-auto md:block"><Table aria-label="Sorteios" className="min-w-[760px]"><TableHeader><TableRow>{['Sorteio','Página','Inscrições','Versão','Operação'].map(label=><TableHead scope="col" key={label}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>{query.data.items.map(item=><TableRow key={item.id}><TableCell><div className="flex min-w-0 items-center gap-3"><span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted">{item.cover ? <img src={item.cover.url} alt={item.cover.altText} className="size-full object-cover" /> : <Trophy aria-hidden="true" className="size-5 text-muted-foreground" />}</span><span className="min-w-0"><span className="block break-words font-semibold">{item.draft.title}</span><span className="mt-1 block break-words text-xs text-muted-foreground">{item.draft.internalName}</span></span></div></TableCell><TableCell><Badge variant={pageBadge(item.state)}>{pageStates[item.state]}</Badge></TableCell><TableCell><Badge variant={entryBadge(item.entriesState)}>{entryStates[item.entriesState]}</Badge></TableCell><TableCell className="tabular-nums">v{item.version}</TableCell><TableCell><Button asChild variant="outline"><Link to={`/sorteios/${item.id}`}>Abrir sorteio</Link></Button></TableCell></TableRow>)}</TableBody></Table></div>
          <ul className="divide-y divide-border md:hidden" aria-label="Sorteios em lista móvel">{query.data.items.map(item=><li key={item.id} className="flex min-w-0 flex-col gap-3 border-t border-border py-4 first:pt-0"><div className="flex min-w-0 items-start gap-3"><span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted">{item.cover ? <img src={item.cover.url} alt={item.cover.altText} className="size-full object-cover" /> : <Trophy aria-hidden="true" className="size-5 text-muted-foreground" />}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 break-words font-semibold">{item.draft.title}</h3><Badge variant={pageBadge(item.state)} className="shrink-0">{pageStates[item.state]}</Badge></div><p className="mt-1 break-words text-sm text-muted-foreground">{item.draft.internalName}</p></div></div><div className="flex flex-wrap items-center gap-2"><Badge variant={entryBadge(item.entriesState)}>{entryStates[item.entriesState]}</Badge><span className="text-sm tabular-nums text-muted-foreground">v{item.version}</span></div><Button asChild variant="outline" className="w-full"><Link to={`/sorteios/${item.id}`}>Abrir sorteio</Link></Button></li>)}</ul>
        </> : <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">Nenhum sorteio encontrado. Ajuste os filtros ou crie um rascunho.</p>}
      </section>
      <PaginationControls pagination={query.data.pagination} onPageChange={page=>setFilters(current=>({...current,page}))} />
    </>}
    </>}{adoption && <Adoption scope={scope} onClose={()=>setAdoption(false)} onSaved={()=>{setAdoption(false);void query.refetch();}} />}
  </div></AppShell>;
}
function Adoption({scope,onClose,onSaved}:{scope:string;onClose:()=>void;onSaved:()=>void}) {
  const {user}=useAuth();
  const allowed=hasPermission(user,'sweepstake.adopt');
  const [mutating,setMutating]=useState(false);
  const query=useQuery({queryKey:['sweepstake-adoption',scope],queryFn:({signal})=>api.getSweepstakeAdoption(signal),enabled:allowed,gcTime:0,retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false});
  return <Dialog open title="Adotar promoções existentes" description="Simulação obrigatória. Mantém IDs, recibos e histórico; páginas adotadas ficam fora do ar e sem capa." onOpenChange={open=>{if(!open&&!mutating)onClose();}}>
    {!allowed ? <p role="alert">Acesso não autorizado.</p> : query.isPending ? <p role="status">Conferindo elegibilidade...</p> : query.isError ? <p role="alert">{editorError(query.error)}</p> : query.data && <AdoptionReview key={JSON.stringify(query.data)} snapshot={query.data} scope={scope} refreshing={query.isFetching||mutating} onBusy={setMutating} onRefresh={()=>void query.refetch()} onSaved={onSaved} />}
  </Dialog>;
}
const adoptionReasons:Record<string,string>={
  EDITORIAL_TITLE_TOO_LONG:'Nome ou título excede o limite editorial.',
  PRIZE_PRESENTATION_REQUIRES_REVIEW:'A apresentação do prêmio exige revisão do conteúdo existente.',
  LEGACY_FIELDS_REQUIRE_REVIEW:'Campos legados exigem revisão administrativa.',
  ACCEPTED_WINDOW_HAS_NO_END:'O período já aceito não possui data final.',
};
function AdoptionReview({snapshot,scope,refreshing,onBusy,onRefresh,onSaved}:{snapshot:SweepstakeAdoptionInventory;scope:string;refreshing:boolean;onBusy:(busy:boolean)=>void;onRefresh:()=>void;onSaved:()=>void}) {
  const queryClient=useQueryClient();
  const token=useRef(crypto.randomUUID());
  const [selected,setSelected]=useState<string[]>([]);
  const [confirmed,setConfirmed]=useState(false);
  const blockedIds=new Set(snapshot.blockedIds.map(entry=>entry.id));
  const eligibleIds=snapshot.eligibleIds.filter(id=>!blockedIds.has(id));
  const mutation=useMutation({gcTime:0,mutationFn:()=>{
    const state=queryClient.getQueryState<SweepstakeAdoptionInventory>(['sweepstake-adoption',scope]);
    if(state?.fetchStatus!=='idle'||state.status!=='success'||JSON.stringify(state.data)!==JSON.stringify(snapshot)||!confirmed||!selected.length||selected.length>100||selected.some(id=>!eligibleIds.includes(id))) throw new Error('Inventory requires review');
    return api.adoptSweepstakes(selected,snapshot.fingerprint,token.current);
  },onMutate:()=>onBusy(true),onSettled:()=>onBusy(false),onSuccess:onSaved});
  const busy=refreshing||mutation.isPending;
  return <div className="flex flex-col gap-4">
    <p>{eligibleIds.length} elegível(is), {snapshot.alreadyAdopted} já adotada(s), {snapshot.legacyCount} legada(s), {snapshot.blockedIds.length} bloqueada(s). Nenhuma escolha por nome ou tipo.</p>
    <Button variant="outline" disabled={busy} onClick={onRefresh}>Atualizar inventário</Button>
    {refreshing&&<p role="status">Atualizando inventário. A confirmação está bloqueada durante a consulta.</p>}
    <fieldset disabled={busy} className="flex max-h-64 flex-col gap-3 overflow-y-auto"><legend className="sr-only">Promoções elegíveis</legend>{eligibleIds.map(id=><label key={id} className="flex min-h-11 items-center gap-2 break-all text-sm"><input type="checkbox" checked={selected.includes(id)} onChange={e=>{setSelected(current=>e.target.checked?[...current,id]:current.filter(value=>value!==id));setConfirmed(false);token.current=crypto.randomUUID();}} />{id}</label>)}</fieldset>
    {!!snapshot.blockedIds.length&&<section aria-label="Promoções bloqueadas" className="flex flex-col gap-3 border-t border-genesis-border pt-4"><h3 className="font-semibold">Bloqueadas para adoção</h3><p className="text-sm text-genesis-muted">Solicite revisão administrativa das condições existentes. Não altere termos já aceitos nem recrie IDs para forçar a adoção. Após regularização autorizada, atualize o inventário e revise a seleção novamente.</p><ul className="flex max-h-64 flex-col gap-3 overflow-y-auto">{snapshot.blockedIds.map(entry=><li key={entry.id} className="break-words text-sm"><p className="break-all font-semibold">{entry.id}</p><ul>{entry.reasons.map(reason=><li key={reason}>{adoptionReasons[reason]??reason}</li>)}</ul></li>)}</ul></section>}
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)} />Confirmo adotar apenas os IDs selecionados, sem publicar ou abrir inscrições.</label>
    {mutation.isError&&<p role="alert">{editorError(mutation.error)}</p>}
    <Button disabled={busy||!confirmed||!selected.length||selected.length>100||mutation.isError} onClick={()=>{if(!busy)mutation.mutate();}}>Confirmar adoção</Button>
  </div>;
}
