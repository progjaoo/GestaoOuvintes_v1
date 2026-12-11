import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PromotionDrawDialog } from "./PromotionDrawDialog";
import { CampaignsPage } from "@/pages/CampaignsPage";
import { api, ApiError } from "@/services/api";
import type { Campaign } from "@/types/api";
import type { PromotionDraw, PromotionDrawStatus, PromotionRedrawRequest, PromotionRulesResponse } from "@/types/promotion-draws";
import type { ReactNode } from "react";
const historyBase = { history: [], redrawRequests: [], historyPagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } };
const reads = ["campaign.read", "listener.read", "sweepstake.read"];
const auth = vi.hoisted(() => ({ user: { id: "operator", permissions: [] as string[] } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/components/layout/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>, PageHeader: () => <h1>Campanhas</h1> }));
const campaign = { id: "campaign", name: "Promoção", status: "closed", type: "sweepstake", startsAt: "2026-11-23T00:00:00Z" } as Campaign;
const draw: PromotionDraw = { drawId: "draw-1", campaignId: "campaign", sequence: 1, ruleVersion: 2, winnerCount: 1, alternateCount: 2, candidateCount: 50, candidateHash: "sha256-fixture", algorithm: "node_crypto_partial_fisher_yates_v1", createdAt: "2026-11-23T00:00:00Z", executedBy: "operator", previousDrawId: null, status: "provisional_pending_verification", selections: [{ kind: "winner", position: 1, receipt: "winner-receipt", registrationNumber: "00009007199254740993" }, { kind: "alternate", position: 2, receipt: "alternate-two", registrationNumber: "0003" }, { kind: "alternate", position: 1, receipt: "alternate-one", registrationNumber: "0002" }] };
const pending: PromotionRedrawRequest = { requestId: "request-1", campaignId: campaign.id, previousDrawId: draw.drawId, reason: "Motivo sintético para nova apuração", requestedBy: "requester", requestedAt: draw.createdAt, approvedBy: null, approvedAt: null, drawId: null };
const rules: PromotionRulesResponse = { frozen: true, frozenReason: "entries_exist", items: [{ version: 2, currentVersion: 2, regulation: "Regulamento sintético para testes", externalRequirements: "Manual", enrollmentEnabled: true, createdAt: draw.createdAt, winnerCount: 1, alternateCount: 2 }] };
function open(page = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let current = campaign;
  const tree = () => <QueryClientProvider client={client}>{page ? <CampaignsPage /> : <PromotionDrawDialog campaign={current} onClose={vi.fn()} />}</QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, update: (next = current) => { current = next; view.rerender(tree()); } };
}
beforeEach(() => {
  auth.user = { id: "operator", permissions: [...reads, "sweepstake.draw", "sweepstake.redraw"] };
  vi.spyOn(api, "getPromotionDraws").mockResolvedValue({ ...historyBase, enabled: true, currentDraw: null, pendingRedrawRequest: null });
  vi.spyOn(api, "getPromotionRules").mockResolvedValue(rules);
  vi.spyOn(api, "drawPromotion").mockResolvedValue({ replayed: false, draw });
  vi.spyOn(api, "requestPromotionRedraw").mockResolvedValue({ replayed: false, request: pending });
  vi.spyOn(api, "approvePromotionRedraw").mockResolvedValue({ replayed: false, draw: { ...draw, sequence: 2, previousDrawId: draw.drawId, drawId: "draw-2" } });
  vi.spyOn(api, "drawSweepstake");
  vi.spyOn(api, "redrawSweepstake");
  vi.spyOn(api, "listCampaigns").mockResolvedValue({ items: [campaign] } as Awaited<ReturnType<typeof api.listCampaigns>>);
  vi.spyOn(api, "listCampaignPlacements").mockResolvedValue({ items: [] });
});
describe("Apuração Phase4", () => {
  it("opens from campaigns for readers without needing contact permission, and never draws on open", async () => {
    auth.user.permissions = reads;
    open(true);
    fireEvent.keyDown((await screen.findAllByRole("button", { name: /Ações da campanha/ }))[0], { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Apuração" }));
    expect(await screen.findByText("Nenhuma apuração registrada")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Executar apuração" })).not.toBeInTheDocument();
    expect(api.drawPromotion).not.toHaveBeenCalled();
    expect(api.drawSweepstake).not.toHaveBeenCalled();
  });
  it.each([[["listener.read", "sweepstake.read"]], [["campaign.read", "sweepstake.read"]], [["campaign.read", "listener.read"]], [["participation.read"]]])("blocks partial permission sets %j", (permissions) => {
    auth.user.permissions = permissions;
    open();
    expect(screen.getByRole("alert")).toHaveTextContent("Acesso não autorizado");
    expect(api.getPromotionDraws).not.toHaveBeenCalled();
    expect(api.getPromotionRules).not.toHaveBeenCalled();
  });
  it("honors the backend gate even with complete permissions", async () => {
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: false, currentDraw: null, pendingRedrawRequest: null });
    open();
    expect(await screen.findByText(/Apuração desabilitada no servidor/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Executar apuração" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Executar apuração" }));
    expect(api.drawPromotion).not.toHaveBeenCalled();
  });
  it("executes only explicitly, reuses idempotency on retry and refetches server results", async () => {
    vi.mocked(api.drawPromotion).mockRejectedValueOnce(new Error("network internal"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Executar apuração" }));
    await screen.findByRole("alert");
    const firstToken = vi.mocked(api.drawPromotion).mock.calls[0][2];
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: null });
    fireEvent.click(screen.getByRole("button", { name: "Executar apuração" }));
    expect(await screen.findByText("Resultado nº 1")).toBeVisible();
    expect(api.drawPromotion).toHaveBeenLastCalledWith("campaign", 2, firstToken);
    expect(api.redrawSweepstake).not.toHaveBeenCalled();
  });
  it("displays ordered alternates, precise string numbers, candidate total and audit identifiers", async () => {
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: null });
    open();
    expect(await screen.findByText("Resultado nº 1")).toBeVisible();
    expect(screen.getByText("50")).toBeVisible();
    expect(screen.getAllByText("00009007199254740993").length).toBeGreaterThan(0);
    const rows = within(screen.getByRole("table", { name: "Suplentes" })).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("alternate-one");
    expect(rows[2]).toHaveTextContent("alternate-two");
    fireEvent.click(screen.getByText("Identificadores de auditoria"));
    expect(screen.getByText("sha256-fixture")).toBeVisible();
    expect(screen.getByText("draw-1")).toBeVisible();
    expect(await screen.findByText("Aguarda conferência das condições do regulamento. O resultado não confirma prêmio ou entrega.")).toBeVisible();
  });
  it("requires a trimmed reason, requests approval without drawing", async () => {
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: null });
    open();
    const reason = await screen.findByLabelText("Motivo do ressorteio");
    fireEvent.change(reason, { target: { value: "    short    " } });
    expect(screen.getByRole("button", { name: "Solicitar aprovação de ressorteio" })).toBeDisabled();
    fireEvent.change(reason, { target: { value: "  Motivo sintético para nova apuração  " } });
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: { ...pending, requestedBy: "operator" } });
    fireEvent.click(screen.getByRole("button", { name: "Solicitar aprovação de ressorteio" }));
    expect(await screen.findByText(/Você solicitou este ressorteio/)).toBeVisible();
    expect(api.requestPromotionRedraw).toHaveBeenCalledWith("campaign", "draw-1", "Motivo sintético para nova apuração", expect.any(String));
    expect(api.approvePromotionRedraw).not.toHaveBeenCalled();
    expect(api.redrawSweepstake).not.toHaveBeenCalled();
  });
  it("forbids self-approval and renders reason as text", async () => {
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: { ...pending, requestedBy: "operator", reason: '<img src="x" onerror="alert(1)">' } });
    open();
    expect(await screen.findByText(/Você solicitou este ressorteio/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Aprovar e executar ressorteio" })).not.toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });
  it("requires a distinct operator and explicit confirmation, independently from draw permission", async () => {
    auth.user.permissions = [...reads, "sweepstake.redraw"];
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: pending });
    open();
    const approve = await screen.findByRole("button", { name: "Aprovar e executar ressorteio" });
    expect(approve).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    const nextDraw = { ...draw, drawId: "draw-2", sequence: 2, previousDrawId: draw.drawId };
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: nextDraw, pendingRedrawRequest: null });
    fireEvent.click(approve);
    expect(await screen.findByText("Resultado nº 2")).toBeVisible();
    expect(api.approvePromotionRedraw).toHaveBeenCalledWith("campaign", "request-1", expect.any(String));
  });
  it("hides stale audit and reasons after 403 refresh", async () => {
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: pending });
    open();
    await screen.findByText(pending.reason);
    vi.mocked(api.getPromotionDraws).mockRejectedValue(new ApiError(403, "FORBIDDEN", "private diagnostics"));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível consultar");
    expect(screen.queryByText(pending.reason)).not.toBeInTheDocument();
    expect(screen.queryByText("Resultado nº 1")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("private diagnostics");
  });
  it("fails closed after mutation denial", async () => {
    vi.mocked(api.drawPromotion).mockRejectedValue(new ApiError(403, "FORBIDDEN", "private"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Executar apuração" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Acesso negado");
    expect(screen.queryByRole("button", { name: "Executar apuração" })).not.toBeInTheDocument();
  });
  it("isolates actors/campaigns and ignores a late old response", async () => {
    let resolveOld!: (value: PromotionDrawStatus) => void;
    vi.mocked(api.getPromotionDraws).mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }));
    const view = open();
    auth.user = { id: "other", permissions: reads };
    vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: false, currentDraw: null, pendingRedrawRequest: null });
    view.update({ ...campaign, id: "new-campaign" });
    await screen.findByText(/Apuração desabilitada/);
    await act(async () => resolveOld({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: pending }));
    expect(screen.queryByText(pending.reason)).not.toBeInTheDocument();
    expect(api.getPromotionDraws).toHaveBeenLastCalledWith("new-campaign", { page: 1, pageSize: 20 }, expect.any(AbortSignal));
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
});

