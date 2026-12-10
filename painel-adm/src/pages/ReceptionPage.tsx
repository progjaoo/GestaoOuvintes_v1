import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { AppShell, PageHeader } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { PaginationControls } from '@/components/registrations/PaginationControls';
import { useAuth } from '@/contexts/AuthContext';
import { usePageTitle } from '@/hooks/usePageTitle';
import { api } from '@/services/api';
import { hasPermission } from '@/services/permissions';
import { formatDateTime } from '@/lib/formatters';
import { formatPollHandoff, sanitizeHandoffField, sanitizeHandoffMessage } from '@/components/reception/poll-handoff-format';
import type { PollHandoffSubmission } from '@/types/reception';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/shadcn/table';

type ReceptionTab = 'entries' | 'polls';
const PAGE_SIZE = 20;
const PROMOTION_PAGE_SIZE = 50;
const POLL_PAGE_SIZE = 20;
const SUBMISSION_PAGE_SIZE = 50;

export function ReceptionPage() {
  usePageTitle('Recepção');
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <ReceptionContent key={actorScope} actorScope={actorScope} />;
}

function ReceptionContent({ actorScope }: { actorScope: string }) {
  const { user } = useAuth();
  const canReadEntries = hasPermission(user, 'promotion.operations.read');
  const canPreparePolls = hasPermission(user, 'poll.handoff.read');
  const [tab, setTab] = useState<ReceptionTab>(canReadEntries ? 'entries' : 'polls');
  return <AppShell>
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader eyebrow="Operação" title="Recepção" description="Consulta de inscrições, conferência de contemplados, registro de entregas e preparação manual de participações para os locutores." actions={canReadEntries ? <Link className="inline-flex min-h-10 items-center rounded-md border border-genesis-border px-4 text-sm font-semibold hover:bg-accent" to="/recepcao/operacoes?queue=verification">Conferência e entregas</Link> : undefined} />
      {(canReadEntries && canPreparePolls) && <nav aria-label="Áreas da recepção" className="flex flex-wrap gap-2 border-b border-genesis-border pb-3">
        <Button variant={tab === 'entries' ? 'secondary' : 'ghost'} aria-pressed={tab === 'entries'} onClick={() => setTab('entries')}>Inscrições</Button>
        <Button variant={tab === 'polls' ? 'secondary' : 'ghost'} aria-pressed={tab === 'polls'} onClick={() => setTab('polls')}>Enquetes</Button>
      </nav>}
      {tab === 'entries' && canReadEntries && <ReceptionEntries actorScope={actorScope} />}
      {tab === 'polls' && canPreparePolls && <ReceptionPollHandoff actorScope={actorScope} />}
    </div>
  </AppShell>;
}

