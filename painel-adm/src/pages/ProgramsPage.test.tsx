import type { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { ProgramsPage } from './ProgramsPage';
import { api } from '@/services/api';
const state = vi.hoisted(() => ({ permissions: ['program.read', 'program.manage', 'schedule.manage', 'program.host.manage'] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'actor', permissions: state.permissions } }) }));
vi.mock('@/components/layout/AppShell', () => ({ AppShell: ({ children }: {
        children: ReactNode;
    }) => <main>{children}</main>, PageHeader: ({ title, actions }: {
        title: string;
        actions: ReactNode;
    }) => <header><h1>{title}</h1>{actions}</header> }));
const program = { id: 'program', name: 'Programa teste', slug: 'teste', description: 'Teste', active: true, version: 1 };
const slot = { id: 'slot-1', weekday: 1, startMinute: 300, endMinute: 570, validFrom: '2026-12-08', validUntil: null, active: true, version: 9 };
function open() { return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProgramsPage /></QueryClientProvider>); }
async function clickTab(name: string) {
    const tab = await screen.findByRole('tab', { name });
    tab.focus();
    fireEvent.click(tab);
    return tab;
}
beforeEach(() => {
    state.permissions = ['program.read', 'program.manage', 'schedule.manage', 'program.host.manage'];
    vi.spyOn(api,'programmingWeek').mockResolvedValue({items:[]});
    vi.spyOn(api,'listProgrammingOverrides').mockResolvedValue({items:[]});
    vi.spyOn(api,'programmingPublication').mockResolvedValue({enabled:true,publication:null});
    vi.spyOn(api, 'listPrograms').mockResolvedValue({ items: [program], nextCursor: null });
    vi.spyOn(api, 'getProgram').mockResolvedValue({ program, slots: [], hosts: [] });
    vi.spyOn(api, 'eligibleProgramHosts').mockResolvedValue({ items: [] });
    vi.spyOn(api, 'saveProgram').mockResolvedValue(program);
});
describe('Programas e grade', () => {
    it('loads details without granting management to read-only profiles', async () => {
        state.permissions = ['program.read'];
        open();
        fireEvent.click(await screen.findByRole('button', { name: /Programa teste/ }));
        const scheduleTab = await screen.findByRole('tab', { name: 'Horários' });
        expect(scheduleTab).toBeVisible();
        scheduleTab.focus();
        fireEvent.click(scheduleTab);
        expect(await screen.findByRole('heading', { name: 'Horários programados' })).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Novo programa' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Adicionar horário' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Salvar vínculo' })).not.toBeInTheDocument();
        expect(api.eligibleProgramHosts).not.toHaveBeenCalled();
    });
    it('creates a program through the existing dialog', async () => {
        open();
        fireEvent.click(screen.getByRole('button', { name: 'Novo programa' }));
        fireEvent.change(screen.getByLabelText('Nome do programa'), { target: { value: 'Novo programa' } });
        fireEvent.change(screen.getByLabelText('Slug'), { target: { value: 'novo-programa' } });
        fireEvent.click(screen.getByRole('button', { name: 'Salvar programa' }));
        await waitFor(() => expect(api.saveProgram).toHaveBeenCalledWith({ name: 'Novo programa', slug: 'novo-programa', description: '', active: true,presenters:[],imageAssetId:null }, undefined));
    });
    it('renders a failed query without fabricating empty data', async () => {
        vi.mocked(api.listPrograms).mockRejectedValue(new Error('API indisponível'));
        open();
        expect(await screen.findByRole('alert')).toHaveTextContent('API indisponível');
    });

    it('submits the simulator and displays the program name', async () => {
        vi.spyOn(api,'simulateProgramming').mockResolvedValue({at:'2026-11-09T09:00:00Z',timezone:'America/Sao_Paulo',current:{programId:'program',name:'Programa teste',source:'weekly'}});
        open();
        fireEvent.click(await screen.findByRole('button', { name: /Programa teste/ }));
        await clickTab('Horários');
        fireEvent.change(await screen.findByLabelText('Instante da simulação (horário local do dispositivo)'),{target:{value:'2026-11-09T06:00'}});
        fireEvent.click(screen.getByRole('button',{name:'Simular'}));
        await waitFor(()=>expect(api.simulateProgramming).toHaveBeenCalled());
        expect(await screen.findByText(/Programa: Programa teste/)).toBeVisible();
    });

    it('keeps weekly operations, exceptions and publication reachable in the detail tabs', async () => {
        state.permissions = ['program.read', 'program.manage', 'schedule.manage', 'program.host.manage', 'programming.publish'];
        open();
        fireEvent.click(await screen.findByRole('button', { name: /Programa teste/ }));

        await clickTab('Grade e publicação');
        expect(await screen.findByRole('heading', { name: 'Visão semanal da grade' })).toBeVisible();
        expect(screen.getByRole('heading', { name: 'Exceções e programas especiais' })).toBeVisible();
        expect(screen.getByRole('heading', { name: 'Publicação no institucional' })).toBeVisible();
    });

    it('adds recurring hours from a dialog without publishing the grade', async () => {
        const saveBatch = vi.spyOn(api, 'saveProgramSlotsBatch').mockResolvedValue({ items: [slot] });
        const publish = vi.spyOn(api, 'publishProgramming');
        open();
        fireEvent.click(await screen.findByRole('button', { name: /Programa teste/ }));
        await clickTab('Horários');
        const addButton = await screen.findByRole('button', { name: 'Adicionar horário' });
        fireEvent.click(addButton);

        const dialog = await screen.findByRole('dialog', { name: 'Adicionar horários' });
        expect(dialog).toBeVisible();
        expect(screen.getByRole('checkbox', { name: 'Segunda' })).toBeChecked();
        fireEvent.click(screen.getByRole('checkbox', { name: 'Terça' }));
        fireEvent.change(screen.getByLabelText('Vigência inicial'), { target: { value: '2026-12-08' } });
        fireEvent.click(screen.getByRole('button', { name: 'Adicionar horários' }));

        await waitFor(() => expect(saveBatch).toHaveBeenCalledWith('program', [1, 2], {
            weekday: 1, startMinute: 300, endMinute: 570, validFrom: '2026-12-08', validUntil: null, active: true,
        }));
        expect(publish).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Adicionar horários' })).not.toBeInTheDocument());
        expect(addButton).toHaveFocus();
    });

    it('edits a slot from the schedule tab preserving its version and active state', async () => {
        vi.mocked(api.getProgram).mockResolvedValue({ program, slots: [slot], hosts: [] });
        const saveSlot = vi.spyOn(api, 'saveProgramSlot').mockResolvedValue(slot);
        const publish = vi.spyOn(api, 'publishProgramming');
        open();
        fireEvent.click(await screen.findByRole('button', { name: /Programa teste/ }));
        await clickTab('Horários');
        fireEvent.click(await screen.findByRole('button', { name: /Editar horário.*Segunda/ }));

        expect(await screen.findByRole('dialog', { name: 'Editar horário' })).toBeVisible();
        fireEvent.change(screen.getByLabelText('Fim'), { target: { value: '11:00' } });
        fireEvent.click(screen.getByRole('button', { name: 'Salvar horário' }));

        await waitFor(() => expect(saveSlot).toHaveBeenCalledWith('program', {
            weekday: 1, startMinute: 300, endMinute: 660, validFrom: '2026-12-08', validUntil: null, active: true, version: 9,
        }, 'slot-1'));
        expect(publish).not.toHaveBeenCalled();
    });
});