it("paginates immutable history and shows preserved request/approval audit", async () => {
  const approved = { ...pending, approvedBy: "approver", approvedAt: draw.createdAt, drawId: "draw-2" };
  vi.mocked(api.getPromotionDraws).mockImplementation(async (_id, filters) => ({ ...historyBase, enabled: true, currentDraw: { ...draw, drawId: "draw-2", sequence: 2 }, pendingRedrawRequest: null, history: [{ ...draw, sequence: filters?.page === 2 ? 1 : 2 }], redrawRequests: filters?.page === 2 ? [approved] : [], historyPagination: { page: filters?.page ?? 1, pageSize: 20, total: 21, totalPages: 2 } }));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
  await waitFor(() => expect(api.getPromotionDraws).toHaveBeenLastCalledWith("campaign", { page: 2, pageSize: 20 }, expect.any(AbortSignal)));
  const history = await screen.findByRole("region", { name: "Histórico de apurações" });
  fireEvent.click(await within(history).findByText(/Apuração nº 1/));
  const audit = within(history).getByLabelText("Auditoria da solicitação request-1");
  expect(within(audit).getByText("requester")).toBeVisible();
  expect(within(audit).getByText("approver")).toBeVisible();
  expect(within(audit).getByText("draw-2")).toBeVisible();
  expect(within(audit).getByText(pending.reason)).toBeVisible();
});

it("explains that redraw replaces all winners and alternates without automatic promotion", async () => {
  vi.mocked(api.getPromotionDraws).mockResolvedValue({ ...historyBase, enabled: true, currentDraw: draw, pendingRedrawRequest: pending });
  open();
  const confirmation = await screen.findByRole("checkbox");
  expect(confirmation.closest("label")).toHaveTextContent("substituir todo o conjunto de contemplados e suplentes");
  expect(confirmation.closest("label")).toHaveTextContent("não há promoção automática de suplentes");
});
