import "@/test/desktop-layout";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { PromotionPrizesDialog } from "./PromotionPrizesDialog";
import { CampaignsPage } from "@/pages/CampaignsPage";
import { api, ApiError } from "@/services/api";
import type { Campaign } from "@/types/api";
import type { PromotionAward, PromotionAwardDetail, PromotionPrize } from "@/types/promotion-prizes";
import type { PromotionDraw } from "@/types/promotion-draws";
const reads = ["campaign.read", "listener.read", "promotion.prize.read"];
const auth = vi.hoisted(() => ({ user: { id: "operator", permissions: [] as string[] } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/components/layout/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>, PageHeader: () => <h1>Campanhas</h1> }));
const campaign = { id: "campaign", name: "Promoção teste", status: "closed", type: "sweepstake", startsAt: "2026-11-23T00:00:00Z" } as Campaign;
const prize: PromotionPrize = { id: "prize", campaignId: "campaign", title: "Kit de teste", description: "Um kit", quantity: 2, pickupLocation: "Rádio", pickupAddress: "Rua de teste, 88", pickupInstructions: "Horário comercial", pickupDeadline: "2099-12-31T20:00:00Z", allowThirdParty: true, version: 1, allocatedCount: 1, availableCount: 1, frozen: true, createdAt: "2026-11-23T00:00:00Z", updatedAt: "2026-11-23T00:00:00Z" };
const award: PromotionAward = { id: "award", campaignId: "campaign", prizeId: prize.id, drawId: "draw", receipt: "winner-receipt", registrationNumber: "00009007199254740993", version: 4, listener: { name: "Pessoa Sintética", neighborhood: "Centro", city: "Cidade teste" }, contact: { phone: "24999998888", email: "winner@example.test" }, replacementAwardId: null, externalStatus: "approved", documentStatus: "approved", status: "ready_for_pickup", allocatedAt: prize.createdAt, allocatedBy: "operator", prize, delivery: null };
const detail: PromotionAwardDetail = { enabled: true, award, verificationHistory: [], replacementHistory: [], canReadContacts: true, contactAttempts: [{ id: "contact", awardId: award.id, version: 4, channel: "phone", outcome: "no_answer", note: "Restricted note", performedBy: "operator", performedAt: prize.createdAt }] };
const draw = { drawId: "draw", selections: [{ receipt: "winner-receipt", registrationNumber: "0001", position: 1, kind: "winner" }, { receipt: "alternate-receipt", registrationNumber: "0002", position: 1, kind: "alternate" }] } as PromotionDraw;
function open(page = false, initialAwardId?: string, receptionMode = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let current = campaign;
  const tree = () => <QueryClientProvider client={client}><MemoryRouter>{page ? <CampaignsPage /> : <PromotionPrizesDialog campaign={current} initialAwardId={initialAwardId} receptionMode={receptionMode} onClose={vi.fn()} />}</MemoryRouter></QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, update: (next = current) => { current = next; view.rerender(tree()); } };
}
async function openAward() { const view = open(); fireEvent.click(await screen.findByRole("button", { name: `Operar inscrição ${award.registrationNumber}` })); await screen.findByRole("heading", { name: `Inscrição ${award.registrationNumber} · Kit de teste` }); return view; }
function fillDelivery() {
  fireEvent.change(screen.getByLabelText("Nome do contemplado"), { target: { value: "Pessoa Sintética" } });
  fireEvent.change(screen.getByLabelText("CPF do contemplado (somente validação)"), { target: { value: "52998224725" } });
  fireEvent.click(screen.getByLabelText("Confirmo registrar a entrega única deste prêmio, após a conferência manual."));
}
beforeEach(() => {
  auth.user = { id: "operator", permissions: reads };
  vi.spyOn(api, "getPromotionPrizes").mockResolvedValue({ enabled: true, items: [prize] });
  vi.spyOn(api, "getPromotionAwards").mockResolvedValue({ enabled: true, data: [award], pagination: { page: 1, pageSize: 20, total: 21, totalPages: 2 } });
  vi.spyOn(api, "getPromotionAward").mockResolvedValue(detail);
  vi.spyOn(api, "getPromotionDraws").mockResolvedValue({ enabled: true, currentDraw: draw, pendingRedrawRequest: null, history: [], redrawRequests: [], historyPagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
  vi.spyOn(api, "savePromotionPrize").mockResolvedValue({ replayed: false, prize });
  vi.spyOn(api, "allocatePromotionAward").mockResolvedValue({ replayed: false, award });
  vi.spyOn(api, "verifyPromotionAward").mockResolvedValue({ replayed: false, award });
  vi.spyOn(api, "contactPromotionAward").mockResolvedValue({ replayed: false, contactAttempt: detail.contactAttempts![0] });
  vi.spyOn(api, "replacePromotionAward").mockResolvedValue({ replayed: false, award: { ...award, id: "replacement", status: "pending_verification" }, previousAward: { ...award, status: "replaced", replacementAwardId: "replacement" } });
  vi.spyOn(api, "deliverPromotionAward").mockResolvedValue({ replayed: false, delivery: { id: "delivery", awardId: "award", deliveredBy: "operator", deliveredAt: prize.createdAt, recipientKind: "self", reference: "internal-reference" } });
  vi.spyOn(api, "listCampaigns").mockResolvedValue({ items: [campaign] } as Awaited<ReturnType<typeof api.listCampaigns>>);
  vi.spyOn(api, "listCampaignPlacements").mockResolvedValue({ items: [] });
});
describe("Phase5 prêmios e entregas", () => {
  it("opens campaign context for read permissions only without mutations", async () => {
    open(true);
    fireEvent.keyDown(await screen.findByRole("button", { name: "Ações da campanha Promoção teste" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Prêmios e entregas" }));
    expect(await screen.findByRole("table", { name: "Prêmios" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Configurar prêmio" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar alocação" })).not.toBeInTheDocument();
    expect(api.savePromotionPrize).not.toHaveBeenCalled();
  });
  it("keeps reception limited to verification and delivery despite extra grants", async () => {
    auth.user.permissions = [...reads, "promotion.operations.read", "promotion.prize.manage", "promotion.award.allocate", "promotion.award.verify", "promotion.award.deliver", "promotion.award.contact", "listener.phone.read", "sweepstake.read"];
    open(false, undefined, true);
    expect(await screen.findByRole("table", { name: "Prêmios" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Configurar prêmio" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Alocação ao contemplado" })).not.toBeInTheDocument();
    expect(api.getPromotionDraws).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: `Operar inscrição ${award.registrationNumber}` }));
    expect(await screen.findByRole("heading", { name: `Inscrição ${award.registrationNumber} · Kit de teste` })).toBeVisible();
    expect(screen.getByRole("form", { name: "Conferência manual" })).toBeVisible();
    expect(screen.getByRole("form", { name: "Confirmar retirada" })).toBeVisible();
    expect(screen.queryByRole("form", { name: "Registrar contato" })).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Convocar próximo suplente" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("winner@example.test");
    expect(document.body).not.toHaveTextContent("24999998888");
    expect(document.body).not.toHaveTextContent("Restricted note");
  });
  it.each([[["listener.read", "promotion.prize.read"]], [["campaign.read", "promotion.prize.read"]], [["campaign.read", "listener.read"]], [["participation.read"]]])("denies incomplete permissions %j without requests", (permissions) => {
    auth.user.permissions = permissions;
    open();
    expect(screen.getByRole("alert")).toHaveTextContent("Acesso não autorizado");
    expect(api.getPromotionPrizes).not.toHaveBeenCalled();
    expect(api.getPromotionAwards).not.toHaveBeenCalled();
  });
  it("enforces backend disabled gate on configuration and delivery", async () => {
    auth.user.permissions = [...reads, "promotion.prize.manage"];
    vi.mocked(api.getPromotionPrizes).mockResolvedValue({ enabled: false, items: [prize] });
    open();
    expect(await screen.findByText(/Operação temporariamente desabilitada/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Configurar prêmio" })).toBeDisabled();
  });
  it("configures prize with explicit deadline in Brasilia and no invented default location", async () => {
    auth.user.permissions = [...reads, "promotion.prize.manage"];
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Configurar prêmio" }));
    expect(screen.getByLabelText("Local de retirada")).toHaveValue("");
    const fields = { "Título do prêmio": "Kit novo", "Descrição do prêmio": "Kit", "Local de retirada": "Rádio", "Endereço de retirada": "Rua de teste, 88", "Prazo de retirada (Brasília)": "2099-12-31T17:00", "Orientações de retirada": "Horário comercial" };
    for (const [label, value] of Object.entries(fields)) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar prêmio" }));
    await waitFor(() => expect(api.savePromotionPrize).toHaveBeenCalledWith("campaign", null, expect.objectContaining({ title: "Kit novo", pickupDeadline: "2099-12-31T20:00:00.000Z", allowThirdParty: false }), expect.any(String)));
  });
  it("offers only current winners, not alternates, and sends exact allocation", async () => {
    auth.user.permissions = [...reads, "promotion.award.allocate", "sweepstake.read"];
    open();
    await screen.findByLabelText("Inscrição contemplada");
    expect(within(screen.getByLabelText("Inscrição contemplada")).queryByRole("option", { name: /0002/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Prêmio disponível"), { target: { value: "prize" } });
    fireEvent.change(screen.getByLabelText("Inscrição contemplada"), { target: { value: "winner-receipt" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar alocação" }));
    await waitFor(() => expect(api.allocatePromotionAward).toHaveBeenCalledWith("campaign", { prizeId: "prize", drawId: "draw", receipt: "winner-receipt" }, expect.any(String)));
  });
  it("keeps returned contact logs hidden without both specific and phone permissions", async () => {
    await openAward();
    expect(document.body).not.toHaveTextContent("Restricted note");
    expect(screen.queryByRole("button", { name: "Registrar tentativa" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registrar conferência" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar entrega única" })).not.toBeInTheDocument();
  });
  it("logs manual contacts with current expectedVersion without sending communications", async () => {
    auth.user.permissions = [...reads, "promotion.award.contact", "listener.phone.read"];
    await openAward();
    expect(screen.getByText("Restricted note")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Observação do contato (sem dados sensíveis)"), { target: { value: "Retornar amanhã" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar tentativa" }));
    await waitFor(() => expect(api.contactPromotionAward).toHaveBeenCalledWith("campaign", "award", { expectedVersion: 4, channel: "phone", outcome: "no_answer", note: "Retornar amanhã" }, expect.any(String)));
  });
  it("registers separate manual external/document verification with reason", async () => {
    auth.user.permissions = [...reads, "promotion.award.verify"];
    await openAward();
    fireEvent.change(screen.getByLabelText("Condições externas"), { target: { value: "impeded" } });
    fireEvent.change(screen.getByLabelText("Titularidade documental"), { target: { value: "pending" } });
    fireEvent.change(screen.getByLabelText("Motivo da conferência"), { target: { value: "Necessária revisão manual" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar conferência" }));
    await waitFor(() => expect(api.verifyPromotionAward).toHaveBeenCalledWith("campaign", "award", { expectedVersion: 4, externalStatus: "impeded", documentStatus: "pending", reason: "Necessária revisão manual" }, expect.any(String)));
  });
  it("handles optimistic conflict with safe errors and requires reload", async () => {
    auth.user.permissions = [...reads, "promotion.award.verify"];
    vi.mocked(api.verifyPromotionAward).mockRejectedValue(new ApiError(409, "VERSION_CONFLICT", "private backend values"));
    await openAward();
    fireEvent.change(screen.getByLabelText("Motivo da conferência"), { target: { value: "Conferência manual completa" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar conferência" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Recarregue os dados");
    expect(screen.getByRole("button", { name: "Registrar conferência" })).toBeDisabled();
    expect(document.body).not.toHaveTextContent("private backend values");
  });
  it("clears CPF immediately and never puts credentials in TanStack mutation state", async () => {
    auth.user.permissions = [...reads, "promotion.award.deliver"];
    let resolve!: (value: Awaited<ReturnType<typeof api.deliverPromotionAward>>) => void;
    vi.mocked(api.deliverPromotionAward).mockReturnValue(new Promise((done) => { resolve = done; }));
    const view = await openAward();
    const cpf = screen.getByLabelText("CPF do contemplado (somente validação)");
    expect(cpf).toHaveAttribute("type", "password");
    expect(cpf).toHaveAttribute("autocomplete", "new-password");
    fillDelivery();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrega única" }));
    expect(cpf).toHaveValue("");
    expect(api.deliverPromotionAward).toHaveBeenCalledWith("campaign", "award", { expectedVersion: 4, recipientKind: "self", winnerName: "Pessoa Sintética", winnerCpf: "52998224725" }, expect.any(String));
    expect(JSON.stringify(view.client.getMutationCache().getAll().map((item) => item.state))).not.toContain("52998224725");
    expect(JSON.stringify(view.client.getQueryCache().getAll().map((item) => item.state))).not.toContain("52998224725");
    expect(localStorage.length).toBe(0);
    await act(async () => resolve({ replayed: false, delivery: { id: "delivery", awardId: "award", deliveredBy: "operator", deliveredAt: prize.createdAt, recipientKind: "self", reference: "internal" } }));
  });
  it("uses only winner name and CPF for third-party and clears on identity errors", async () => {
    auth.user.permissions = [...reads, "promotion.award.deliver"];
    vi.mocked(api.deliverPromotionAward).mockRejectedValue(new ApiError(409, "WINNER_IDENTITY_MISMATCH", "52998224725"));
    await openAward();
    fireEvent.change(screen.getByLabelText("Quem retira"), { target: { value: "third_party" } });
    fillDelivery();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrega única" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Entrega não confirmada");
    expect(api.deliverPromotionAward).toHaveBeenCalledWith("campaign", "award", { expectedVersion: 4, recipientKind: "third_party", winnerName: "Pessoa Sintética", winnerCpf: "52998224725" }, expect.any(String));
    expect(screen.getByLabelText("CPF do contemplado (somente validação)")).toHaveValue("");
    expect(document.body).not.toHaveTextContent("52998224725");
    expect(screen.queryByLabelText(/Nome do terceiro|Autorização/)).not.toBeInTheDocument();
  });
  it.each(["expired", "pending_verification", "impeded"] as const)("blocks delivery when award is %s", async (status) => {
    auth.user.permissions = [...reads, "promotion.award.deliver"];
    vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, status } });
    await openAward();
    expect(screen.getByRole("button", { name: "Confirmar entrega única" })).toBeDisabled();
    expect(api.deliverPromotionAward).not.toHaveBeenCalled();
  });
  it("blocks expired deadline even if status is stale and disallows disabled third-party", async () => {
    auth.user.permissions = [...reads, "promotion.award.deliver"];
    vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, prize: { ...prize, pickupDeadline: "2000-01-01T00:00:00Z", allowThirdParty: false } } });
    await openAward();
    expect(screen.getByRole("button", { name: "Confirmar entrega única" })).toBeDisabled();
    expect(screen.getByRole("option", { name: /Terceiro/ })).toBeDisabled();
  });
  it("prevents double delivery and shows only internal receipt", async () => {
    auth.user.permissions = [...reads, "promotion.award.deliver"];
    vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, status: "delivered", delivery: { id: "delivery", awardId: "award", deliveredAt: prize.createdAt, deliveredBy: "operator", recipientKind: "third_party", reference: "internal-reference" } } });
    await openAward();
    expect(screen.getByText("Entrega já registrada")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Confirmar entrega única" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/CPF do contemplado/)).not.toBeInTheDocument();
  });
  it("hides stale details on 403 and clears actor-scoped caches", async () => {
    const view = await openAward();
    vi.mocked(api.getPromotionAward).mockRejectedValue(new ApiError(403, "FORBIDDEN", "private"));
    fireEvent.click(screen.getByRole("button", { name: "Recarregar operação" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Dados anteriores foram ocultados"));
    expect(screen.queryByText(`Inscrição ${award.registrationNumber} · Kit de teste`)).not.toBeInTheDocument();
    auth.user = { id: "other", permissions: reads };
    vi.mocked(api.getPromotionPrizes).mockReturnValue(new Promise(() => {}));
    view.update();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando contemplados e entregas");
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
});

it("clears a typed but unsubmitted CPF on actor switch/unmount", async () => {
  auth.user.permissions = [...reads, "promotion.award.deliver"];
  const view = await openAward();
  const cpf = screen.getByLabelText("CPF do contemplado (somente validação)");
  fireEvent.change(cpf, { target: { value: "52998224725" } });
  auth.user = { id: "other", permissions: reads };
  view.update();
  expect(cpf).toHaveValue("");
  expect(screen.queryByLabelText(/CPF do contemplado/)).not.toBeInTheDocument();
  expect(api.deliverPromotionAward).not.toHaveBeenCalled();
});

it("requires document approval independently from ready status", async () => {
  auth.user.permissions = [...reads, "promotion.award.deliver"];
  vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, documentStatus: "pending" } });
  await openAward();
  expect(screen.getByRole("button", { name: "Confirmar entrega única" })).toBeDisabled();
});

it("paginates awards and resets pagination after actor switch", async () => {
  const view = open();
  fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
  await waitFor(() => expect(api.getPromotionAwards).toHaveBeenLastCalledWith("campaign", { page: 2, pageSize: 20 }, expect.any(AbortSignal)));
  auth.user = { id: "other", permissions: reads };
  view.update();
  await waitFor(() => expect(api.getPromotionAwards).toHaveBeenLastCalledWith("campaign", { page: 1, pageSize: 20 }, expect.any(AbortSignal)));
});

it("shows winner locality and contacts only with both contact permissions and server approval", async () => {
  const view = await openAward();
  expect(screen.getByText(/Pessoa Sintética/)).toBeVisible();
  expect(screen.getByText(/Centro.*Cidade teste/)).toBeVisible();
  expect(document.body).not.toHaveTextContent("winner@example.test");
  expect(document.body).not.toHaveTextContent("24999998888");
  auth.user.permissions = [...reads, "promotion.award.contact", "listener.phone.read"];
  view.update();
  fireEvent.click(await screen.findByRole("button", { name: `Operar inscrição ${award.registrationNumber}` }));
  expect(await screen.findByText("winner@example.test")).toBeVisible();
  expect(screen.getByText("(24) 99999-8888")).toBeVisible();
});

it("fails closed for returned contacts when the server denies contact capability", async () => {
  auth.user.permissions = [...reads, "promotion.award.contact", "listener.phone.read"];
  vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, canReadContacts: false });
  await openAward();
  expect(document.body).not.toHaveTextContent("winner@example.test");
  expect(document.body).not.toHaveTextContent("Restricted note");
});

it("requires verify AND allocate to explicitly call the next ordered eligible alternate", async () => {
  auth.user.permissions = [...reads, "promotion.award.verify", "promotion.award.allocate"];
  vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, status: "impeded" } });
  await openAward();
  const form = screen.getByRole("form", { name: "Convocar próximo suplente" });
  const submit = within(form).getByRole("button", { name: "Convocar próximo suplente" });
  expect(submit).toBeDisabled();
  fireEvent.change(within(form).getByLabelText("Motivo da convocação"), { target: { value: "Impedimento confirmado manualmente" } });
  fireEvent.click(within(form).getByRole("checkbox"));
  fireEvent.click(submit);
  await waitFor(() => expect(api.replacePromotionAward).toHaveBeenCalledWith("campaign", "award", { expectedVersion: 4, reason: "Impedimento confirmado manualmente" }, expect.any(String)));
  expect(within(form).queryByRole("combobox")).not.toBeInTheDocument();
});

it.each([[["promotion.award.verify"]], [["promotion.award.allocate"]]])("does not expose alternate replacement with incomplete action permissions %j", async (permissions) => {
  auth.user.permissions = [...reads, ...permissions];
  vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, status: "impeded" } });
  await openAward();
  expect(screen.queryByRole("button", { name: "Convocar próximo suplente" })).not.toBeInTheDocument();
});

