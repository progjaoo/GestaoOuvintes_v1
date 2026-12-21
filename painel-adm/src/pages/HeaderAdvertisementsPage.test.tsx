import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeaderAdvertisementsPage } from "./HeaderAdvertisementsPage";
import { api } from "@/services/api";
import type { HeaderAdvertisementDraft } from "@/types/api";

const auth = vi.hoisted(() => ({ user: { id: "editor", permissions: ["header_advertisement.read"] as string[] } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PageHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => <header><h1>{title}</h1>{actions}</header>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/api", () => ({ api: {
  listHeaderAdvertisements: vi.fn(), createHeaderAdvertisement: vi.fn(), updateHeaderAdvertisement: vi.fn(), deleteHeaderAdvertisement: vi.fn(),
  reorderHeaderAdvertisements: vi.fn(), uploadHeaderAdvertisementAsset: vi.fn(), publishHeaderAdvertisements: vi.fn(),
  getHeaderAdvertisementPreview: vi.fn(),
} }));

const item: HeaderAdvertisementDraft = {
  id: "4d96ee86-09ef-46e9-8441-d97ed40eb880", title: "Aviso da programação", contentType: "text",
  publicationState: "active", displayOrder: 1, startsAtLocal: "2026-12-16T08:00", endsAtLocal: null,
  desktopText: "Acompanhe a programação da 88 FM", mobileText: "Ouça a 88 FM", backgroundToken: "radio-blue",
  foregroundToken: "neutral-light", fontToken: "body",
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={client}><HeaderAdvertisementsPage /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.permissions = ["header_advertisement.read"];
  vi.mocked(api.listHeaderAdvertisements).mockResolvedValue({ items: [item], draftRevision: 7, publishedRevision: 3, publishedDraftRevision: 7, publishedItemIds: [item.id] });
  vi.mocked(api.createHeaderAdvertisement).mockResolvedValue({ draft: item, draftRevision: 8 });
  vi.mocked(api.updateHeaderAdvertisement).mockResolvedValue({ draft: item, draftRevision: 8 });
  vi.mocked(api.deleteHeaderAdvertisement).mockResolvedValue({ draftRevision: 8 });
  vi.mocked(api.reorderHeaderAdvertisements).mockResolvedValue({ draftRevision: 8 });
  vi.mocked(api.publishHeaderAdvertisements).mockResolvedValue({ revision: 4, draftRevision: 7, syncStatus: "published", itemCount: 1, alreadyPublished: false });
});
afterEach(cleanup);

