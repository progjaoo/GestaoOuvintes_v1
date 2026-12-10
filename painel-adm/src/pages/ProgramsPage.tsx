import { useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock3, Image as ImageIcon, Radio, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { ProgramEditorForm as ProgramForm } from '@/components/programming/ProgramEditorForm';
import { ProgrammingPublicationPanel } from '@/components/programming/ProgrammingPublicationPanel';
import { ProgrammingOverridesPanel } from '@/components/programming/ProgrammingOverridesPanel';
import { ProgrammingWeek } from '@/components/programming/ProgrammingWeek';
import { AppShell, PageHeader } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/shadcn/badge';
import { Button } from '@/components/ui/shadcn/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/shadcn/dialog';
import { Input } from '@/components/ui/shadcn/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/shadcn/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/shadcn/tabs';
import { Field } from '@/components/ui/Field';
import { api } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/services/permissions';
import { usePageTitle } from '@/hooks/usePageTitle';
import type { RadioProgram, ProgramSlot } from '@/types/programming';

const days = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const minutes = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
};
const panel = 'min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5';

export function ProgramsPage() {
  usePageTitle('Programas e grade');
  const { user } = useAuth();
  const qc = useQueryClient();
  const [weekdays, setWeekdays] = useState<number[]>([1]);
  const [editingSlot, setEditingSlot] = useState<ProgramSlot | null>(null);
  const [slotDialogOpen, setSlotDialogOpen] = useState(false);
  const [detailTab, setDetailTab] = useState('dados');
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<RadioProgram | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [weekday, setWeekday] = useState(1);
  const [start, setStart] = useState('05:00');
  const [end, setEnd] = useState('09:30');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [host, setHost] = useState('');
  const [hostFrom, setHostFrom] = useState('');
  const [hostUntil, setHostUntil] = useState('');
  const [at, setAt] = useState('');
  const [simulation, setSimulation] = useState('');
  const [cursor, setCursor] = useState<string | undefined>();
  const programDialogTrigger = useRef<HTMLButtonElement | null>(null);
  const slotDialogTrigger = useRef<HTMLButtonElement | null>(null);

  const programs = useQuery({ queryKey: ['programs', cursor], queryFn: () => api.listPrograms(cursor), refetchOnWindowFocus: false });
  const detail = useQuery({ queryKey: ['program-detail', selected], queryFn: () => api.getProgram(selected), enabled: !!selected, refetchOnWindowFocus: false });
  const canManage = hasPermission(user, 'program.manage');
  const canSchedule = hasPermission(user, 'schedule.manage');
  const canHosts = hasPermission(user, 'program.host.manage');
  const canPublish = hasPermission(user, 'programming.publish');
  const candidates = useQuery({ queryKey: ['program-host-candidates', selected], queryFn: () => api.eligibleProgramHosts(selected), enabled: !!selected && canHosts, refetchOnWindowFocus: false });

  async function perform(task: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await task();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['programs'] }),
        qc.invalidateQueries({ queryKey: ['program-detail'] }),
        qc.invalidateQueries({ queryKey: ['programming-week'] }),
        qc.invalidateQueries({ queryKey: ['programming-publication'] }),
      ]);
      toast.success(message);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addSlot(event: FormEvent) {
    event.preventDefault();
    const saved = await perform(
      () => editingSlot
        ? api.saveProgramSlot(selected, { weekday, startMinute: minutes(start), endMinute: minutes(end), validFrom: from, validUntil: until || null, active: editingSlot.active, version: editingSlot.version }, editingSlot.id)
        : api.saveProgramSlotsBatch(selected, weekdays, { weekday, startMinute: minutes(start), endMinute: minutes(end), validFrom: from, validUntil: until || null, active: true }),
      'Horário salvo. Publique a grade para atualizar o institucional.',
    );
    if (saved) {
      setEditingSlot(null);
      setSlotDialogOpen(false);
    }
  }

  async function addHost(event: FormEvent) {
    event.preventDefault();
    const saved = await perform(
      () => api.saveProgramHost(selected, host, { active: true, validFrom: new Date(hostFrom).toISOString(), validUntil: hostUntil ? new Date(hostUntil).toISOString() : null }),
      'Vínculo salvo.',
    );
    if (saved) setHost('');
  }

  const programItems = programs.data?.items ?? [];
  const currentProgram = detail.data?.program;

  function selectProgram(id: string, tab = 'dados') {
    setSelected(id);
    setEditingSlot(null);
    setDetailTab(tab);
  }

  function openNewSlot(event: MouseEvent<HTMLButtonElement>) {
    slotDialogTrigger.current = event.currentTarget;
    setEditingSlot(null);
    setWeekdays([1]);
    setWeekday(1);
    setStart('05:00');
    setEnd('09:30');
    setFrom('');
    setUntil('');
    setSlotDialogOpen(true);
  }

  function openEditSlot(event: MouseEvent<HTMLButtonElement>, slot: ProgramSlot) {
    slotDialogTrigger.current = event.currentTarget;
    setEditingSlot(slot);
    setWeekday(slot.weekday);
    setWeekdays([slot.weekday]);
    setStart(hhmm(slot.startMinute));
    setEnd(hhmm(slot.endMinute));
    setFrom(slot.validFrom);
    setUntil(slot.validUntil ?? '');
    setSlotDialogOpen(true);
  }

  function openProgramEditor(event: MouseEvent<HTMLButtonElement>, program: RadioProgram | null) {
    programDialogTrigger.current = event.currentTarget;
    setEditing(program);
  }

  return (
    <AppShell>
      <div className="space-y-6 pb-10 sm:space-y-8">
        <PageHeader
          eyebrow="Programação · Fase 2 local"
          title="Programas e grade"
          description="Organize os programas, os horários e os locutores. Salve as alterações e publique a grade para atualizar o institucional."
          actions={(
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              <Button className="min-h-11" variant="outline" onClick={() => { void programs.refetch(); if (selected) void detail.refetch(); }}>Atualizar</Button>
              {canManage && <Button className="min-h-11" onClick={(event) => openProgramEditor(event, null)}>Novo programa</Button>}
            </div>
          )}
        />

        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(17rem,21rem)_minmax(0,1fr)] xl:gap-6">
        <aside className="min-w-0 xl:sticky xl:top-4 xl:self-start" aria-label="Catálogo de programas">
        <section aria-labelledby="programs-catalog-title" className={`${panel} max-h-[24rem] overflow-y-auto xl:max-h-[calc(100svh-2rem)]`}>
            <div className="mb-4 flex flex-col gap-1 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-2 text-primary">
                <Radio aria-hidden="true" className="h-4 w-4" />
                <p className="text-xs font-semibold uppercase tracking-[0.16em]">Catálogo</p>
              </div>
              <h2 id="programs-catalog-title" className="mt-1 font-display text-xl font-bold text-foreground">Programas cadastrados</h2>
              <p className="mt-1 text-sm text-muted-foreground">Selecione um programa para ver e editar sua operação.</p>
            </div>
            {programs.data?.nextCursor && (
              <Button variant="outline" className="min-h-11 w-full sm:w-auto" onClick={() => setCursor(programs.data!.nextCursor!)}>Mais programas</Button>
            )}
          </div>

          {programs.isPending && <p role="status" className="py-5 text-sm text-muted-foreground">Carregando programas…</p>}
          {programs.isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{programs.error.message}</p>}
          {!programs.isPending && !programs.isError && programItems.length === 0 && (
            <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
              <Radio aria-hidden="true" className="mx-auto h-7 w-7 text-muted-foreground" />
              <p className="mt-3 font-semibold">Nenhum programa disponível para seu acesso.</p>
              {canManage && <p className="mt-1 text-sm text-genesis-muted">Use “Novo programa” para cadastrar o primeiro.</p>}
            </div>
          )}
          {programItems.length > 0 && (
            <div className="grid min-w-0 grid-cols-1 gap-2">
              {programItems.map((program) => {
                const isSelected = selected === program.id;
                return (
                  <button
                    key={program.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectProgram(program.id)}
                    className={`group flex min-h-[4.25rem] min-w-0 items-center gap-3 rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${isSelected ? 'border-primary bg-accent/70 shadow-sm' : 'border-border bg-card hover:border-primary/50 hover:bg-muted/40'}`}
                  >
                    {program.imageUrl
                      ? <img src={program.imageUrl} alt="" className="h-12 w-16 shrink-0 rounded-md bg-muted object-cover" />
                      : <span className="grid h-12 w-16 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"><ImageIcon aria-hidden="true" className="h-5 w-5" /></span>}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-foreground">{program.name}</span>
                      <span className="mt-1 block truncate text-xs text-muted-foreground">/{program.slug}</span>
                      <Badge variant={program.active ? 'secondary' : 'outline'} className="mt-1 h-5 px-1.5 text-[10px] font-medium">{program.active ? 'Ativo' : 'Inativo'}</Badge>
                    </span>
                    {isSelected && <span className="sr-only">Selecionado</span>}
                  </button>
                );
              })}
            </div>
          )}
          {cursor && <Button variant="outline" className="mt-4 min-h-11 w-full sm:w-auto" onClick={() => setCursor(undefined)}>Voltar ao início</Button>}
        </section>
        </aside>

        <div className="min-w-0 space-y-4">

        {!selected && !programs.isPending && (
          <div className="rounded-xl border border-dashed border-border bg-card/70 px-4 py-8 text-center sm:py-10">
            <CalendarDays aria-hidden="true" className="mx-auto h-7 w-7 text-muted-foreground" />
            <h2 className="mt-3 font-display text-lg font-bold">{programItems.length ? 'Escolha um programa' : 'Nenhum programa disponível'}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{programItems.length ? 'Os dados, a grade e os locutores aparecerão aqui depois da seleção.' : 'Seu perfil pode não ter programas visíveis ou o catálogo está vazio.'}</p>
          </div>
        )}

        {selected && detail.isPending && <p role="status" className="py-4 text-sm text-muted-foreground">Carregando detalhes do programa…</p>}
        {selected && detail.isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{detail.error.message}</p>}

        {currentProgram && detail.data && (
          <section aria-labelledby="program-detail-title" className="space-y-4 sm:space-y-5">
            <article className={`${panel} flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={currentProgram.active ? 'secondary' : 'outline'}>{currentProgram.active ? 'Ativo' : 'Inativo'}</Badge>
                  <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs text-muted-foreground">/{currentProgram.slug}</span>
                </div>
                <h2 id="program-detail-title" className="mt-2 break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{currentProgram.name}</h2>
              </div>
              {canManage && <Button variant="outline" className="min-h-11 w-full shrink-0 sm:w-auto" onClick={(event) => openProgramEditor(event, currentProgram)}>Editar programa</Button>}
            </article>

            <Tabs value={detailTab} onValueChange={setDetailTab}>
              <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 rounded-lg border border-border bg-muted/50 p-1">
                <TabsTrigger value="dados" className="min-h-11 flex-1 whitespace-normal">Dados públicos</TabsTrigger>
                <TabsTrigger value="horarios" className="min-h-11 flex-1 whitespace-normal">Horários</TabsTrigger>
                <TabsTrigger value="locutores" className="min-h-11 flex-1 whitespace-normal">Locutores</TabsTrigger>
                {(canSchedule || canPublish) && <TabsTrigger value="grade" className="min-h-11 flex-1 whitespace-normal">Grade e publicação</TabsTrigger>}
              </TabsList>

              <TabsContent value="dados" className="mt-4 min-w-0">
                <section className={`${panel} space-y-4`} aria-labelledby="program-public-data-title">
                  <div>
                    <h3 id="program-public-data-title" className="font-display text-lg font-bold">Informações públicas</h3>
                    <p className="mt-1 text-sm text-muted-foreground">Conteúdo publicado no site da rádio para este programa.</p>
                  </div>
                  <div className="grid min-w-0 gap-5 border-t border-border pt-4 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
                    {currentProgram.imageUrl
                      ? <img src={currentProgram.imageUrl} alt={`Imagem do programa ${currentProgram.name}`} className="aspect-video w-full rounded-lg bg-muted object-cover" />
                      : <div className="grid aspect-video w-full place-items-center rounded-lg bg-muted text-muted-foreground"><ImageIcon aria-hidden="true" className="h-8 w-8" /><span className="sr-only">Sem imagem cadastrada</span></div>}
                    <dl className="grid min-w-0 content-start gap-4 sm:grid-cols-2">
                      <div className="min-w-0"><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Nome</dt><dd className="mt-1 break-words font-medium">{currentProgram.name}</dd></div>
                      <div className="min-w-0"><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Endereço curto</dt><dd className="mt-1 break-all font-mono text-sm">/{currentProgram.slug}</dd></div>
                      <div className="min-w-0 sm:col-span-2"><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Descrição</dt><dd className="mt-1 break-words text-sm leading-6">{currentProgram.description || 'Sem descrição cadastrada.'}</dd></div>
                      <div className="min-w-0 sm:col-span-2"><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Apresentadores públicos</dt><dd className="mt-1 break-words text-sm">{currentProgram.presenters?.length ? currentProgram.presenters.join(' · ') : 'Nenhum nome público cadastrado.'}</dd><p className="mt-1 text-xs text-muted-foreground">Esses nomes são exibidos no site e não concedem acesso ao painel.</p></div>
                    </dl>
                  </div>
                </section>
              </TabsContent>

              <TabsContent value="horarios" className="mt-4 min-w-0">
              <section className={`${panel} space-y-4`} aria-labelledby="program-week-title">
                <div className="flex items-start gap-3 border-b border-genesis-border pb-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-accent text-genesis-primary"><Clock3 aria-hidden="true" className="h-5 w-5" /></span>
                  <div className="min-w-0">
                    <h3 id="program-week-title" className="font-display text-lg font-bold">Horários programados</h3>
                    <p className="mt-1 text-sm leading-5 text-muted-foreground">Horário de Brasília. Fim antes do início indica programação que atravessa a madrugada.</p>
                  </div>
                  {canSchedule && <Button className="ml-auto min-h-10 shrink-0" onClick={openNewSlot}>Adicionar horário</Button>}
                </div>

                {detail.data.slots.length === 0 && <p className="rounded-lg bg-genesis-bg p-4 text-sm text-genesis-muted">Nenhum horário cadastrado para este programa.</p>}
                <div className="space-y-2">
                  {detail.data.slots.map((slot) => (
                    <article key={slot.id} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <p className="min-w-36 font-semibold tabular-nums text-foreground">{days[slot.weekday]} <span className="mx-1 text-muted-foreground">·</span> {hhmm(slot.startMinute)}–{hhmm(slot.endMinute)}</p>
                        <p className="min-w-0 break-words text-xs leading-5 text-muted-foreground">Vigência: {slot.validFrom} até {slot.validUntil || 'sem término'}</p>
                        <Badge variant={slot.active ? 'secondary' : 'outline'} className="h-5 px-1.5 text-[10px]">{slot.active ? 'Ativo' : 'Inativo'}</Badge>
                      </div>
                      {canSchedule && (
                        <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                          <Button variant="outline" className="min-h-11" aria-label={`Editar horário de ${days[slot.weekday]}, ${hhmm(slot.startMinute)} às ${hhmm(slot.endMinute)}`} disabled={busy} onClick={(event) => openEditSlot(event, slot)}>Editar horário</Button>
                          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void perform(() => api.saveProgramSlot(selected, { weekday: slot.weekday, startMinute: slot.startMinute, endMinute: slot.endMinute, validFrom: slot.validFrom, validUntil: slot.validUntil, active: !slot.active, version: slot.version }, slot.id), 'Horário atualizado.')}>{slot.active ? 'Desativar' : 'Ativar'}</Button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>

                {canSchedule && (
                  <div className="border-t border-genesis-border pt-4">
                    <h4 className="font-semibold">Pré-visualizar o “No Ar”</h4>
                    <p className="mt-1 text-sm text-genesis-muted">Teste a grade sem alterar o que está publicado.</p>
                    <form className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={async (event) => {
                      event.preventDefault();
                      try {
                        const result = await api.simulateProgramming(new Date(at).toISOString());
                        setSimulation(result.current ? `Programa: ${result.current.name} · ${result.timezone}` : 'Nenhum programa no ar nesse instante.');
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : 'Falha na simulação.');
                      }
                    }}>
                      <Input aria-label="Instante da simulação (horário local do dispositivo)" type="datetime-local" required value={at} onChange={(event) => setAt(event.target.value)} />
                      <Button type="submit" className="w-full sm:w-auto">Simular</Button>
                    </form>
                    {simulation && <p role="status" className="mt-3 rounded-md bg-genesis-surface p-3 text-sm font-medium">{simulation}</p>}
                  </div>
                )}
              </section>
              </TabsContent>

              <TabsContent value="locutores" className="mt-4 min-w-0">
              <section className={`${panel} space-y-4`} aria-labelledby="program-hosts-title">
                <div className="flex items-start gap-3 border-b border-genesis-border pb-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-accent text-genesis-primary"><UsersRound aria-hidden="true" className="h-5 w-5" /></span>
                  <div className="min-w-0">
                    <h3 id="program-hosts-title" className="font-display text-lg font-bold">Locutores vinculados</h3>
                    <p className="mt-1 text-sm leading-5 text-genesis-muted">Vínculos dão acesso operacional conforme as permissões; não alteram o papel da conta.</p>
                  </div>
                </div>
                {detail.data.hosts.length === 0
                  ? <p className="rounded-lg bg-genesis-bg p-4 text-sm text-genesis-muted">Nenhum locutor vinculado a este programa.</p>
                  : <ul className="space-y-2">{detail.data.hosts.map((hostItem) => (
                    <li key={hostItem.adminUserId} className="flex min-w-0 flex-col gap-3 rounded-lg border border-genesis-border p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-genesis-primary">{hostItem.name.slice(0, 1).toUpperCase()}</span>
                        <span className="min-w-0"><span className="block truncate font-semibold">{hostItem.name}</span><span className="mt-1 block text-xs text-genesis-muted">{hostItem.active ? 'Vínculo ativo' : 'Vínculo inativo'}</span></span>
                      </div>
                      {canHosts && hostItem.active && <Button variant="outline" className="w-full sm:w-auto" disabled={busy} onClick={() => void perform(() => api.saveProgramHost(selected, hostItem.adminUserId, { active: false, validFrom: hostItem.validFrom, validUntil: hostItem.validUntil }), 'Vínculo desativado.')}>Desvincular</Button>}
                    </li>
                  ))}</ul>}

                {canHosts && (
                  <div className="rounded-lg bg-genesis-bg p-3 sm:p-4">
                    <h4 className="font-semibold">Vincular locutor</h4>
                    <p className="mt-1 text-xs leading-5 text-genesis-muted">Escolha uma conta interna e defina o período em que ela poderá operar este programa.</p>
                    <form onSubmit={addHost} className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5 sm:col-span-2">
                        <label id="program-host-label" className="block text-sm font-medium">Usuário ativo</label>
                        <Select required value={host} onValueChange={setHost}>
                          <SelectTrigger id="program-host" aria-labelledby="program-host-label"><SelectValue placeholder="Selecione um usuário" /></SelectTrigger>
                          <SelectContent>{candidates.data?.items.map((candidate) => <SelectItem value={candidate.id} key={candidate.id}>{candidate.name}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <Field label="Início do vínculo" htmlFor="host-from"><Input id="host-from" type="datetime-local" required value={hostFrom} onChange={(event) => setHostFrom(event.target.value)} /></Field>
                      <Field label="Fim do vínculo (opcional)" htmlFor="host-until"><Input id="host-until" type="datetime-local" value={hostUntil} onChange={(event) => setHostUntil(event.target.value)} /></Field>
                      <p className="text-xs leading-5 text-genesis-muted sm:col-span-2">Horário local deste dispositivo, convertido para UTC.</p>
                      <div className="sm:col-span-2"><Button className="min-h-11 w-full sm:w-auto" disabled={busy || !host} type="submit">Salvar vínculo</Button></div>
                      {candidates.isError && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{candidates.error.message}</p>}
                    </form>
                  </div>
                )}
              </section>
              </TabsContent>

              {(canSchedule || canPublish) && (
                <TabsContent value="grade" className="mt-4 min-w-0 space-y-4">
                  <ProgrammingPublicationPanel enabled={canPublish} />
                  <ProgrammingWeek enabled={canSchedule} onSelect={(id) => selectProgram(id, 'horarios')} />
                  <ProgrammingOverridesPanel enabled={canSchedule} programs={programItems} />
                </TabsContent>
              )}
            </Tabs>
          </section>
        )}
        </div>
        </div>

        <Dialog open={editing !== undefined} onOpenChange={(open) => { if (!open) setEditing(undefined); }}>
          <DialogContent className="max-h-[90svh] max-w-3xl overflow-y-auto" onCloseAutoFocus={(event) => { event.preventDefault(); programDialogTrigger.current?.focus(); }}>
            <DialogHeader>
              <DialogTitle>{editing ? 'Editar programa' : 'Novo programa'}</DialogTitle>
              <DialogDescription>Cadastre a apresentação pública do programa. Salvar não publica automaticamente no institucional.</DialogDescription>
            </DialogHeader>
            {editing !== undefined && <ProgramForm key={editing?.id ?? 'new'} initial={editing} busy={busy} save={async (input) => {
              if (await perform(() => api.saveProgram(input, editing?.id), 'Programa salvo.')) setEditing(undefined);
            }} />}
          </DialogContent>
        </Dialog>

        <Dialog open={slotDialogOpen} onOpenChange={(open) => { setSlotDialogOpen(open); if (!open) setEditingSlot(null); }}>
          <DialogContent className="max-h-[90svh] max-w-xl overflow-y-auto" onCloseAutoFocus={(event) => { event.preventDefault(); slotDialogTrigger.current?.focus(); }}>
            <DialogHeader>
              <DialogTitle>{editingSlot ? 'Editar horário' : 'Adicionar horários'}</DialogTitle>
              <DialogDescription>{editingSlot ? 'Ajuste este dia e período, incluindo a vigência do registro.' : 'Selecione os dias e o período recorrente. A grade publicada só muda após uma ação de publicação autorizada.'}</DialogDescription>
            </DialogHeader>
            {!editingSlot && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Dias da recorrência</legend>
                <div className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-3">
                  {days.map((label, index) => (
                    <label key={label} className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-background px-3 text-sm">
                      <input className="size-4 accent-primary" type="checkbox" checked={weekdays.includes(index)} onChange={(event) => setWeekdays((current) => event.target.checked ? [...current, index].sort((a, b) => a - b) : current.filter((day) => day !== index))} />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <form onSubmit={addSlot} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
              {editingSlot && (
                <div className="space-y-1.5 sm:col-span-2">
                  <label id="slot-day-label" className="block text-sm font-medium">Dia</label>
                  <Select value={String(weekday)} onValueChange={(value) => setWeekday(Number(value))}>
                    <SelectTrigger id="slot-day" aria-labelledby="slot-day-label"><SelectValue /></SelectTrigger>
                    <SelectContent>{days.map((day, index) => <SelectItem key={day} value={String(index)}>{day}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              <Field label="Início" htmlFor="slot-start"><Input id="slot-start" type="time" required value={start} onChange={(event) => setStart(event.target.value)} /></Field>
              <Field label="Fim" htmlFor="slot-end"><Input id="slot-end" type="time" required value={end} onChange={(event) => setEnd(event.target.value)} /></Field>
              <Field label="Vigência inicial" htmlFor="slot-from"><Input id="slot-from" type="date" required value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
              <Field label="Vigência final (opcional)" htmlFor="slot-until"><Input id="slot-until" type="date" min={from} value={until} onChange={(event) => setUntil(event.target.value)} /></Field>
              <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
                <Button className="min-h-11" variant="outline" type="button" onClick={() => { setSlotDialogOpen(false); setEditingSlot(null); }}>Cancelar</Button>
                <Button className="min-h-11" disabled={busy || (!editingSlot && weekdays.length === 0)} type="submit">{editingSlot ? 'Salvar horário' : 'Adicionar horários'}</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </AppShell>
  );
}
