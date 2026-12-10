import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell, PageHeader } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/shadcn/badge';
import { Button } from '@/components/ui/shadcn/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/shadcn/tabs';
import { Dialog } from '@/components/ui/Dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/shadcn/table';
import { PromotionEntriesPanel } from '@/components/campaigns/PromotionEntriesDialog';
import { PromotionDrawPanel } from '@/components/campaigns/PromotionDrawDialog';
import { PromotionPrizesPanel } from '@/components/prizes/PromotionPrizesDialog';
import { SweepstakeEditor } from '@/components/sweepstakes/SweepstakeEditor';
import { editorError, entryStates, pageStates, isAccessError } from '@/components/sweepstakes/sweepstake-utils';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/services/permissions';
import { api, ApiError } from '@/services/api';
import type { Sweepstake, SweepstakeCommand } from '@/types/sweepstakes';
import { usePageTitle } from '@/hooks/usePageTitle';
const commandLabels: Record<SweepstakeCommand,string>={publish:'Publicar página',unpublish:'Retirar página do ar',archive:'Arquivar sorteio',open:'Abrir inscrições',pause:'Pausar inscrições',close:'Encerrar inscrições'};
function pageBadge(state:Sweepstake['state']):'default'|'secondary'|'outline'{if(state==='published')return'default';if(state==='archived'||state==='unpublished')return'outline';return'secondary';}
function entriesBadge(state:Sweepstake['entriesState']):'default'|'secondary'|'outline'{if(state==='open')return'default';if(state==='closed')return'outline';return'secondary';}
export function SweepstakeWorkspacePage() {
  const {id=''}=useParams();const {user}=useAuth();const scope=JSON.stringify([user?.id,[...(user?.permissions??[])].sort()]);
  return <Workspace key={`${scope}:${id}`} id={id} scope={scope} />;
}
function Workspace({id,scope}:{id:string;scope:string}) {
  const queryClient=useQueryClient();
  usePageTitle('Gestão do sorteio');const navigate=useNavigate();const {user}=useAuth();const [params,setParams]=useSearchParams();
  const can=(key:string)=>hasPermission(user,key);
  const [intentVersion,setIntentVersion]=useState<number|null>(null);
  const [editorEpoch,setEditorEpoch]=useState(0);const [discard,setDiscard]=useState<'reload'|'back'|null>(null);
  const [dirty,setDirty]=useState(false);const [command,setCommand]=useState<SweepstakeCommand|null>(null);const [confirmed,setConfirmed]=useState(false);const [denied,setDenied]=useState(false);const [token,setToken]=useState(()=>crypto.randomUUID());
  const query=useQuery({queryKey:['sweepstake',scope,id],queryFn:({signal})=>api.getSweepstake(id,signal),enabled:can('sweepstake.page.read'),gcTime:0,retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false});
  const item=query.data?.item;
  const mutation=useMutation({gcTime:0,mutationFn:()=>api.commandSweepstake(id,command!,intentVersion!,token),onSuccess:async()=>{setCommand(null);setConfirmed(false);await query.refetch();},onError:error=>{if(isAccessError(error))setDenied(true);}});
  const tabs=[{id:'overview',label:'Visão geral',allowed:true},{id:'page',label:'Página',allowed:true},{id:'entries',label:'Inscritos',allowed:can('campaign.read')&&can('listener.read')},{id:'draw',label:'Apuração',allowed:can('campaign.read')&&can('listener.read')&&can('sweepstake.read')},{id:'prizes',label:'Contemplados e entregas',allowed:can('campaign.read')&&can('listener.read')&&can('promotion.prize.read')},{id:'history',label:'Histórico',allowed:true}].filter(tab=>tab.allowed);
  const requested=params.get('tab')??'overview';const active=tabs.find(tab=>tab.id===requested)?.id??'overview';
  function choose(action:SweepstakeCommand){setIntentVersion(item!.version);mutation.reset();setCommand(action);setConfirmed(false);setToken(crypto.randomUUID());}
  function saved(savedItem:Sweepstake){queryClient.setQueryData(['sweepstake',scope,id],{item:savedItem});setDirty(false);setEditorEpoch(current=>current+1);}
  async function reload(){setDirty(false);setDiscard(null);await query.refetch();setEditorEpoch(current=>current+1);}
  function confirmDiscard(){if(discard==='back')navigate('/sorteios');else void reload();}
  function changeTab(value:string){const next=new URLSearchParams(params);if(value==='overview')next.delete('tab');else next.set('tab',value);setParams(next,{replace:true});}
  const locked=dirty||query.isFetching||query.isError||mutation.isPending||denied;
  return <AppShell><div className="mx-auto flex w-full max-w-[88rem] min-w-0 flex-col gap-5 sm:gap-6 [&_button]:min-h-11">
    <Button asChild variant="ghost" className="w-fit px-0"><Link to="/sorteios" onClick={event=>{if(dirty){event.preventDefault();setDiscard('back');}}}><ArrowLeft aria-hidden="true" />Voltar aos sorteios</Link></Button>
    {!can('sweepstake.page.read')||denied ? <p role="alert">Acesso não autorizado para este sorteio.</p> : query.isPending ? <p role="status">Carregando sorteio...</p> : query.isError ? <div role="alert"><p>{editorError(query.error)}</p><Button variant="outline" onClick={()=>void query.refetch()}>Tentar novamente</Button></div> : item && <>
    <PageHeader eyebrow="Operação / Sorteios" title={item.draft.title} description={item.draft.internalName} actions={<Button variant="outline" disabled={query.isFetching} onClick={()=>dirty?setDiscard('reload'):void reload()}>Recarregar dados</Button>} />
    <div className="flex flex-wrap items-center gap-2"><Badge variant={pageBadge(item.state)}>{pageStates[item.state]}</Badge><Badge variant={entriesBadge(item.entriesState)}>Inscrições {entryStates[item.entriesState].toLowerCase()}</Badge><Badge variant="outline">Versão {item.version}</Badge></div>
    <Tabs value={active} onValueChange={changeTab} className="min-w-0">
      <TabsList aria-label="Seções do sorteio" className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0">
        {tabs.map(tab=><TabsTrigger key={tab.id} value={tab.id} disabled={dirty&&active!==tab.id} className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">{tab.label}</TabsTrigger>)}
      </TabsList>
      {dirty && <p role="status" className="mt-3 text-sm text-muted-foreground">Salve as alterações da página antes de trocar de seção ou operar a publicação.</p>}
      <TabsContent value="overview" className="mt-5 flex min-w-0 flex-col gap-5 focus-visible:ring-0">
        <section className="flex min-w-0 flex-col gap-5" aria-label="Visão geral do sorteio">
          <div><h2 className="text-lg font-semibold">Publicação e inscrições</h2><p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">Etapas independentes, cada uma validada pelo servidor.</p></div>
          <dl className="grid min-w-0 gap-x-8 gap-y-4 border-y border-border py-4 sm:grid-cols-2 lg:grid-cols-3">
            {[["Página",pageStates[item.state]],["Inscrições",entryStates[item.entriesState]],["Regulamento",item.ruleVersion?`Versão ${item.ruleVersion}`:'Sem versão aceita'],["Revisão publicada",item.publishedRevision??'Não publicada'],["Revisão do rascunho",item.currentRevision],["Conteúdo material",item.state==='archived'?'Arquivado · consulta':item.frozen?'Congelado após inscrição':'Ainda editável']].map(([label,value])=><div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 break-words font-medium tabular-nums">{value}</dd></div>)}
          </dl>
          <p className="max-w-4xl text-sm leading-relaxed text-muted-foreground">Publicar a página não abre inscrições. Para alterar condições materiais, pause as inscrições antes de salvar; depois, publique e reabra explicitamente. Retirar a página do ar não altera o estado das inscrições. Arquivar remove a página e pausa novas inscrições, preservando recibos e histórico. A API valida cada operação.</p>
          <div className="flex flex-wrap gap-2">{can('sweepstake.page.publish')&&item.state!=='archived'&&<><Button disabled={locked||(item.state==='published'&&item.publishedRevision===item.currentRevision)} onClick={()=>choose('publish')}>Publicar página</Button>{item.state==='published'&&<Button variant="outline" disabled={locked} onClick={()=>choose('unpublish')}>Retirar página do ar</Button>}</>}{can('sweepstake.entries.manage')&&item.state!=='archived'&&(['open','pause','close'] as const).map(action=><Button key={action} variant="outline" disabled={locked||(action==='open'&&(item.state!=='published'||item.currentRevision!==item.publishedRevision||['active','closed'].includes(item.campaignStatus)))||(action==='pause'&&!['open','upcoming'].includes(item.entriesState))} onClick={()=>choose(action)}>{commandLabels[action]}</Button>)}{can('sweepstake.archive')&&item.state!=='archived'&&<Button variant="outline" disabled={locked} onClick={()=>choose('archive')}>Arquivar sorteio</Button>}</div>
          {item.state==='published'&&item.currentRevision!==item.publishedRevision&&<p role="status" className="text-sm">Há alterações salvas ainda não publicadas. Publique a revisão atual antes de abrir inscrições.</p>}
          <section className="flex min-w-0 flex-col gap-3 border-t border-border pt-5" aria-label="Resumo e período">
            <h3 className="font-semibold">Resumo e período</h3>
            <p className="whitespace-pre-wrap break-words">{item.draft.summary || 'Sem resumo editorial.'}</p>
            <dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Início das inscrições · Brasília</dt><dd className="mt-1 font-medium">{when(item.draft.startsAt)}</dd></div><div><dt className="text-muted-foreground">Fim das inscrições · Brasília</dt><dd className="mt-1 font-medium">{when(item.draft.endsAt)}</dd></div></dl>
          </section>
        </section>
      </TabsContent>
      <TabsContent value="page" className="mt-5 focus-visible:ring-0"><SweepstakeEditor key={`${scope}:${item.id}:${editorEpoch}`} item={item} onSaved={saved} onDirty={setDirty} /></TabsContent>
      <TabsContent value="entries" className="mt-5 min-w-0 focus-visible:ring-0"><PromotionEntriesPanel campaign={{id:item.id,name:item.draft.internalName}} /></TabsContent>
      <TabsContent value="draw" className="mt-5 min-w-0 focus-visible:ring-0"><PromotionDrawPanel readOnly={item.state==='archived'} campaign={{id:item.id,name:item.draft.internalName,status:item.campaignStatus}} /></TabsContent>
      <TabsContent value="prizes" className="mt-5 min-w-0 focus-visible:ring-0"><PromotionPrizesPanel campaign={{id:item.id,name:item.draft.internalName}} initialAwardId={params.get('award')??undefined} /></TabsContent>
      <TabsContent value="history" className="mt-5 min-w-0 focus-visible:ring-0"><History id={id} scope={scope} /></TabsContent>
    </Tabs>
    {discard&&<Dialog open title="Descartar alterações não salvas?" description="O rascunho local será descartado. A versão salva no servidor não será alterada." onOpenChange={open=>{if(!open)setDiscard(null);}}><div className="flex flex-wrap gap-3"><Button variant="destructive" onClick={confirmDiscard}>Descartar alterações</Button><Button variant="outline" onClick={()=>setDiscard(null)}>Continuar editando</Button></div></Dialog>}
    {command&&<Dialog open title={commandLabels[command]} description="Operação auditada e validada pelo servidor. Nenhuma permissão será concedida." onOpenChange={open=>{if(!open&&!mutation.isPending)setCommand(null);}}><div className="flex flex-col gap-4"><p>{command==='publish'?'Confirma publicar a revisão salva? A página ficará pública; isso não abre inscrições nem publica contemplados.':command==='archive'?'Confirma arquivar? A página sairá do ar, novas inscrições serão pausadas e todo o histórico será preservado.':command==='open'?'Confirma abrir inscrições conforme o período e o regulamento publicados? Nenhuma apuração será iniciada.':command==='unpublish'?'Confirma retirar a página do ar? As inscrições mantêm seu estado; pause-as separadamente se necessário.':`Confirma ${commandLabels[command].toLowerCase()}?`}</p><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={mutation.isPending} />Li as consequências e confirmo esta operação.</label>{mutation.isError&&<p role="alert">{editorError(mutation.error)}</p>}<div className="flex flex-wrap gap-3"><Button disabled={!confirmed||mutation.isPending||(mutation.error instanceof ApiError&&[401,403,404,409].includes(mutation.error.status))||locked} onClick={()=>mutation.mutate()}>Confirmar operação</Button><Button variant="outline" disabled={mutation.isPending} onClick={()=>setCommand(null)}>Cancelar</Button></div></div></Dialog>}
    </>}
  </div></AppShell>;
}
function when(value:string|null){return value?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value))+' Brasília':'Não definido';}
function History({id,scope}:{id:string;scope:string}) {
  const query=useQuery({queryKey:['sweepstake-history',scope,id],queryFn:({signal})=>api.getSweepstakeHistory(id,signal),gcTime:0,retry:false});
  return <section className="flex flex-col gap-4" aria-label="Histórico editorial"><h2 className="font-display text-xl font-semibold">Histórico editorial</h2><p className="text-sm text-genesis-muted">A trilha de apurações fica em Apuração; conferências, contatos e entregas em Contemplados e entregas.</p>{query.isPending?<p role="status">Carregando histórico...</p>:query.isError?<p role="alert">{editorError(query.error)}</p>:query.data?.items.length?<Table aria-label="Histórico editorial"><TableHeader><TableRow>{['Versão','Ação','Operador','Data'].map(label=><TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>{query.data.items.map((row,index)=><TableRow key={`${row.version}:${index}`}><TableCell>{row.version}</TableCell><TableCell>{({ 'sweepstake.create': 'Rascunho criado', 'sweepstake.update': 'Rascunho salvo', 'sweepstake.adopt': 'Promoção adotada', ...Object.fromEntries(Object.entries(commandLabels).map(([key,label])=>['sweepstake.'+key,label])) } as Record<string,string>)[row.action] ?? row.action}</TableCell><TableCell className="break-all">{row.actorId}</TableCell><TableCell>{when(row.createdAt)}</TableCell></TableRow>)}</TableBody></Table>:<p>Nenhuma revisão registrada.</p>}</section>;
}
