import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/services/api";
import { CampaignsPage } from "./CampaignsPage";

const state = vi.hoisted(() => ({ permissions: ["campaign.read"] }));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "reader", permissions: state.permissions } }),
}));

vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  PageHeader: ({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) => (
    <header><h1>{title}</h1>{description && <p>{description}</p>}{actions}</header>
  ),
}));

const campaign = {
  id: "campaign-1",
  slug: "cadastro-88",
  name: "Cadastro de ouvintes 88",
  title: "Participe da Rádio 88 FM",
  description: "Campanha para atualização do cadastro de ouvintes.",
  status: "active" as const,
  type: "registration" as const,
  startsAt: "2026-12-10T12:00:00.000Z",
  endsAt: null,
  privacyNoticeVersion: "2026-12-01",
  privacyNoticeUrl: "/privacidade",
  termsUrl: null,
  createdAt: "2026-12-09T12:00:00.000Z",
  updatedAt: "2026-12-09T12:00:00.000Z",
};

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CampaignsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.permissions = ["campaign.read"];
  vi.spyOn(api, "listCampaigns").mockResolvedValue({ items: [campaign] });
  vi.spyOn(api, "listCampaignPlacements").mockResolvedValue({ items: [] });
});

describe("Campanhas", () => {
  it("apresenta as campanhas numa tabela administrativa acessível", async () => {
    renderPage();

    expect(await screen.findByRole("table", { name: "Campanhas" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Campanha" })).toBeVisible();
    expect(screen.getByRole("cell", { name: /Cadastro de ouvintes 88/ })).toBeVisible();
    expect(screen.getByRole("cell", { name: /Participe da Rádio 88 FM/ })).toBeVisible();
  });

  it("mantém ações de escrita escondidas para o perfil somente leitura", async () => {
    renderPage();

    await screen.findByRole("table", { name: "Campanhas" });
    expect(screen.queryByRole("button", { name: "Nova campanha" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Publicar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Editar/ })).not.toBeInTheDocument();
  });

  it("mantém o filtro de vigência sem alterar o payload de campanha", async () => {
    renderPage();
    await screen.findByRole("table", { name: "Campanhas" });

    fireEvent.click(screen.getByRole("button", { name: "Vigentes hoje" }));

    await waitFor(() => expect(api.listCampaigns).toHaveBeenLastCalledWith(expect.objectContaining({ activeToday: true })));
  });
});
