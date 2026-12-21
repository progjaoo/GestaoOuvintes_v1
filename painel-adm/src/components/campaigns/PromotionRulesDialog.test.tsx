import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PromotionRulesDialog } from "./PromotionRulesDialog";
import { api, ApiError } from "@/services/api";
import type { Campaign } from "@/types/api";
import type { PromotionRulesResponse } from "@/types/promotion-draws";
const auth = vi.hoisted(() => ({ user: { id: "operator", permissions: ["campaign.read", "campaign.update"] as string[] } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const campaign = { id: "fixture", name: "Synthetic", status: "draft" } as Campaign;
const rules: PromotionRulesResponse = { frozen: false, frozenReason: null, items: [{ version: 1, currentVersion: 1, regulation: "<b>Existing rule text, not HTML</b>", externalRequirements: "Manual", enrollmentEnabled: false, createdAt: "2026-11-23T00:00:00Z", winnerCount: 2, alternateCount: 3 }] };
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><PromotionRulesDialog campaign={campaign} onClose={vi.fn()} /></QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, update: () => view.rerender(tree()) };
}
beforeEach(() => {
  auth.user = { id: "operator", permissions: ["campaign.read", "campaign.update"] };
  vi.spyOn(api, "getPromotionRules").mockResolvedValue(rules);
  vi.spyOn(api, "setPromotionRules").mockResolvedValue({ version: 2 });
});
describe("promotion rule editor Phase4", () => {
  it("loads version history as text and saves counts plus explicit opt-in without publishing", async () => {
    open();
    await screen.findByText("Versão atual: 1");
    expect(document.querySelector("b")).toBeNull();
    expect(screen.getByLabelText("Quantidade de contemplados")).toHaveValue(2);
    expect(screen.getByLabelText("Total de suplentes ordenados")).toHaveValue(3);
    fireEvent.change(screen.getByLabelText("Novo regulamento"), { target: { value: "Nova versão sintética do regulamento." } });
    fireEvent.change(screen.getByLabelText("Condições externas declaradas"), { target: { value: "Conferência manual pelo marketing" } });
    fireEvent.change(screen.getByLabelText("Quantidade de contemplados"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Total de suplentes ordenados"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar nova versão" }));
    await waitFor(() => expect(api.setPromotionRules).toHaveBeenCalledWith("fixture", { expectedVersion: 1, regulation: "Nova versão sintética do regulamento.", externalRequirements: "Conferência manual pelo marketing", enrollmentEnabled: false, winnerCount: 5, alternateCount: 10 }));
  });
  it("freezes every configuration field after enrollment without losing counts", async () => {
    vi.mocked(api.getPromotionRules).mockResolvedValue({ ...rules, frozen: true, frozenReason: "entries_exist" });
    open();
    await screen.findByText(/Regulamento congelado:/);
    for (const label of ["Quantidade de contemplados", "Total de suplentes ordenados", "Novo regulamento", "Condições externas declaradas"]) expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Salvar nova versão" })).toBeDisabled();
    expect(api.setPromotionRules).not.toHaveBeenCalled();
  });
  it.each([["0", "0"], ["101", "0"], ["1", "-1"], ["1", "101"], ["1.5", "0"]])("rejects invalid counts %s/%s", async (winners, alternates) => {
    open();
    await screen.findByText("Versão atual: 1");
    fireEvent.change(screen.getByLabelText("Quantidade de contemplados"), { target: { value: winners } });
    fireEvent.change(screen.getByLabelText("Total de suplentes ordenados"), { target: { value: alternates } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar nova versão" }));
    expect(api.setPromotionRules).not.toHaveBeenCalled();
  });
  it("does not edit without campaign.update", async () => {
    auth.user.permissions = ["campaign.read"];
    open();
    await screen.findByText("Versão atual: 1");
    expect(screen.getByLabelText("Quantidade de contemplados")).toBeDisabled();
  });
  it("handles frozen/conflict errors without native alerts or closing", async () => {
    vi.mocked(api.setPromotionRules).mockRejectedValue(new ApiError(409, "PROMOTION_RULES_FROZEN", "private"));
    const alert = vi.spyOn(window, "alert");
    open();
    await screen.findByText("Versão atual: 1");
    fireEvent.click(screen.getByRole("button", { name: "Salvar nova versão" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível salvar");
    expect(document.body).not.toHaveTextContent("private");
    expect(alert).not.toHaveBeenCalled();
  });
  it("isolates actors and clears the private rule cache on unmount", async () => {
    const view = open();
    await screen.findByText("Versão atual: 1");
    auth.user = { id: "other", permissions: ["campaign.read"] };
    vi.mocked(api.getPromotionRules).mockReturnValue(new Promise(() => {}));
    view.update();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando");
    expect(document.body).not.toHaveTextContent("Existing rule");
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
});
