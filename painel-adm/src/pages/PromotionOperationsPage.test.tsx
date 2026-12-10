import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { PromotionOperationsPage } from "./PromotionOperationsPage";
import { api, ApiError } from "@/services/api";
import type { PromotionOperation, PromotionOperationsResponse } from "@/types/promotion-operations";
import type { Campaign } from "@/types/api";
const reads = ["campaign.read", "listener.read", "promotion.prize.read"];
const auth = vi.hoisted(() => ({ user: { id: "operator", permissions: [] as string[] } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ ...auth, isAuthenticated: true, isRestoring: false }) }));
vi.mock("@/components/layout/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>, PageHeader: ({ title, description, actions }: { title: string; description: string; actions: ReactNode }) => <header><h1>{title}</h1><p>{description}</p>{actions}</header> }));
vi.mock("@/components/prizes/PromotionPrizesDialog", () => ({ PromotionPrizesDialog: ({ campaign, initialAwardId, onClose }: { campaign: { id: string; name: string }; initialAwardId: string; onClose: () => void }) => <section role="dialog" aria-label="Operação existente"><p>{campaign.id}</p><p>{initialAwardId}</p><button onClick={onClose}>Fechar operação</button></section> }));
const c = "11111111-1111-4111-8111-111111111111";
const a = "22222222-2222-4222-8222-222222222222";
const p = "33333333-3333-4333-8333-333333333333";
const row: PromotionOperation = { id: a, campaignId: c, campaign: { id: c, slug: "teste", title: "Promoção de teste" }, prizeId: p, drawId: "draw", receipt: "receipt", registrationNumber: "00009007199254740993", version: 1, status: "pending_verification", externalStatus: "pending", documentStatus: "pending", allocatedAt: "2026-11-23T02:30:00Z", allocatedBy: "operator", listener: { name: "Ana Sintética", city: "Cidade teste", neighborhood: "Centro" }, contact: { phone: "24999998888", email: "private@example.test" }, replacementAwardId: null, delivery: null, prize: { id: p, campaignId: c, title: "Prêmio teste", description: "Kit", quantity: 1, availableCount: 0, allocatedCount: 1, frozen: true, version: 1, pickupLocation: "Rádio", pickupAddress: "Endereço comercial", pickupInstructions: "Retirada", pickupDeadline: "2099-01-01T00:00:00Z", allowThirdParty: false, createdAt: "2026-11-23T00:00:00Z", updatedAt: "2026-11-23T00:00:00Z" } };
const result: PromotionOperationsResponse = { enabled: true, data: [row], pagination: { page: 1, pageSize: 20, total: 21, totalPages: 2 } };
function Location() { const location = useLocation(); return <output data-testid="url">{location.pathname}{location.search}</output>; }
function open(path = "/campanhas/operacao", app = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{app ? <App /> : <PromotionOperationsPage />}<Location /></MemoryRouter></QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, update: () => view.rerender(tree()) };
}
beforeEach(() => {
  auth.user = { id: "operator", permissions: reads };
  vi.spyOn(api, "getPromotionOperations").mockResolvedValue(result);
  vi.spyOn(api, "listCampaigns").mockResolvedValue({ items: [{ id: c, name: "Promoção de teste", type: "sweepstake" } as Campaign] });
  vi.spyOn(api, "listReceptionPromotions").mockResolvedValue({ items: [{ id: c, name: "Sorteio de teste", title: "Sorteio de teste", status: "active", startsAt: "2026-11-23T00:00:00Z", endsAt: null, entryCount: 1 }], pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 } });
  vi.spyOn(api, "getPromotionPrizes").mockResolvedValue({ enabled: true, items: [row.prize] });
});
describe("Fila operacional Stage6", () => {
  it("shows readable real rows and Brasilia allocation dates without leaked contacts", async () => {
    open();
    const table = await screen.findByRole("table", { name: "Operação de promoções" });
    expect(within(table).getByText("Ana Sintética")).toBeVisible();
    expect(within(table).getByText("00009007199254740993")).toBeVisible();
    expect(within(table).getByText(/22\/11\/2026/)).toBeVisible();
    expect(screen.getByText(/dias civis de Brasília/)).toBeVisible();
    expect(document.body).not.toHaveTextContent("private@example.test");
    expect(document.body).not.toHaveTextContent("24999998888");
  });
  it.each([[["campaign.read", "listener.read"]], [["campaign.read", "promotion.prize.read"]], [["listener.read", "promotion.prize.read"]], [["participation.read"]]])("guards the real route for missing permissions %j", async (permissions) => {
    auth.user.permissions = permissions;
    open("/campanhas/operacao", true);
    expect(await screen.findByRole("heading", { name: "Acesso não autorizado" })).toBeVisible();
    expect(api.getPromotionOperations).not.toHaveBeenCalled();
  });
  it("allows the reception reader to reach only the restricted verification and delivery route", async () => {
    auth.user = { id: "reception", permissions: ["promotion.operations.read"] };
    open("/recepcao/operacoes?queue=verification", true);
    expect(await screen.findByRole("heading", { name: "Conferência e entregas" })).toBeVisible();
    await screen.findByRole("table", { name: "Operação de promoções" });
    expect(api.listReceptionPromotions).toHaveBeenCalledWith({ page: 1, pageSize: 50 });
    expect(api.listCampaigns).not.toHaveBeenCalled();
  });

  it("hydrates URL filters, paginates preserving them, and resets page on apply", async () => {
    open(`/campanhas/operacao?promotion=${c}&prize=${p}&fromDate=2026-11-01&toDate=2026-11-23&status=impeded&queue=verification&page=2`);
    await screen.findByRole("table");
    expect(api.getPromotionOperations).toHaveBeenLastCalledWith(expect.objectContaining({ campaignId: c, prizeId: p, fromDate: "2026-11-01", toDate: "2026-11-23", status: "impeded", queue: "verification", page: 2, pageSize: 20 }), expect.any(AbortSignal));
    fireEvent.change(screen.getByLabelText("Situação da alocação"), { target: { value: "ready_for_pickup" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar filtros" }));
    await waitFor(() => expect(api.getPromotionOperations).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, campaignId: c, status: "ready_for_pickup" }), expect.any(AbortSignal)));
    expect(screen.getByTestId("url")).not.toHaveTextContent("page=2");
    fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
    await waitFor(() => expect(api.getPromotionOperations).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, fromDate: "2026-11-01" }), expect.any(AbortSignal)));
  });
  it("maps queue links to verification/delivery and omits queue for Todos", async () => {
    open();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("link", { name: "Retirada" }));
    await waitFor(() => expect(api.getPromotionOperations).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, queue: "delivery" }), expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("link", { name: "Conferência" }));
    await waitFor(() => expect(api.getPromotionOperations).toHaveBeenLastCalledWith(expect.objectContaining({ queue: "verification" }), expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("link", { name: "Todos" }));
    await waitFor(() => expect(api.getPromotionOperations).toHaveBeenLastCalledWith(expect.objectContaining({ queue: undefined }), expect.any(AbortSignal)));
  });
  it("opens the existing dialog at the exact award with ID-only deep links and retains filters on close", async () => {
    open("/campanhas/operacao?queue=verification");
    const link = await screen.findByRole("link", { name: /Abrir operação da inscrição/ });
    expect(link.getAttribute("href")).toContain(`award=${a}`);
    expect(link.getAttribute("href")).not.toContain("Ana");
    fireEvent.click(link);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(a)).toBeVisible();
    expect(within(dialog).getByText(c)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Fechar operação" }));
    expect(screen.getByTestId("url")).toHaveTextContent("queue=verification");
    expect(screen.getByTestId("url")).not.toHaveTextContent("award=");
  });
  it("loads a direct award deep link without requiring a current-page row", async () => {
    vi.mocked(api.getPromotionOperations).mockResolvedValue({ ...result, data: [] });
    open(`/campanhas/operacao?awardCampaign=${c}&award=${a}`);
    expect(await screen.findByRole("dialog")).toHaveTextContent(a);
  });
  it("shows loading, empty and historical disabled-gate states without invented counts", async () => {
    let resolve!: (value: PromotionOperationsResponse) => void;
    vi.mocked(api.getPromotionOperations).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    open();
    expect(screen.getByText("Carregando fila operacional...")).toBeVisible();
    expect(screen.queryByText(/Nenhuma alocação/)).not.toBeInTheDocument();
    await act(async () => resolve({ enabled: false, data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } }));
    expect(await screen.findByText(/Nenhuma alocação encontrada/)).toBeVisible();
    expect(screen.getByText(/consulta histórica permanece disponível/)).toBeVisible();
  });
  it("hides stale private rows on a 403 refresh and retries safely", async () => {
    open();
    await screen.findByText("Ana Sintética");
    vi.mocked(api.getPromotionOperations).mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "private diagnostics"));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar fila" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Resultados anteriores foram ocultados");
    expect(screen.queryByText("Ana Sintética")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("private diagnostics");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Ana Sintética")).toBeVisible();
  });
  it("rejects reversed date periods and invalid sensitive URL filters without querying", async () => {
    open("/campanhas/operacao?fromDate=2026-11-23&toDate=2026-11-01");
    expect(screen.getByRole("alert")).toHaveTextContent("data inicial não pode ser posterior");
    expect(api.getPromotionOperations).not.toHaveBeenCalled();
  });
  it("rejects invalid URL identity filters instead of broadening a query", () => {
    open("/campanhas/operacao?promotion=someone@example.test");
    expect(screen.getByRole("alert")).toHaveTextContent("filtros inválidos");
    expect(api.getPromotionOperations).not.toHaveBeenCalled();
  });
  it("isolates changed actors with no placeholder private data and clears cache", async () => {
    const view = open();
    await screen.findByText("Ana Sintética");
    auth.user = { id: "other", permissions: reads };
    vi.mocked(api.getPromotionOperations).mockReturnValue(new Promise(() => {}));
    view.update();
    expect(screen.queryByText("Ana Sintética")).not.toBeInTheDocument();
    expect(screen.getByText("Carregando fila operacional...")).toBeVisible();
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
});
