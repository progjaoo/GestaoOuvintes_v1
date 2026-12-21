import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/services/api';
import { MusicRequestsPage } from './MusicRequestsPage';
import App from '@/App';

const auth = vi.hoisted(() => ({ user: { id: 'operator', permissions: ['music_request.read'] as string[] } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: auth.user, isAuthenticated: true, isRestoring: false }) }));
vi.mock('@/components/layout/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  PageHeader: ({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) => <header><h1>{title}</h1><p>{description}</p>{actions}</header>,
}));

const item = {
  id: '0b1a0000-0000-4000-8000-000000000001', receipt: '88-AB12CD34', songTitle: 'Lugar Secreto', artist: 'Gabriela Rocha',
  message: 'Ofereço à minha família', programName: null, status: 'received' as const, createdAt: '2026-12-17T12:00:00.000Z',
  name: 'Ouvinte de teste', neighborhood: 'Centro', city: 'Volta Redonda',
};
const response = { items: [item], page: 1, pageSize: 20, total: 1 };

function open(app = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/ouvintes/pedidos-musicais']}>{app ? <App /> : <MusicRequestsPage />}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  auth.user = { id: 'operator', permissions: ['music_request.read'] };
  vi.spyOn(api, 'listMusicRequests').mockResolvedValue(response);
  vi.spyOn(api, 'getMusicRequestPolicy').mockResolvedValue({ requestsPerWindow: 1, windowSeconds: 3600, updatedAt: null });
  vi.spyOn(api, 'setMusicRequestStatus').mockResolvedValue({ id: item.id, status: 'reviewing', changed: true });
  vi.spyOn(api, 'prepareMusicRequestHandoff').mockResolvedValue({ text: 'Prévia segura', count: 1 });
  vi.spyOn(api, 'updateMusicRequestPolicy').mockResolvedValue({ requestsPerWindow: 1, windowSeconds: 3600, updatedAt: null });
});
afterEach(() => vi.restoreAllMocks());

describe('Pedidos de música', () => {
  it('opens the policy modal without changing the saved limit', async () => {
    auth.user = { id: 'operator', permissions: ['music_request.read', 'music_request.policy.manage'] };
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Limite de pedidos' }));
    expect(await screen.findByRole('dialog', { name: 'Limite de pedidos' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.updateMusicRequestPolicy).not.toHaveBeenCalled();
  });
  it('denies route access without the dedicated read permission', async () => {
    auth.user = { id: 'operator', permissions: [] };
    open(true);
    expect(await screen.findByRole('heading', { name: 'Acesso não autorizado' })).toBeVisible();
    expect(api.listMusicRequests).not.toHaveBeenCalled();
  });

  it('shows only the minimum listener projection to readers', async () => {
    open();
    expect(await screen.findByText('Ouvinte de teste')).toBeVisible();
    expect(screen.getByText('88-AB12CD34')).toBeVisible();
    expect(screen.queryByText(/CPF|telefone|e-mail/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /marcar como atendido/i })).not.toBeInTheDocument();
  });

  it('lets a manager mark a request for review only after an explicit action', async () => {
    auth.user = { id: 'operator', permissions: ['music_request.read', 'music_request.manage'] };
    open();
    fireEvent.click(await screen.findByRole('button', { name: /ver pedido 88-AB12CD34/i }));
    fireEvent.click(await screen.findByRole('button', { name: /marcar em análise/i }));
    await waitFor(() => expect(api.setMusicRequestStatus).toHaveBeenCalledWith(item.id, 'reviewing'));
  });
});
