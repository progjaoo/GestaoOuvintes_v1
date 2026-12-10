import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/services/api';
import { Button } from '@/components/ui/shadcn/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/shadcn/dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/shadcn/input';
import { Select } from '@/components/ui/Select';
import type { OverrideInput, ProgrammingOverride, RadioProgram } from '@/types/programming';

const localDateTime = (value: string) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function ProgrammingOverridesPanel({ enabled, programs }: { enabled: boolean; programs: RadioProgram[] }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<ProgrammingOverride | null | undefined>();
  const [busy, setBusy] = useState(false);
  const dialogTrigger = useRef<HTMLButtonElement | null>(null);
  const query = useQuery({
    queryKey: ['programming-overrides'],
    queryFn: api.listProgrammingOverrides,
    enabled,
    refetchOnWindowFocus: false,
  });

  if (!enabled) return null;

  async function save(input: OverrideInput, id?: string) {
    setBusy(true);
    try {
      await api.saveProgrammingOverride(input, id);
      await client.invalidateQueries({ queryKey: ['programming-overrides'] });
      await client.invalidateQueries({ queryKey: ['programming-publication'] });
      toast.success('Exceção salva. Publique a grade para atualizar o site.');
      setEditing(undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="program-overrides-title" className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="program-overrides-title" className="font-display text-xl font-bold">Exceções e programas especiais</h2>
          <p className="mt-1 text-sm text-muted-foreground">Substitua um programa ou interrompa a grade em um período. Exceções têm prioridade sobre a semana padrão.</p>
        </div>
        <Button className="min-h-11 shrink-0" onClick={(event) => { dialogTrigger.current = event.currentTarget; setEditing(null); }}>Nova exceção</Button>
      </div>

      {query.isPending && <p role="status" className="py-4 text-sm text-muted-foreground">Carregando exceções…</p>}
      {query.isError && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{query.error.message}</p>}
      {!query.isPending && !query.isError && query.data?.items.length === 0 && (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma exceção cadastrada.</p>
      )}
      {query.data?.items.map((item) => (
        <article key={item.id} className="flex min-w-0 flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="font-semibold">{item.programName ?? 'Interrupção da programação'}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {new Date(item.startsAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} até {new Date(item.endsAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} · {item.active ? 'Ativa' : 'Inativa'}
            </p>
            <p className="mt-1 text-sm">{item.reason}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
            <Button className="min-h-11" variant="outline" onClick={(event) => { dialogTrigger.current = event.currentTarget; setEditing(item); }}>Editar exceção</Button>
            <Button className="min-h-11" variant="outline" disabled={busy} onClick={() => void save({
              programId: item.programId,
              startsAt: item.startsAt,
              endsAt: item.endsAt,
              reason: item.reason,
              active: !item.active,
              version: item.version,
            }, item.id)}>{item.active ? 'Desativar' : 'Ativar'}</Button>
          </div>
        </article>
      ))}

      <Dialog open={editing !== undefined} onOpenChange={(open) => { if (!open) setEditing(undefined); }}>
        <DialogContent className="max-h-[90svh] max-w-xl overflow-y-auto" onCloseAutoFocus={(event) => { event.preventDefault(); dialogTrigger.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar exceção' : 'Nova exceção'}</DialogTitle>
            <DialogDescription>Use o horário local do dispositivo. Os instantes são salvos em UTC e exibidos no site no horário de Brasília.</DialogDescription>
          </DialogHeader>
          {editing !== undefined && <OverrideForm key={editing?.id ?? 'new'} initial={editing} programs={programs} busy={busy} save={(input) => save(input, editing?.id)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function OverrideForm({ initial, programs, busy, save }: {
  initial: ProgrammingOverride | null;
  programs: RadioProgram[];
  busy: boolean;
  save: (input: OverrideInput) => Promise<void>;
}) {
  const [programId, setProgram] = useState(initial?.programId ?? '');
  const [start, setStart] = useState(initial ? localDateTime(initial.startsAt) : '');
  const [end, setEnd] = useState(initial ? localDateTime(initial.endsAt) : '');
  const [reason, setReason] = useState(initial?.reason ?? '');

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save({
      programId: programId || null,
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
      reason,
      active: initial?.active ?? true,
      ...(initial ? { version: initial.version } : {}),
    });
  }

  return (
    <form className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={submit}>
      <Field className="sm:col-span-2" label="Programa especial" htmlFor="override-program">
        <Select id="override-program" value={programId} onChange={(event) => setProgram(event.target.value)}>
          <option value="">Interromper a grade (sem programa no ar)</option>
          {programs.map((program) => <option key={program.id} value={program.id}>{program.name}</option>)}
        </Select>
      </Field>
      <Field label="Início da exceção" htmlFor="override-start"><Input id="override-start" type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)} /></Field>
      <Field label="Fim da exceção" htmlFor="override-end"><Input id="override-end" type="datetime-local" min={start} required value={end} onChange={(event) => setEnd(event.target.value)} /></Field>
      <Field className="sm:col-span-2" label="Justificativa interna (não aparece no site)" htmlFor="override-reason"><Input id="override-reason" minLength={5} maxLength={500} required value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
      <div className="flex justify-end sm:col-span-2"><Button className="min-h-11 w-full sm:w-auto" type="submit" disabled={busy}>Salvar exceção</Button></div>
    </form>
  );
}
