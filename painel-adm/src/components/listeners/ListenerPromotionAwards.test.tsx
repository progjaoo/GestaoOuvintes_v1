import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { ListenerPromotionAwards } from "./ListenerPromotionAwards";
import { api, ApiError } from "@/services/api";
import type { PromotionOperation, PromotionOperationsResponse } from "@/types/promotion-operations";
const auth = vi.hoisted(() => ({ user: { id: "operator", permissions: ["campaign.read", "listener.read", "promotion.prize.read"] as string[] } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
const row = { id: "22222222-2222-4222-8222-222222222222", campaign: { id: "11111111-1111-4111-8111-111111111111", title: "Promoção do perfil", slug: "teste" }, prize: { title: "Kit", pickupDeadline: "2099-01-01T00:00:00Z" }, registrationNumber: "000123", status: "replaced", allocatedAt: "2026-11-23T00:00:00Z", listener: { name: "Pessoa exata", neighborhood: "Centro", city: "Cidade" }, contact: { phone: "24999998888", email: "private@example.test" } } as PromotionOperation;
const response: PromotionOperationsResponse = { enabled: true, data: [row], pagination: { page: 1, pageSize: 20, total: 21, totalPages: 2 } };
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let listenerId = "profile-exact";
  const tree = () => <QueryClientProvider client={client}><MemoryRouter><ListenerPromotionAwards listenerId={listenerId} actorScope={JSON.stringify(auth.user)} /></MemoryRouter></QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, update: (nextId = listenerId) => { listenerId = nextId; view.rerender(tree()); } };
}
beforeEach(() => {
  auth.user.permissions = ["campaign.read", "listener.read", "promotion.prize.read"];
  vi.spyOn(api, "getListenerPromotionAwards").mockImplementation(async (_id, filters) => ({ ...response, pagination: { ...response.pagination, page: filters?.page ?? 1 } }));
});
it("queries exact profile id, preserves replaced history and uses ID-only operation links", async () => {
  open();
  expect(await screen.findByText("Promoção do perfil")).toBeVisible();
  expect(api.getListenerPromotionAwards).toHaveBeenCalledWith("profile-exact", { page: 1, pageSize: 20 }, expect.any(AbortSignal));
  expect(screen.getByText("Substituído por suplente")).toBeVisible();
  expect(screen.getByRole("link", { name: /Abrir operação/ })).toHaveAttribute("href", `/campanhas/operacao?awardCampaign=${row.campaign.id}&award=${row.id}`);
  expect(document.body).not.toHaveTextContent("private@example.test");
  expect(document.body).not.toHaveTextContent("24999998888");
  expect(screen.getByText(/Sem associação por CPF, telefone ou votos/)).toBeVisible();
});
it.each([[["listener.read"]], [["campaign.read", "listener.read"]], [["participation.read"]]])("does not query or render prize history with insufficient grants %j", (permissions) => {
  auth.user.permissions = permissions;
  open();
  expect(api.getListenerPromotionAwards).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", { name: "Histórico de prêmios do perfil" })).not.toBeInTheDocument();
});
it("paginates independently and resets on a different exact profile", async () => {
  const view = open();
  fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
  await waitFor(() => expect(api.getListenerPromotionAwards).toHaveBeenLastCalledWith("profile-exact", { page: 2, pageSize: 20 }, expect.any(AbortSignal)));
  view.update("profile-other");
  await waitFor(() => expect(api.getListenerPromotionAwards).toHaveBeenLastCalledWith("profile-other", { page: 1, pageSize: 20 }, expect.any(AbortSignal)));
});
it("hides stale history on 403 and retries without leaking backend messages", async () => {
  const view = open();
  await screen.findByText("Pessoa exata");
  vi.mocked(api.getListenerPromotionAwards).mockRejectedValue(new ApiError(403, "FORBIDDEN", "private diagnostics"));
  await view.client.refetchQueries({ queryKey: ["listener-promotion-awards"] });
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível consultar");
  expect(screen.queryByText("Pessoa exata")).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("private diagnostics");
  view.unmount();
  await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
});
it("shows empty historical results only after successful response", async () => {
  vi.mocked(api.getListenerPromotionAwards).mockResolvedValue({ enabled: false, data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
  open();
  expect(await screen.findByText("Nenhum prêmio alocado a este perfil.")).toBeVisible();
  expect(screen.getByText(/Consulta histórica/)).toBeVisible();
});
