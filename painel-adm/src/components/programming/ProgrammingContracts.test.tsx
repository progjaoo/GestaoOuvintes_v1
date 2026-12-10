import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { ProgramsPage } from '@/pages/ProgramsPage';
import { api } from '@/services/api';

const state = vi.hoisted(() => ({ permissions: ['program.read', 'schedule.manage'] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'actor', permissions: state.permissions } }) }));
vi.mock('@/components/layout/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  PageHeader: ({ title, actions }: { title: string; actions: ReactNode }) => <header><h1>{title}</h1>{actions}</header>,
}));

const program = { id: 'program', name: 'Programa teste', slug: 'teste', description: 'Teste', active: true, version: 1 };
const overnightSlot = {
  id: 'overnight-slot', weekday: 5, startMinute: 1320, endMinute: 120,
  validFrom: '2026-12-08', validUntil: '2027-03-31', active: false, version: 9,
};

function renderPage() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProgramsPage /></QueryClientProvider>);
}

async function openScheduleTab() {
  fireEvent.click(await screen.findByRole('button', { name: /Programa teste/ }));
  const tab = await screen.findByRole('tab', { name: 'Horários' });
  tab.focus();
  fireEvent.click(tab);
}

beforeEach(() => {
  state.permissions = ['program.read', 'schedule.manage'];
  vi.spyOn(api, 'listPrograms').mockResolvedValue({ items: [program], nextCursor: null });
  vi.spyOn(api, 'getProgram').mockResolvedValue({ program, slots: [], hosts: [] });
  vi.spyOn(api, 'eligibleProgramHosts').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'programmingWeek').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'listProgrammingOverrides').mockResolvedValue({ items: [] });
  vi.spyOn(api, 'programmingPublication').mockResolvedValue({ enabled: true, publication: null });
});

describe('Programming operation contracts', () => {
  it('preserves an overnight interval and version when editing a slot', async () => {
    vi.mocked(api.getProgram).mockResolvedValue({ program, slots: [overnightSlot], hosts: [] });
    const save = vi.spyOn(api, 'saveProgramSlot').mockResolvedValue(overnightSlot);

    renderPage();
    await openScheduleTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar horário de Sexta, 22:00 às 02:00' }));
    expect(await screen.findByRole('dialog', { name: 'Editar horário' })).toBeVisible();
    expect(screen.getByLabelText('Início')).toHaveValue('22:00');
    expect(screen.getByLabelText('Fim')).toHaveValue('02:00');
    fireEvent.change(screen.getByLabelText('Vigência final (opcional)'), { target: { value: '2027-04-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar horário' }));

    await waitFor(() => expect(save).toHaveBeenCalledWith('program', {
      weekday: 5, startMinute: 1320, endMinute: 120, validFrom: '2026-12-08',
      validUntil: '2027-04-30', active: false, version: 9,
    }, 'overnight-slot'));
  });

  it('keeps the recurring draft open after a version conflict and does not publish', async () => {
    const save = vi.spyOn(api, 'saveProgramSlotsBatch').mockRejectedValue(new Error('Conflito 409: recarregue a grade.'));
    const publish = vi.spyOn(api, 'publishProgramming');
    const reportError = vi.spyOn(toast, 'error');

    renderPage();
    await openScheduleTab();
    const addButton = await screen.findByRole('button', { name: 'Adicionar horário' });
    fireEvent.click(addButton);
    await screen.findByRole('dialog', { name: 'Adicionar horários' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Terça' }));
    fireEvent.change(screen.getByLabelText('Vigência inicial'), { target: { value: '2026-12-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar horários' }));

    await waitFor(() => expect(reportError).toHaveBeenCalledWith('Conflito 409: recarregue a grade.'));
    expect(save).toHaveBeenCalledWith('program', [1, 2], {
      weekday: 1, startMinute: 300, endMinute: 570, validFrom: '2026-12-15', validUntil: null, active: true,
    });
    expect(screen.getByRole('dialog', { name: 'Adicionar horários' })).toBeVisible();
    expect(screen.getByLabelText('Vigência inicial')).toHaveValue('2026-12-15');
    expect(screen.getByRole('checkbox', { name: 'Terça' })).toBeChecked();
    expect(publish).not.toHaveBeenCalled();
  });
});