describe("gestão da faixa superior", () => {
  it("shows the catalog read-only without granting edit, upload or publish controls", async () => {
    mount();
    expect(await screen.findByText("Aviso da programação")).toBeInTheDocument();
    expect(screen.getAllByText(/America\/Sao_Paulo/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Nova peça/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Publicar/i })).toBeNull();
  });

  it("opens the new piece editor in a modal and closes it on cancel", async () => {
    auth.user.permissions = ["header_advertisement.read", "header_advertisement.edit"];
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Nova peça" }));
    const dialog = screen.getByRole("dialog", { name: "Nova peça" });
    expect(within(dialog).getByLabelText("Título interno")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.createHeaderAdvertisement).not.toHaveBeenCalled();
  });

  it("saves a new draft without publishing it", async () => {
    auth.user.permissions = ["header_advertisement.read", "header_advertisement.edit"];
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Nova peça/i }));
    fireEvent.change(screen.getByLabelText("Título interno"), { target: { value: "Chamada de teste" } });
    fireEvent.change(screen.getByLabelText(/Texto desktop/), { target: { value: "A programação está no ar" } });
    fireEvent.change(screen.getByLabelText("Início da veiculação"), { target: { value: "2026-12-16T08:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    await waitFor(() => expect(api.createHeaderAdvertisement).toHaveBeenCalledWith(expect.objectContaining({
      title: "Chamada de teste", contentType: "text", desktopText: "A programação está no ar", startsAtLocal: "2026-12-16T08:00", endsAtLocal: null,
    })));
    expect(api.publishHeaderAdvertisements).not.toHaveBeenCalled();
  });

  it("limits text colors to combinations with accessible contrast", async () => {
    auth.user.permissions = ["header_advertisement.read", "header_advertisement.edit"];
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Nova peça/i }));
    const foreground = document.getElementById("header-ad-foreground") as HTMLSelectElement;
    expect(Array.from(foreground.options).map(option => option.value)).toEqual(["neutral-light"]);
    fireEvent.change(screen.getByLabelText("Fundo"), { target: { value: "neutral-dark" } });
    expect(Array.from(foreground.options).map(option => option.value)).toEqual(["neutral-light", "radio-yellow"]);
  });

  it("requires explicit browser confirmation before publishing the current draft revision", async () => {
    auth.user.permissions = ["header_advertisement.read", "header_advertisement.publish"];
    const confirmation = vi.spyOn(window, "confirm").mockReturnValue(false);
    mount();
    const publishButton = await screen.findByRole("button", { name: "Publicar alterações" });
    await waitFor(() => expect(publishButton).not.toBeDisabled());
    fireEvent.click(publishButton);
    expect(confirmation).toHaveBeenCalledWith(expect.stringContaining("revisão 7"));
    expect(api.publishHeaderAdvertisements).not.toHaveBeenCalled();
    confirmation.mockReturnValue(true);
    fireEvent.click(publishButton);
    await waitFor(() => expect(api.publishHeaderAdvertisements).toHaveBeenCalledWith(7));
  });

  it("marks a published item from an older release when the draft has changed", async () => {
    vi.mocked(api.listHeaderAdvertisements).mockResolvedValue({
      items: [{ ...item, startsAtLocal: "2020-01-01T08:00" }], draftRevision: 8, publishedRevision: 3, publishedDraftRevision: 7, publishedItemIds: [item.id],
    });
    mount();
    expect(await screen.findByText("Publicado · release anterior")).toBeInTheDocument();
  });

  it("switches the non-interactive preview between desktop and mobile content", async () => {
    mount();
    expect(await screen.findByText("Acompanhe a programação da 88 FM")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Prévia mobile" }));
    expect(screen.getByText("Ouça a 88 FM")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Prévia mobile")).queryByRole("link")).toBeNull();
  });
});

it("saves each piece's display and transition timing in the draft", async () => {
  auth.user.permissions = ["header_advertisement.read", "header_advertisement.edit"];
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Nova peça" }));
  fireEvent.change(screen.getByLabelText("Título interno"), { target: { value: "Chamada cronometrada" } });
  fireEvent.change(screen.getByLabelText(/Texto desktop/), { target: { value: "Ouça a rádio" } });
  fireEvent.change(screen.getByLabelText("Tempo em exibição (s)"), { target: { value: "9" } });
  fireEvent.change(screen.getByLabelText("Transição (ms)"), { target: { value: "450" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  await waitFor(() => expect(api.createHeaderAdvertisement).toHaveBeenCalledWith(expect.objectContaining({
    displayDurationMs: 9000, transitionDurationMs: 450,
  })));
});

it("confirms deletion of a published piece without automatically publishing", async () => {
  auth.user.permissions = ["header_advertisement.read", "header_advertisement.edit"];
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Excluir Aviso da programação" }));
  const dialog = screen.getByRole("dialog", { name: "Excluir peça" });
  expect(within(dialog).getByText(/continua no site até publicar/i)).toBeInTheDocument();
  expect(api.deleteHeaderAdvertisement).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Excluir peça" }));
  await waitFor(() => expect(api.deleteHeaderAdvertisement).toHaveBeenCalledWith(item.id));
  expect(api.publishHeaderAdvertisements).not.toHaveBeenCalled();
});

it("cancels deletion without changing the piece and hides deletion from readers", async () => {
  const view = mount();
  expect(await screen.findByText("Aviso da programação")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Excluir Aviso da programação/ })).toBeNull();
  view.unmount();
  auth.user.permissions = ["header_advertisement.read", "header_advertisement.edit"];
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Excluir Aviso da programação" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Excluir peça" })).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.deleteHeaderAdvertisement).not.toHaveBeenCalled();
});
