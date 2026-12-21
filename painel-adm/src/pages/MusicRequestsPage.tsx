import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clipboard, Music2, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { AppShell, PageHeader } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/shadcn/badge';
import { Button } from '@/components/ui/shadcn/button';
import './MusicRequestsPage.css';
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from '@/components/ui/shadcn/dialog';
import { Input } from '@/components/ui/shadcn/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/shadcn/select';
import { Textarea } from '@/components/ui/shadcn/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { usePageTitle } from '@/hooks/usePageTitle';
import { formatDateTime } from '@/lib/formatters';
import { api } from '@/services/api';
import { hasPermission } from '@/services/permissions';
import type { MusicRequest, MusicRequestStatus } from '@/types/music-requests';

const PAGE_SIZE = 20;
const statusLabel: Record<MusicRequestStatus, string> = {
  received: 'Recebido', reviewing: 'Em análise', attended: 'Atendido', not_attended: 'Não atendido',
};

export function MusicRequestsPage() {
  usePageTitle('Pedidos de música');
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  const canRead = hasPermission(user, 'music_request.read');
  const canManage = hasPermission(user, 'music_request.manage');
  const canManagePolicy = hasPermission(user, 'music_request.policy.manage');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<MusicRequest | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [policyCount, setPolicyCount] = useState('1');
  const [policyMinutes, setPolicyMinutes] = useState('60');
  const [notice, setNotice] = useState('');
  const [policyOpen, setPolicyOpen] = useState(false);

  const filters = useMemo(() => ({
    page,
    pageSize: PAGE_SIZE,
    ...(statusFilter !== 'all' ? { status: statusFilter as MusicRequestStatus } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  }), [page, search, statusFilter]);
  const requests = useQuery({
    queryKey: ['music-requests', actorScope, filters],
    queryFn: ({ signal }) => api.listMusicRequests(filters, signal),
    enabled: canRead,
    retry: false,
    gcTime: 0,
  });
  const policy = useQuery({
    queryKey: ['music-request-policy', actorScope],
    queryFn: ({ signal }) => api.getMusicRequestPolicy(signal),
    enabled: canRead,
    retry: false,
  });
  useEffect(() => {
    if (policy.data) {
      setPolicyCount(String(policy.data.requestsPerWindow));
      setPolicyMinutes(String(policy.data.windowSeconds / 60));
    }
  }, [policy.data]);

  const refresh = () => {
    setSelected(null);
    setSelectedIds([]);
    setNotice('');
    void requests.refetch();
  };
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['music-requests', actorScope] });
  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: MusicRequestStatus }) => api.setMusicRequestStatus(id, status),
    onSuccess: () => { setNotice('Situação atualizada manualmente.'); setSelected(null); void invalidate(); },
    onError: () => setNotice('Não foi possível atualizar o pedido. A fila não foi alterada.'),
  });
  const handoffPreview = useMutation({
    mutationFn: () => api.prepareMusicRequestHandoff(selectedIds),
    onSuccess: (result) => { setPreviewText(result.text); setNotice('Prévia preparada. Nada foi enviado ao WhatsApp.'); },
    onError: () => { setPreviewText(''); setNotice('Não foi possível preparar a prévia. Atualize a fila e tente novamente.'); },
  });
  const updatePolicy = useMutation({
    mutationFn: () => api.updateMusicRequestPolicy({ requestsPerWindow: Number(policyCount), windowSeconds: Number(policyMinutes) * 60 }),
    onSuccess: () => { setNotice('Limite atualizado.'); setPolicyOpen(false); void queryClient.invalidateQueries({ queryKey: ['music-request-policy', actorScope] }); },
    onError: () => setNotice('Não foi possível atualizar o limite.'),
  });
  const [previewText, setPreviewText] = useState('');
  const items = requests.data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((requests.data?.total ?? 0) / PAGE_SIZE));
  const policyValid = Number.isInteger(Number(policyCount)) && Number(policyCount) >= 1 && Number(policyCount) <= 5 && Number.isInteger(Number(policyMinutes)) && Number(policyMinutes) >= 15 && Number(policyMinutes) <= 1440;
  function changeFilters(next: { status?: string; search?: string }) {
    setPage(1); setSelected(null); setSelectedIds([]);
    if (next.status !== undefined) setStatusFilter(next.status);
    if (next.search !== undefined) setSearch(next.search);
  }

  useEffect(() => {
    if (selected && window.matchMedia('(max-width: 1023px)').matches) document.getElementById('music-request-detail')?.scrollIntoView({ block: 'start' });
  }, [selected]);

  function toggle(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 50 ? [...current, id] : current);
  }
  async function copyPreview() {
    if (!previewText) return;
    try {
      await navigator.clipboard.writeText(previewText);
      setNotice('Texto copiado. O envio continua manual; nada foi enviado ao WhatsApp.');
      setPreviewText('');
      setSelectedIds([]);
    } catch {
      setNotice('Não foi possível copiar. Selecione o texto da prévia e copie manualmente.');
    }
  }

  const previewPanel = <div className="space-y-4"><div><p className="music-desk-detail-label">Encaminhamento manual</p><h2 className="text-xl font-semibold">Prévia para revisão</h2><p className="mt-2 text-sm text-muted-foreground">Revise e copie para colar manualmente no WhatsApp da rádio.</p></div><Textarea aria-label="Texto da prévia para WhatsApp" readOnly value={previewText} className="min-h-72 resize-y font-mono text-sm"/><div className="flex flex-wrap gap-2"><Button onClick={() => void copyPreview()}><Check aria-hidden="true"/>Copiar mensagem</Button><Button variant="outline" onClick={() => setPreviewText('')}>Voltar ao pedido</Button></div><p className="music-desk-footnote">A cópia não envia a mensagem nem altera a situação dos pedidos.</p></div>;

  return <AppShell>
    <div className="music-desk mx-auto max-w-[1440px] space-y-5">
      <PageHeader eyebrow="Ouvintes" title="Pedidos de música" description="Organize os pedidos dos ouvintes e prepare o encaminhamento aos locutores." actions={<div className="flex flex-wrap gap-2">{canManagePolicy && <Dialog open={policyOpen} onOpenChange={(open) => { setPolicyOpen(open); if (open && policy.data) { setPolicyCount(String(policy.data.requestsPerWindow)); setPolicyMinutes(String(policy.data.windowSeconds / 60)); updatePolicy.reset(); } }}><DialogTrigger asChild><Button variant="outline"><SlidersHorizontal aria-hidden="true"/>Limite de pedidos</Button></DialogTrigger><DialogContent className="music-policy-dialog"><DialogHeader><DialogTitle>Limite de pedidos</DialogTitle><DialogDescription>Defina quantos pedidos cada Conta 88 pode enviar por intervalo. O limite é compartilhado entre dispositivos.</DialogDescription></DialogHeader><div className="grid grid-cols-2 gap-4 py-3"><label className="space-y-2 text-sm font-medium">Pedidos<Input aria-label="Pedidos por janela" type="number" min="1" max="5" value={policyCount} onChange={(event) => setPolicyCount(event.target.value)}/></label><label className="space-y-2 text-sm font-medium">A cada (minutos)<Input aria-label="Intervalo em minutos" type="number" min="15" max="1440" value={policyMinutes} onChange={(event) => setPolicyMinutes(event.target.value)}/></label></div>{updatePolicy.isError && <p role="alert" className="text-sm text-destructive">Não foi possível salvar. Confira os valores e tente novamente.</p>}<DialogFooter><DialogClose asChild><Button variant="outline">Cancelar</Button></DialogClose><Button disabled={updatePolicy.isPending || !policyValid} onClick={() => updatePolicy.mutate()}>{updatePolicy.isPending ? 'Salvando…' : 'Salvar limite'}</Button></DialogFooter></DialogContent></Dialog>}<Button variant="outline" onClick={refresh} disabled={requests.isFetching}><RefreshCw className={requests.isFetching ? 'animate-spin' : ''}/>Atualizar fila</Button></div>} />

      <div className="music-desk-context"><span><Music2 size={16} aria-hidden="true"/>Fila de pedidos</span><p>Selecione para encaminhar. Abra um pedido para analisar.</p></div>

      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-sm font-medium">Buscar pedido
            <span className="relative mt-1 block"><Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => changeFilters({ search: event.target.value })} placeholder="Música ou artista" className="pl-9" /></span>
          </label>
          <label className="w-full text-sm font-medium sm:w-52">Situação
            <Select value={statusFilter} onValueChange={(value) => changeFilters({ status: value })}><SelectTrigger className="mt-1"><SelectValue /></SelectTrigger><SelectContent>
              <SelectItem value="all">Todas</SelectItem><SelectItem value="received">Recebido</SelectItem><SelectItem value="reviewing">Em análise</SelectItem><SelectItem value="attended">Atendido</SelectItem><SelectItem value="not_attended">Não atendido</SelectItem>
            </SelectContent></Select>
          </label>
        </div>
        {canRead && <Button variant="outline" disabled={!selectedIds.length || handoffPreview.isPending} onClick={() => handoffPreview.mutate()}>
          <Clipboard aria-hidden="true" />Preparar WhatsApp ({selectedIds.length})
        </Button>}
      </div>

      {notice && <p role="status" className="rounded-md border border-border px-3 py-2 text-sm">{notice}</p>}
      <div className="music-desk-results"><p><strong>{requests.data?.total ?? 0}</strong> {requests.data?.total === 1 ? 'pedido encontrado' : 'pedidos encontrados'}</p><span>{selectedIds.length} selecionados para encaminhar</span></div>
      {requests.isPending ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Carregando pedidos…</p>
        : requests.isError ? <p role="alert" className="py-10 text-center text-sm">Não foi possível consultar a fila. Os dados anteriores estão ocultos.</p>
          : !items.length ? <div className="py-12 text-center"><Music2 aria-hidden="true" className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-3 font-semibold">Nenhum pedido nesta busca</h2><p className="mt-1 text-sm text-muted-foreground">Novos pedidos aparecerão aqui quando forem enviados pelos ouvintes.</p></div>
            : <div className="music-desk-workspace">
              <section aria-label="Fila de pedidos" className="music-desk-queue">
                <div className="music-desk-list-header" aria-hidden="true"><span>Música e ouvinte</span><span>Situação</span><span>Recebido</span></div><div className="music-desk-list-body">{items.map((item) => <RequestRow key={item.id} item={item} selected={selected?.id === item.id} checked={selectedIds.includes(item.id)} onSelect={() => { setSelected(item); setPreviewText(''); }} onToggle={() => toggle(item.id)} />)}</div>
                {requests.data && requests.data.total > items.length && <p className="pt-2 text-xs text-muted-foreground">Mostrando {items.length} de {requests.data.total} pedidos.</p>}
                {requests.data && totalPages > 1 && <nav aria-label="Paginação dos pedidos" className="flex items-center justify-between gap-3 border-t border-border pt-3">
                  <p className="text-sm text-muted-foreground">Página {page} de {totalPages}</p>
                  <div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={page <= 1 || requests.isFetching} onClick={() => setPage(value => value - 1)}>Anterior</Button><Button type="button" size="sm" variant="outline" disabled={page >= totalPages || requests.isFetching} onClick={() => setPage(value => value + 1)}>Próxima</Button></div>
                </nav>}
              </section>
              <aside id="music-request-detail" aria-label="Detalhes do pedido" className="music-desk-detail">
                {previewText ? previewPanel : selected ? <RequestDetail item={selected} canManage={canManage} busy={updateStatus.isPending} onStatus={(status) => updateStatus.mutate({ id: selected.id, status })} />
                  : <div className="music-desk-empty-detail"><Music2 size={28} aria-hidden="true"/><h2>Um pedido de cada vez</h2><p>Abra um item da fila para ler a mensagem do ouvinte e atualizar a situação.</p></div>}
              </aside>
            </div>}




    </div>
  </AppShell>;
}