it("preserves replaced allocation with a link and no further delivery", async () => {
  auth.user.permissions = [...reads, "promotion.award.verify", "promotion.award.allocate", "promotion.award.deliver"];
  vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, status: "replaced", replacementAwardId: "replacement" } });
  await openAward();
  expect(screen.getByText("Alocação substituída, preservada para auditoria")).toBeVisible();
  expect(screen.getByRole("button", { name: "Consultar alocação substituta" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Confirmar entrega única" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Registrar conferência" })).toBeDisabled();
});

it("shows replacement reason/operator and preserved linkage without an automatic draw", async () => {
  vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, replacementHistory: [{ id: "replacement-event", previousAwardId: "prior", newAwardId: "award", reason: "Impedimento documental conferido", performedBy: "reviewer", performedAt: prize.createdAt }] });
  await openAward();
  expect(screen.getByText("Impedimento documental conferido")).toBeVisible();
  expect(screen.getByRole("button", { name: "Consultar alocação anterior" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Consultar nova alocação" })).toBeVisible();
});

it("avoids login password classification when visually secure text fields are supported", async () => {
  vi.stubGlobal("CSS", { supports: (property: string, value: string) => property === "-webkit-text-security" && value === "disc" });
  try {
    auth.user.permissions = [...reads, "promotion.award.deliver"];
    await openAward();
    const cpf = screen.getByLabelText("CPF do contemplado (somente validação)");
    const name = screen.getByLabelText("Nome do contemplado");
    expect(cpf).toHaveAttribute("type", "text");
    expect(cpf).toHaveAttribute("inputmode", "numeric");
    expect(cpf).toHaveAttribute("autocomplete", "off");
    expect((cpf as HTMLInputElement).style).toHaveProperty("WebkitTextSecurity", "disc");
    expect(cpf).toHaveAttribute("name", "promotion-winner-identity-document");
    expect(name).toHaveAttribute("name", "promotion-winner-name");
    for (const input of [cpf, name]) {
      expect(input).toHaveAttribute("data-1p-ignore", "true");
      expect(input).toHaveAttribute("data-lpignore", "true");
      expect(input).toHaveAttribute("data-form-type", "other");
      expect(input).toHaveValue("");
    }
    fillDelivery();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrega única" }));
    await waitFor(() => expect(cpf).toHaveValue(""));
  } finally { vi.unstubAllGlobals(); }
});

it("falls back to a new-password document field if text masking is unsupported", async () => {
  vi.stubGlobal("CSS", { supports: () => false });
  try {
    auth.user.permissions = [...reads, "promotion.award.deliver"];
    await openAward();
    const cpf = screen.getByLabelText("CPF do contemplado (somente validação)");
    expect(cpf).toHaveAttribute("type", "password");
    expect(cpf).toHaveAttribute("autocomplete", "new-password");
    expect(cpf).toHaveAttribute("name", "promotion-winner-identity-document");
    expect(screen.getByLabelText("Nome do contemplado")).toHaveAttribute("autocomplete", "off");
  } finally { vi.unstubAllGlobals(); }
});

it.each(["delivered", "replaced"] as const)("locks verification and contact forms for terminal allocation %s", async (status) => {
  auth.user.permissions = [...reads, "promotion.award.verify", "promotion.award.contact", "listener.phone.read"];
  vi.mocked(api.getPromotionAward).mockResolvedValue({ ...detail, award: { ...award, status } });
  await openAward();
  expect(screen.getByRole("button", { name: "Registrar conferência" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Registrar tentativa" })).toBeDisabled();
});

it("opens an exact award directly through initialAwardId using the existing operation forms", async () => {
  open(false, award.id);
  expect(await screen.findByRole("heading", { name: `Inscrição ${award.registrationNumber} · Kit de teste` })).toBeVisible();
  expect(api.getPromotionAward).toHaveBeenCalledWith(campaign.id, award.id, expect.any(AbortSignal));
});
