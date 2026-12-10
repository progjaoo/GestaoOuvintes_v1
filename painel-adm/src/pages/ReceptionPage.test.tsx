import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/services/api';
import App from '@/App';
import { ReceptionPage } from './ReceptionPage';

const auth = vi.hoisted(() => ({ user: { id: 'reception-a', permissions: ['promotion.operations.read', 'poll.handoff.read'] } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ ...auth, isAuthenticated: true, isRestoring: false }) }));
vi.mock('@/components/layout/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  PageHeader: ({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) => <header><h1>{title}</h1><p>{description}</p>{actions}</header>,
}));

const campaign = { id: 'campaign-a', name: 'Sorteio de livros', title: 'Sorteio de livros', status: 'active', startsAt: '2026-12-01T00:00:00Z', endsAt: null, entryCount: 1 };
const poll = { id: 'poll-a', programId: 'program-a', programName: 'Bom Dia 88', question: 'Qual opção?', state: 'published' as const, startsAt: '2026-12-07T10:00:00Z', endsAt: '2026-12-07T11:00:00Z' };
const submissions = [
  { id: 'submission-a', displayName: 'Ana', neighborhood: 'Centro', optionText: 'Opção real A', message: 'Primeira mensagem', state: 'received' as const },
  { id: 'submission-b', displayName: 'Ana', neighborhood: 'Centro', optionText: 'Opção real B', message: 'Segunda mensagem', state: 'received' as const },
];
const pagination = { page: 1, pageSize: 20, total: 1, totalPages: 1 };

function open(path = '/recepcao', app = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{app ? <App /> : <ReceptionPage />}</MemoryRouter></QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, refresh: () => view.rerender(tree()) };
}

