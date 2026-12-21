import "@/test/desktop-layout";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PromotionEntriesDialog } from "./PromotionEntriesDialog";
import { CampaignsPage } from "@/pages/CampaignsPage";
import { api, ApiError } from "@/services/api";
import type { Campaign } from "@/types/api";
import type { PromotionEntriesResponse } from "@/types/promotion-entries";
import type { ReactNode } from "react";

const auth = vi.hoisted(() => ({ user: { id: "operator", permissions: ["campaign.read", "listener.read"] as string[] } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/components/layout/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>, PageHeader: () => <h1>Campanhas</h1> }));
const campaign = { id: "campaign-1", name: "Promoção teste", status: "draft", type: "sweepstake", startsAt: "2026-11-23T10:00:00Z" } as Campaign;
const response: PromotionEntriesResponse = { data: [{ receipt: "recibo-1", registrationNumber: "000012345678901234567890", acceptedAt: "2026-11-23T10:00:00Z", ruleVersion: 3, status: "entered", listener: { id: "l-1", name: "Ana", neighborhood: "Centro", city: "Volta Redonda", email: "private@example.test", phone: "24999998888" } }], pagination: { page: 1, pageSize: 20, total: 21, totalPages: 2 } };
function open(page = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let current = campaign;
  const tree = () => <QueryClientProvider client={client}>{page ? <CampaignsPage /> : <PromotionEntriesDialog campaign={current} onClose={vi.fn()} />}</QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, update: (next = current) => { current = next; view.rerender(tree()); } };
}
beforeEach(() => {
 Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  auth.user = { id: "operator", permissions: ["campaign.read", "listener.read"] };
  vi.spyOn(api, "listPromotionEntries").mockResolvedValue(response);
  vi.spyOn(api, "listCampaigns").mockResolvedValue({ items: [campaign] } as Awaited<ReturnType<typeof api.listCampaigns>>);
  vi.spyOn(api, "listCampaignPlacements").mockResolvedValue({ items: [] });
});
describe("Inscritos por campanha", () => {
  it("opens through the campaign control without granting edit access", async () => {
    open(true);
    fireEvent.click(await screen.findByRole("button", { name: "Inscritos" }));
    expect(await screen.findByRole("table", { name: "Inscritos do sorteio" })).toBeVisible();
    expect(within(screen.getByRole("table", { name: "Inscritos do sorteio" })).getByText(response.data[0].registrationNumber)).toBeVisible();
    expect(within(screen.getByRole("table", { name: "Inscritos do sorteio" })).getByText("Versão 3")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
  });
  it.each([[["campaign.read"]], [["listener.read"]], [["participation.read"]]])("blocks incomplete permissions %j without querying", async (permissions) => {
    auth.user.permissions = permissions;
    open();
    expect(screen.getByRole("alert")).toHaveTextContent("Acesso não autorizado");
    expect(api.listPromotionEntries).not.toHaveBeenCalled();
  });
  it("does not show the campaign control without both permissions", async () => {
    auth.user.permissions = ["campaign.read"];
    open(true);
    expect(await within(await screen.findByRole("table")).findByText("Promoção teste")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Inscritos" })).not.toBeInTheDocument();
  });
  it("hides returned contacts unless permissioned", async () => {
    const view = open();
    await within(await screen.findByRole("table", { name: "Inscritos do sorteio" })).findByText("Ana");
    expect(document.body).not.toHaveTextContent("private@example.test");
    expect(document.body).not.toHaveTextContent("24999998888");
    auth.user.permissions.push("listener.phone.read");
    view.update();
    expect(await within(await screen.findByRole("table", { name: "Inscritos do sorteio" })).findByText("private@example.test")).toBeVisible();
  });
  it("paginates, resets page for search/status and clears filters", async () => {
    vi.mocked(api.listPromotionEntries).mockImplementation(async (_id, filters) => ({ ...response, pagination: { ...response.pagination, page: filters?.page ?? 1 } }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
    await waitFor(() => expect(api.listPromotionEntries).toHaveBeenLastCalledWith(campaign.id, { page: 2, pageSize: 20 }, expect.any(AbortSignal)));
    fireEvent.change(screen.getByLabelText("Buscar inscrito"), { target: { value: " Ana " } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Situação da inscrição" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Elegível" }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar filtros" }));
    await waitFor(() => expect(api.listPromotionEntries).toHaveBeenLastCalledWith(campaign.id, { page: 1, pageSize: 20, q: "Ana", status: "eligible" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => expect(api.listPromotionEntries).toHaveBeenLastCalledWith(campaign.id, { page: 1, pageSize: 20 }, expect.any(AbortSignal)));
  });
  it("removes stale PII after a server denial and retries safely", async () => {
    auth.user.permissions.push("listener.phone.read");
    open();
    await within(await screen.findByRole("table", { name: "Inscritos do sorteio" })).findByText("private@example.test");
    vi.mocked(api.listPromotionEntries).mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "private backend diagnostic"));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar");
    expect(document.body).not.toHaveTextContent("private@example.test");
    expect(document.body).not.toHaveTextContent("Ana");
    expect(document.body).not.toHaveTextContent("private backend diagnostic");
    expect(screen.queryByRole("button", { name: "Próxima" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await within(await screen.findByRole("table", { name: "Inscritos do sorteio" })).findByText("Ana")).toBeVisible();
  });
  it("isolates actors and ignores late old responses, resetting pagination", async () => {
    let resolveOld!: (value: PromotionEntriesResponse) => void;
    const view = open();
    await within(await screen.findByRole("table", { name: "Inscritos do sorteio" })).findByText("Ana");
    vi.mocked(api.listPromotionEntries).mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    await waitFor(() => expect(api.listPromotionEntries).toHaveBeenCalledTimes(2));
    auth.user = { id: "other", permissions: ["campaign.read", "listener.read"] };
    vi.mocked(api.listPromotionEntries).mockResolvedValue({ ...response, data: [{ ...response.data[0], listener: { ...response.data[0].listener, name: "Beatriz" } }] });
    view.update();
    expect(await within(await screen.findByRole("table", { name: "Inscritos do sorteio" })).findByText("Beatriz")).toBeVisible();
    await act(async () => resolveOld(response));
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
    expect(api.listPromotionEntries).toHaveBeenLastCalledWith(campaign.id, { page: 1, pageSize: 20 }, expect.any(AbortSignal));
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
  it("resets when switching campaigns and shows successful empty state", async () => {
    const view = open();
    await within(await screen.findByRole("table", { name: "Inscritos do sorteio" })).findByText("Ana");
    vi.mocked(api.listPromotionEntries).mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    view.update({ ...campaign, id: "another", name: "Outra" });
    expect(await screen.findByText(/Nenhum inscrito encontrado/)).toBeVisible();
    expect(within(screen.getByRole("dialog")).queryByText("Ana")).not.toBeInTheDocument();
    expect(api.listPromotionEntries).toHaveBeenLastCalledWith("another", { page: 1, pageSize: 20 }, expect.any(AbortSignal));
  });
});