function ReceptionEntries({ actorScope }: { actorScope: string }) {
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [campaignPage, setCampaignPage] = useState(1);
  const promotions = useQuery({
    queryKey: ['reception-promotions', actorScope, { page: campaignPage, pageSize: PROMOTION_PAGE_SIZE }],
    queryFn: ({ signal }) => api.listReceptionPromotions({ page: campaignPage, pageSize: PROMOTION_PAGE_SIZE }, signal),
    gcTime: 0, retry: false,
  });
  const [page, setPage] = useState(1);
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!campaignId && promotions.data?.items[0]) setCampaignId(promotions.data.items[0].id);
  }, [campaignId, promotions.data?.items]);
  const entries = useQuery({
    queryKey: ['reception-entries', actorScope, campaignId, { page, pageSize: PAGE_SIZE, q: search || undefined }],
    queryFn: ({ signal }) => api.listReceptionEntries(campaignId!, { page, pageSize: PAGE_SIZE, q: search || undefined }, signal),
    enabled: Boolean(campaignId), gcTime: 0, retry: false,
  });
  function submitSearch(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setPage(1); setSearch(draftSearch.trim()); }

  if (promotions.isPending) return <p role="status" className="py-8 text-center text-sm text-genesis-muted">Carregando sorteios autorizados…</p>;
  if (promotions.isError) return <p role="alert">Não foi possível consultar os sorteios autorizados. Atualize a página ou confira seu acesso.</p>;
  return <section aria-label="Inscrições de sorteios" className="space-y-4">
    {!promotions.data.items.length ? <p>Nenhum sorteio com inscrições está disponível para esta conta.</p> : <>
      <div className="grid gap-4 sm:grid-cols-[minmax(14rem,1fr)_minmax(20rem,2fr)] sm:items-end">
        <Field label="Sorteio" htmlFor="reception-campaign"><Select id="reception-campaign" value={campaignId ?? ''} onChange={(event) => { setCampaignId(event.target.value); setPage(1); }}>
          {promotions.data.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select></Field>
        <form aria-label="Filtrar inscrições" onSubmit={submitSearch} className="flex items-end gap-2"><Field label="Buscar por nome ou localidade" htmlFor="reception-search" className="min-w-0 flex-1"><Input id="reception-search" value={draftSearch} onChange={event => setDraftSearch(event.target.value)} maxLength={100} /></Field><Button type="submit">Buscar</Button></form>
      </div>
      <PaginationControls pagination={promotions.data.pagination} onPageChange={(next) => { setCampaignId(null); setPage(1); setCampaignPage(next); }} />
      {entries.isPending ? <p role="status">Carregando inscrições…</p> : entries.isError ? <p role="alert">Não foi possível consultar as inscrições. Os dados anteriores foram ocultados.</p> : entries.data && <>
        <p className="text-sm text-genesis-muted">{entries.data.pagination.total} inscrição(ões) neste sorteio.</p>
        {entries.data.items.length ? <Table aria-label="Inscrições consultadas"><TableHeader><TableRow>{['Inscrição', 'Nome', 'Bairro / cidade', 'Situação', 'Data'].map(label => <TableHead scope="col" key={label}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>
          {entries.data.items.map(entry => <TableRow key={entry.receipt}><TableCell className="font-mono">{entry.registrationNumber}</TableCell><TableCell>{sanitizeHandoffField(entry.listener.name, 'Nome indisponível')}</TableCell><TableCell>{[entry.listener.neighborhood, entry.listener.city].filter(Boolean).map(value => sanitizeHandoffField(value, '')).filter(Boolean).join(' · ') || 'Localidade indisponível'}</TableCell><TableCell>{entry.status === 'eligible' ? 'Elegível' : entry.status === 'entered' ? 'Inscrito' : entry.status === 'withdrawn' ? 'Retirado' : 'Desclassificado'}</TableCell><TableCell>{formatDateTime(entry.acceptedAt)}</TableCell></TableRow>)}
        </TableBody></Table> : <p>Nenhuma inscrição encontrada com este filtro.</p>}
        <PaginationControls pagination={entries.data.pagination} onPageChange={setPage} />
      </>}
    </>}
  </section>;
}

function ReceptionPollHandoff({ actorScope }: { actorScope: string }) {
  const [selectedPollId, setSelectedPollId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ items: PollHandoffSubmission[]; expiresAt: string } | null>(null);
  const [notice, setNotice] = useState('');
  const polls = useInfiniteQuery({
    queryKey: ['reception-polls', actorScope],
    queryFn: ({ pageParam, signal }) => api.listReceptionPolls({ limit: POLL_PAGE_SIZE, after: pageParam || undefined }, signal),
    initialPageParam: '',
    getNextPageParam: last => last.nextCursor ?? undefined,
    gcTime: 0, retry: false,
  });
  const submissions = useInfiniteQuery({
    queryKey: ['reception-poll-submissions', actorScope, selectedPollId],
    queryFn: ({ pageParam, signal }) => api.listReceptionPollSubmissions(selectedPollId!, { limit: SUBMISSION_PAGE_SIZE, after: pageParam || undefined }, signal),
    initialPageParam: '',
    getNextPageParam: last => last.nextCursor ?? undefined,
    enabled: Boolean(selectedPollId), gcTime: 0, retry: false,
  });
  const pollItems = useMemo(() => polls.data?.pages.flatMap(page => page.items) ?? [], [polls.data]);
  const submissionItems = useMemo(() => submissions.data?.pages.flatMap(page => page.items) ?? [], [submissions.data]);
  const selectedPoll = pollItems.find(item => item.id === selectedPollId);
  const prepare = useMutation({
    mutationFn: () => api.preparePollHandoff(selectedPollId!, { submissionIds: selectedIds }),
    onSuccess: result => {
      if (Date.parse(result.expiresAt) <= Date.now()) {
        setPreview(null); setSelectedIds([]); setNotice('A prévia expirou. Selecione novamente.'); return;
      }
      setPreview(result); setNotice('');
    },
    onError: () => { setPreview(null); setSelectedIds([]); setNotice('Não foi possível gerar a prévia. Selecione novamente e tente outra vez.'); },
    gcTime: 0,
  });
  const formattedPreview = useMemo(() => preview && selectedPoll ? formatPollHandoff(selectedPoll.programName, selectedPoll.question, preview.items) : '', [preview, selectedPoll]);

  useEffect(() => {
    if (!preview) return;
    const delay = Date.parse(preview.expiresAt) - Date.now();
    if (delay <= 0) { setPreview(null); setSelectedIds([]); setNotice('A prévia expirou. Selecione novamente.'); return; }
    const timer = window.setTimeout(() => { setPreview(null); setSelectedIds([]); setNotice('A prévia expirou. Selecione novamente.'); }, delay);
    return () => window.clearTimeout(timer);
  }, [preview?.expiresAt]);

  function selectPoll(id: string) { setSelectedPollId(id); setSelectedIds([]); setPreview(null); setNotice(''); prepare.reset(); }
  function toggleSubmission(id: string, checked: boolean) {
    setPreview(null); setNotice('');
    setSelectedIds(current => checked ? (current.includes(id) || current.length >= 10 ? current : [...current, id]) : current.filter(item => item !== id));
  }
  async function copyPreview() {
    if (!formattedPreview || !preview || Date.parse(preview.expiresAt) <= Date.now()) return;
    try {
      await navigator.clipboard.writeText(formattedPreview);
      setPreview(null); setSelectedIds([]); setNotice('Texto copiado para a área de transferência; não foi enviado.');
    } catch {
      setPreview(null); setSelectedIds([]); setNotice('Não foi possível copiar. A prévia foi apagada; tente novamente.');
    }
  }

  if (polls.isPending) return <p role="status" className="py-8 text-center text-sm text-genesis-muted">Carregando enquetes autorizadas…</p>;
  if (polls.isError) return <p role="alert">Não foi possível consultar enquetes. Os dados anteriores foram ocultados.</p>;
  return <section aria-label="Participações de enquetes" className="space-y-5">
    {!pollItems.length ? <p>Nenhuma enquete publicada ou encerrada está disponível para esta conta.</p> : <>
      <div className="space-y-2"><h2 className="font-display text-xl font-semibold">Escolha uma enquete</h2><ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{pollItems.map(poll => <li key={poll.id}><Button variant={selectedPollId === poll.id ? 'secondary' : 'outline'} className="h-auto w-full justify-start whitespace-normal p-4 text-left" aria-pressed={selectedPollId === poll.id} onClick={() => selectPoll(poll.id)}><span><strong>{poll.programName}</strong><br />{poll.question}</span></Button></li>)}</ul>
        {polls.hasNextPage && <Button variant="outline" disabled={polls.isFetchingNextPage} onClick={() => void polls.fetchNextPage()}>{polls.isFetchingNextPage ? 'Carregando…' : 'Carregar enquetes anteriores'}</Button>}
      </div>
      {selectedPollId && <div className="space-y-4 border-t border-genesis-border pt-5">
        {submissions.isPending ? <p role="status">Carregando participações…</p> : submissions.isError ? <p role="alert">Não foi possível consultar as participações. Os dados anteriores foram ocultados.</p> : <>
          <div className="space-y-1"><h2 className="font-display text-xl font-semibold">Participações vinculadas</h2><p className="text-sm text-genesis-muted">Cada linha corresponde a uma submissão. Voto e mensagem aparecem apenas quando ligados a ela; até dez itens por prévia.</p></div>
          {submissionItems.length ? <Table aria-label="Selecionar participações"><TableHeader><TableRow>{['Selecionar', 'Nome', 'Bairro', 'Alternativa registrada', 'Mensagem'].map(label => <TableHead key={label} scope="col">{label}</TableHead>)}</TableRow></TableHeader><TableBody>{submissionItems.map(item => {
            const checked = selectedIds.includes(item.id);
            return <TableRow key={item.id}><TableCell><input type="checkbox" aria-label={`Selecionar participação de ${sanitizeHandoffField(item.displayName, 'ouvinte não identificado')}`} checked={checked} disabled={!checked && selectedIds.length >= 10} onChange={event => toggleSubmission(item.id, event.target.checked)} /></TableCell><TableCell>{sanitizeHandoffField(item.displayName, 'Ouvinte não identificado')}</TableCell><TableCell>{sanitizeHandoffField(item.neighborhood, 'Não informado')}</TableCell><TableCell>{sanitizeHandoffField(item.optionText, 'Não informada')}</TableCell><TableCell>{item.message ? 'Com mensagem' : 'Sem mensagem'}</TableCell></TableRow>;
          })}</TableBody></Table> : <p>Nenhuma participação vinculada disponível nesta enquete.</p>}
          {submissions.hasNextPage && <Button variant="outline" disabled={submissions.isFetchingNextPage} onClick={() => void submissions.fetchNextPage()}>{submissions.isFetchingNextPage ? 'Carregando…' : 'Carregar mais participações'}</Button>}
          {selectedIds.length > 0 && <Button disabled={prepare.isPending} onClick={() => void prepare.mutate()}>{prepare.isPending ? 'Preparando…' : `Gerar prévia (${selectedIds.length})`}</Button>}
          {prepare.isError && <p role="alert">A API recusou a preparação. A seleção foi removida.</p>}
          {preview && <section aria-label="Prévia para os locutores" className="space-y-4 rounded-lg border border-genesis-border p-4">
            <div><h3 className="font-semibold">Prévia para copiar</h3><p className="text-sm text-genesis-muted">Válida até {formatDateTime(preview.expiresAt)}. Contatos são ocultados automaticamente. Copiar não envia a mensagem.</p></div>
            <ol className="space-y-4">{preview.items.map((item, index) => <li key={item.id} className="space-y-1 border-b border-genesis-border pb-3"><h4 className="font-semibold">Participação {String(index + 1).padStart(2, '0')}</h4><p>Nome: {sanitizeHandoffField(item.displayName, 'Ouvinte não identificado')}</p><p>Bairro: {sanitizeHandoffField(item.neighborhood, 'Não informado')}</p><p>Alternativa: {sanitizeHandoffField(item.optionText, 'Não informada')}</p><p className="whitespace-pre-wrap break-words">Mensagem: {sanitizeHandoffMessage(item.message)}</p></li>)}</ol>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3 text-sm">{formattedPreview}</pre>
            <Button onClick={() => void copyPreview()}>Copiar texto para WhatsApp</Button>
          </section>}
          {notice && <p role="status">{notice}</p>}
        </>}
      </div>}
    </>}
  </section>;
}