beforeEach(() => {
  auth.user = { id: 'reception-a', permissions: ['promotion.operations.read', 'poll.handoff.read'] };
  vi.spyOn(api, 'listReceptionPromotions').mockResolvedValue({ items: [campaign], pagination });
  vi.spyOn(api, 'listReceptionEntries').mockResolvedValue({ items: [{ receipt: 'receipt-a', registrationNumber: '001', acceptedAt: '2026-12-07T10:00:00Z', status: 'eligible', listener: { id: 'listener-a', name: 'Pessoa sintética', neighborhood: 'Centro', city: 'Cidade' } }], pagination });
  vi.spyOn(api, 'listReceptionPolls').mockResolvedValue({ items: [poll], nextCursor: null });
  vi.spyOn(api, 'listReceptionPollSubmissions').mockResolvedValue({ items: submissions, nextCursor: null });
  vi.spyOn(api, 'preparePollHandoff').mockResolvedValue({ items: submissions, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
});
afterEach(() => vi.restoreAllMocks());

describe('Recepção', () => {
  it('allows a poll-only reader through the route and keeps registrations inaccessible', async () => {
    auth.user = { id: 'poll-reader', permissions: ['poll.handoff.read'] };
    open('/recepcao', true);
    expect(await screen.findByRole('heading', { name: 'Recepção' })).toBeVisible();
    expect(await screen.findByRole('button', { name: /Bom Dia 88.*Qual opção/ })).toBeVisible();
    expect(api.listReceptionPolls).toHaveBeenCalled();
    expect(api.listReceptionPromotions).not.toHaveBeenCalled();
  });

  it('rejects direct route access without either reception capability', async () => {
    auth.user = { id: 'no-reception', permissions: [] };
    open('/recepcao', true);
    expect(await screen.findByRole('heading', { name: 'Acesso não autorizado' })).toBeVisible();
    expect(api.listReceptionPolls).not.toHaveBeenCalled();
    expect(api.listReceptionPromotions).not.toHaveBeenCalled();
  });

  it('consulta inscrições pela API restrita e não exibe dados de contato', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Recepção' })).toBeVisible();
    expect(await screen.findByText('Pessoa sintética')).toBeVisible();
    expect(api.listReceptionPromotions).toHaveBeenCalledWith({ page: 1, pageSize: 50 }, expect.any(AbortSignal));
    expect(api.listReceptionEntries).toHaveBeenCalledWith('campaign-a', { page: 1, pageSize: 20 }, expect.any(AbortSignal));
    expect(screen.queryByText(/telefone|e-mail|CPF/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /conferência e entregas/i })).toHaveAttribute('href', '/recepcao/operacoes?queue=verification');
  });

  it('paginates the authorized sweepstake list beyond the first page', async () => {
    vi.mocked(api.listReceptionPromotions)
      .mockResolvedValueOnce({ items: [campaign], pagination: { page: 1, pageSize: 50, total: 51, totalPages: 2 } })
      .mockResolvedValueOnce({ items: [{ ...campaign, id: 'campaign-b', name: 'Sorteio 51', title: 'Sorteio 51' }], pagination: { page: 2, pageSize: 50, total: 51, totalPages: 2 } });
    open();
    expect(await screen.findByRole('option', { name: 'Sorteio de livros' })).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: 'Próxima' }));
    expect(await screen.findByRole('option', { name: 'Sorteio 51' })).toBeVisible();
    expect(api.listReceptionPromotions).toHaveBeenLastCalledWith({ page: 2, pageSize: 50 }, expect.any(AbortSignal));
    expect(api.listReceptionEntries).toHaveBeenLastCalledWith('campaign-b', { page: 1, pageSize: 20 }, expect.any(AbortSignal));
  });

  it('mantém submissões iguais como seleções distintas e copia somente a prévia manual', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Enquetes' }));
    const pollButton = await screen.findByRole('button', { name: /Bom Dia 88.*Qual opção/ });
    fireEvent.click(pollButton);
    const checks = await screen.findAllByRole('checkbox');
    expect(checks).toHaveLength(2);
    fireEvent.click(checks[0]);
    fireEvent.click(checks[1]);
    fireEvent.click(screen.getByRole('button', { name: /Gerar prévia/ }));
    const preview = await screen.findByRole('region', { name: 'Prévia para os locutores' });
    expect(preview).toHaveTextContent('Primeira mensagem');
    expect(preview).toHaveTextContent('Segunda mensagem');
    expect(api.preparePollHandoff).toHaveBeenCalledWith('poll-a', { submissionIds: ['submission-a', 'submission-b'] });
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /copiar texto para whatsapp/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain('Resposta: Opção real A');
    expect(writeText.mock.calls[0][0]).toContain('PARTICIPAÇÃO 02');
    expect(await screen.findByText(/Texto copiado.*não foi enviado/i)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Prévia para os locutores' })).not.toBeInTheDocument();
  });

  it('limpa a seleção e a prévia ao trocar de enquete', async () => {
    vi.mocked(api.listReceptionPolls).mockResolvedValue({ items: [poll, { ...poll, id: 'poll-b', programName: 'Fim da Tarde', question: 'Outra pergunta?' }], nextCursor: null });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Enquetes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Bom Dia 88.*Qual opção/ }));
    fireEvent.click((await screen.findAllByRole('checkbox'))[0]);
    fireEvent.click(screen.getByRole('button', { name: /Gerar prévia/ }));
    expect(await screen.findByRole('region', { name: 'Prévia para os locutores' })).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: /Fim da Tarde.*Outra pergunta/ }));
    expect(screen.queryByRole('region', { name: 'Prévia para os locutores' })).not.toBeInTheDocument();
    const checks = await screen.findAllByRole('checkbox');
    expect(checks.every(check => !(check as HTMLInputElement).checked)).toBe(true);
  });

  it('apaga a prévia e a seleção ao expirar', async () => {
    let expirePreview: (() => void) | undefined;
    const schedule = window.setTimeout.bind(window);
    vi.spyOn(window, 'setTimeout').mockImplementation((handler, timeout, ...args) => {
      if (typeof handler === 'function' && (timeout ?? 0) >= 60_000) expirePreview = () => handler(...args);
      return schedule(handler, timeout, ...args);
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Enquetes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Bom Dia 88.*Qual opção/ }));
    const check = (await screen.findAllByRole('checkbox'))[0];
    fireEvent.click(check);
    fireEvent.click(screen.getByRole('button', { name: /Gerar prévia/ }));
    expect(await screen.findByRole('region', { name: 'Prévia para os locutores' })).toBeVisible();
    expect(expirePreview).toBeTypeOf('function');
    act(() => expirePreview?.());
    expect(await screen.findByText('A prévia expirou. Selecione novamente.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Prévia para os locutores' })).not.toBeInTheDocument();
    expect(check).not.toBeChecked();
  });

  it('apaga uma seleção quando a API recusa gerar prévia', async () => {
    vi.mocked(api.preparePollHandoff).mockRejectedValueOnce(new Error('internal secret'));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Enquetes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Bom Dia 88.*Qual opção/ }));
    const check = (await screen.findAllByRole('checkbox'))[0];
    fireEvent.click(check);
    fireEvent.click(screen.getByRole('button', { name: /Gerar prévia/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('API recusou a preparação');
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível gerar a prévia');
    expect(screen.getByRole('status')).not.toHaveTextContent('internal secret');
    expect(check).not.toBeChecked();
  });

  it('apaga a prévia se a cópia local falhar e nunca afirma que foi enviada', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('clipboard denied'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Enquetes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Bom Dia 88.*Qual opção/ }));
    fireEvent.click((await screen.findAllByRole('checkbox'))[0]);
    fireEvent.click(screen.getByRole('button', { name: /Gerar prévia/ }));
    expect(await screen.findByRole('region', { name: 'Prévia para os locutores' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /copiar texto para whatsapp/i }));
    expect(await screen.findByText('Não foi possível copiar. A prévia foi apagada; tente novamente.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Prévia para os locutores' })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/enviado|entregue/i);
  });

  it('não permite selecionar mais de dez e limpa dados privados ao trocar o usuário', async () => {
    vi.mocked(api.listReceptionPollSubmissions).mockResolvedValueOnce({
      items: Array.from({ length: 12 }, (_, index) => ({ ...submissions[0], id: `submission-${index}` })), nextCursor: null,
    });
    const view = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Enquetes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Bom Dia 88.*Qual opção/ }));
    const checks = await screen.findAllByRole('checkbox');
    for (const check of checks.slice(0, 10)) fireEvent.click(check);
    expect(checks.slice(10).every((check) => (check as HTMLInputElement).disabled)).toBe(true);
    auth.user = { id: 'reception-b', permissions: ['promotion.operations.read', 'poll.handoff.read'] };
    view.refresh();
    await act(async () => {});
    expect(screen.queryByText('Primeira mensagem')).not.toBeInTheDocument();
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
});