function RequestRow({ item, selected, checked, onSelect, onToggle }: {
  item: MusicRequest; selected: boolean; checked: boolean; onSelect: () => void; onToggle: () => void;
}) {
  return <article className={`music-desk-row ${selected ? 'is-active' : ''} ${checked ? 'is-checked' : ''}`}>
    <label className="music-desk-check"><input aria-label={`Selecionar ${item.receipt}`} type="checkbox" checked={checked} onChange={onToggle}/></label>
    <button type="button" onClick={onSelect} aria-pressed={selected} aria-label={`Ver pedido ${item.receipt}: ${item.songTitle}`} className="music-desk-open">
      <span className="music-desk-row-main"><strong className="music-desk-song" title={item.songTitle}>{item.songTitle}</strong><span className="music-desk-artist" title={item.artist}>{item.artist}</span><span className="music-desk-listener" title={`${item.name} · ${item.neighborhood} · ${item.city}`}>{item.name}</span></span>
      <Badge variant="outline" className={`music-status music-status-${item.status}`}>{statusLabel[item.status]}</Badge>
      <span className="music-desk-row-date"><time title={formatDateTime(item.createdAt)}>{new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(item.createdAt))}</time><span>{item.receipt}</span></span>
    </button>
  </article>;
}

function RequestDetail({ item, canManage, busy, onStatus }: { item: MusicRequest; canManage: boolean; busy: boolean; onStatus: (status: MusicRequestStatus) => void }) {
  return <div className="music-desk-detail-content space-y-5">
    <div className="music-desk-detail-heading"><span className="music-desk-detail-label">Pedido em foco</span><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{item.receipt}</p><h2 className="music-desk-detail-title">{item.songTitle}</h2><p className="text-muted-foreground">{item.artist}</p></div>
    <dl className="music-desk-facts"><div><dt className="text-muted-foreground">Ouvinte</dt><dd className="font-medium">{item.name}</dd></div><div><dt className="text-muted-foreground">Situação</dt><dd>{statusLabel[item.status]}</dd></div><div><dt className="text-muted-foreground">Bairro</dt><dd>{item.neighborhood}</dd></div><div><dt className="text-muted-foreground">Cidade</dt><dd>{item.city}</dd></div><div><dt className="text-muted-foreground">Programa</dt><dd>{item.programName ?? 'Não identificado'}</dd></div><div><dt className="text-muted-foreground">Recebido</dt><dd>{formatDateTime(item.createdAt)}</dd></div></dl>
    <div><h3 className="text-sm font-medium">Mensagem do ouvinte</h3><p className="music-desk-message">{item.message || 'Sem mensagem adicional.'}</p></div>
    {canManage && item.status === 'received' && <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => onStatus('reviewing')}>Marcar em análise</Button><Button variant="ghost" disabled={busy} onClick={() => onStatus('not_attended')}>Não atendido</Button></div>}
    {canManage && item.status === 'reviewing' && <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => onStatus('attended')}>Marcar como atendido</Button><Button variant="outline" disabled={busy} onClick={() => onStatus('not_attended')}>Não atendido</Button></div>}
    {canManage && item.status === 'not_attended' && <Button variant="outline" disabled={busy} onClick={() => onStatus('reviewing')}>Reabrir análise</Button>}
    <p className="music-desk-footnote">A situação é atualizada pela equipe. Preparar ou copiar a prévia não confirma envio nem execução da música.</p>
  </div>;
}
