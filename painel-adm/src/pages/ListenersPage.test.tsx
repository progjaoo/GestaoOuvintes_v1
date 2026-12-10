import { cloneElement, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { ListenersPage } from "./ListenersPage";
import { api, ApiError } from "@/services/api";
import type { ListenerDetailResponse, ListenerListResponse, ListenerProfile } from "@/types/listeners";

const auth = vi.hoisted(() => ({ user: { id: "operator", permissions: ["listener.read"] as string[] } }));
Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: auth.user, isAuthenticated: true, isRestoring: false }) }));
vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  PageHeader: ({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) => <header><h1>{title}</h1><p>{description}</p>{actions}</header>,
}));
const profile: ListenerProfile = {
  id: "listener-1", name: "Ana Silva", city: "Volta Redonda", neighborhood: "Centro",
  status: "active", createdAt: "2026-11-20T10:00:00Z", origin: "web", accountStatus: "verified",
  email: "ana@example.com", phone: "24999998888", cpfMasked: "***.456.789-**", participationsCount: 1,
};
const list: ListenerListResponse = { data: [profile], pagination: { page: 1, pageSize: 20, total: 21, totalPages: 2 } };
const detail: ListenerDetailResponse = { profile, participations: [{ id: "participation-1", campaignName: "Campanha de Natal", status: "confirmed", createdAt: profile.createdAt, source: "expo_android" }], pollParticipationsCount: 3 };
function open(ui = <ListenersPage />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={["/ouvintes/perfis"]}>{cloneElement(ui)}</MemoryRouter></QueryClientProvider>;
  const view = render(wrap());
  return { client, ...view, rerenderPage: () => view.rerender(wrap()) };
}
async function chooseOption(label: string, option: string) {
  const trigger = screen.getByRole("combobox", { name: label });
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
async function clickProfile(name = "Ana Silva") {
  fireEvent.click((await screen.findAllByRole("button", { name: `Ver perfil de ${name}` }))[0]);
}
beforeEach(() => {
  vi.restoreAllMocks();
  auth.user = { id: "operator", permissions: ["listener.read"] };
  vi.spyOn(api, "listListeners").mockResolvedValue(list);
  vi.spyOn(api, "getListener").mockResolvedValue(detail);
});
afterEach(() => cleanup());
describe("Ouvintes", () => {
  it("shows loading without fabricated empty results", async () => {
    let resolve!: (value: ListenerListResponse) => void;
    vi.mocked(api.listListeners).mockReturnValue(new Promise((done) => { resolve = done; }));
    open();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando ouvintes");
    expect(screen.queryByText(/Nenhum ouvinte/)).not.toBeInTheDocument();
    await act(async () => resolve(list));
    expect(await screen.findByRole("table", { name: "Ouvintes" })).toBeVisible();
  });
  it("renders a readable read-only table from the data contract", async () => {
    open();
    const table = await screen.findByRole("table", { name: "Ouvintes" });
    for (const text of ["Ana Silva", "Volta Redonda", "Conta verificada", "Site", "Ativo"]) expect(within(table).getByText(text)).toBeVisible();
    expect(api.listListeners).toHaveBeenCalledWith({ page: 1, pageSize: 20 }, expect.any(AbortSignal));
    expect(screen.queryByRole("button", { name: /exportar|criar|editar|excluir|salvar|csv|excel/i })).not.toBeInTheDocument();
  });
  it("debounces one search, origin and record-type filter and preserves them through pagination", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
    await waitFor(() => expect(api.listListeners).toHaveBeenLastCalledWith({ page: 2, pageSize: 20 }, expect.any(AbortSignal)));
    expect(screen.getAllByRole("combobox", { name: "Tipo de registro" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Contas verificadas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Perfis sem conta (legados)" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Cidade")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplicar filtros" })).not.toBeInTheDocument();

    const previousCallCount = vi.mocked(api.listListeners).mock.calls.length;
    fireEvent.change(screen.getByLabelText("Buscar ouvinte"), { target: { value: "  Ana  " } });
    await chooseOption("Origem do perfil", "Aplicativo iOS");
    await chooseOption("Tipo de registro", "Conta verificada");
    expect(api.listListeners).toHaveBeenCalledTimes(previousCallCount);

    const filtered = { page: 1, pageSize: 20, q: "Ana", origin: "expo_ios", accountStatus: "verified" };
    await waitFor(() => expect(api.listListeners).toHaveBeenLastCalledWith(filtered, expect.any(AbortSignal)));
    fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
    await waitFor(() => expect(api.listListeners).toHaveBeenLastCalledWith({ ...filtered, page: 2 }, expect.any(AbortSignal)));

    await chooseOption("Tipo de registro", "Perfil legado sem conta");
    await waitFor(() => expect(api.listListeners).toHaveBeenLastCalledWith({ ...filtered, page: 1, accountStatus: "legacy" }, expect.any(AbortSignal)));
  });
  it("supports all origins and omits pending accounts that do not yet have a profile", async () => {
    open();
    await screen.findByRole("table", { name: "Ouvintes" });
    expect(screen.getAllByRole("combobox", { name: "Tipo de registro" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Contas verificadas|Perfis sem conta/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Contas pendentes ainda não possuem perfil/)).toBeVisible();
  });
  it("shows empty results only after a successful request", async () => {
    vi.mocked(api.listListeners).mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    open();
    expect(await screen.findByText(/Nenhum ouvinte encontrado/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Próxima" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("shows a safe list error and retries", async () => {
    vi.mocked(api.listListeners).mockRejectedValueOnce(new Error("sensitive backend diagnostics"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar os ouvintes");
    expect(screen.queryByText(/sensitive backend/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nenhum ouvinte/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect((await screen.findAllByText("Ana Silva"))[0]).toBeVisible();
  });
  it("loads detail on demand, displays history and closes accessibly", async () => {
    auth.user.permissions.push("listener.phone.read");
    open();
    expect(api.getListener).not.toHaveBeenCalled();
    await clickProfile();
    const dialog = await screen.findByRole("dialog", { name: "Perfil do ouvinte" });
    expect(await within(dialog).findByText("Campanha de Natal")).toBeVisible();
    for (const text of ["***.456.789-**", "(24) 99999-8888", "Aplicativo Android", "3"]) expect(within(dialog).getByText(text)).toBeVisible();
    expect(within(dialog).getByText("Mensagens identificadas em enquetes")).toBeVisible();
    expect(api.getListener).toHaveBeenCalledWith("listener-1", expect.any(AbortSignal));
    fireEvent.click(within(dialog).getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("shows loading and retry states inside the detail", async () => {
    let reject!: (error: Error) => void;
    vi.mocked(api.getListener).mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail; }));
    open();
    await clickProfile();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("status")).toHaveTextContent("Carregando perfil");
    await act(async () => reject(new ApiError(403, "FORBIDDEN", "Private diagnostic")));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Não foi possível carregar o perfil");
    expect(within(dialog).queryByText("Private diagnostic")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Tentar novamente" }));
    expect(await within(dialog).findByText("Campanha de Natal")).toBeVisible();
  });
  it("never displays a returned phone without listener.phone.read", async () => {
    open();
    expect((await screen.findAllByText("Ana Silva"))[0]).toBeVisible();
    expect(screen.queryByRole("columnheader", { name: "Telefone" })).not.toBeInTheDocument();
    await clickProfile();
    expect(await screen.findByText("Acesso restrito")).toBeVisible();
    expect(document.body).not.toHaveTextContent("24999998888");
    expect(document.body).not.toHaveTextContent("(24) 99999-8888");
  });
  it("handles server-filtered null contacts and empty legacy history", async () => {
    auth.user.permissions.push("listener.phone.read");
    const legacy = { ...profile, origin: "legacy" as const, accountStatus: "legacy" as const, email: null, phone: null, cpfMasked: null, participationsCount: 0 };
    vi.mocked(api.listListeners).mockResolvedValue({ ...list, data: [legacy] });
    vi.mocked(api.getListener).mockResolvedValue({ profile: legacy, participations: [], pollParticipationsCount: 0 });
    open();
    expect((await screen.findAllByText("E-mail não informado ou restrito"))[0]).toBeVisible();
    expect(within(screen.getByRole("table", { name: "Ouvintes" })).getByText("Perfil legado sem conta")).toBeVisible();
    await clickProfile();
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText("Nenhuma participação em campanhas registrada.")).toBeVisible();
    expect(within(dialog).getAllByText("Não informado ou acesso restrito")).toHaveLength(2);
    expect(within(dialog).getByText("Não disponível")).toBeVisible();
    expect(within(dialog).getByText("0")).toBeVisible();
  });
  it("fails closed for full CPF values and never renders extra CPF fields", async () => {
    vi.mocked(api.getListener).mockResolvedValue({ ...detail, profile: Object.assign({}, profile, { cpfMasked: "123.456.789-09", cpf: "12345678909" }) });
    open();
    await clickProfile();
    expect(await screen.findByText("Não disponível")).toBeVisible();
    expect(document.body).not.toHaveTextContent("123.456.789-09");
    expect(document.body).not.toHaveTextContent("12345678909");
  });
  it("renders untrusted profile strings as text, not HTML", async () => {
    const name = '<img src="x" onerror="alert(1)">';
    vi.mocked(api.listListeners).mockResolvedValue({ ...list, data: [{ ...profile, name }] });
    vi.mocked(api.getListener).mockResolvedValue({ ...detail, profile: { ...profile, name } });
    open();
    expect((await screen.findAllByText(name))[0]).toBeVisible();
    await clickProfile(name);
    expect(await within(screen.getByRole("dialog")).findByText(name)).toBeVisible();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });
  it("hides stale profiles when a refresh is denied", async () => {
    open();
    expect((await screen.findAllByText("Ana Silva"))[0]).toBeVisible();
    vi.mocked(api.listListeners).mockRejectedValue(new ApiError(403, "FORBIDDEN", "Denied"));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText("ana@example.com")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Próxima" })).not.toBeInTheDocument();
  });
  it("does not reuse private cached data after permission changes", async () => {
    auth.user.permissions.push("listener.phone.read");
    const view = open();
    expect((await screen.findAllByText("(24) 99999-8888"))[0]).toBeVisible();
    auth.user.permissions = ["listener.read"];
    vi.mocked(api.listListeners).mockReturnValue(new Promise(() => {}));
    view.rerenderPage();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando ouvintes");
    expect(screen.queryByText("ana@example.com")).not.toBeInTheDocument();
    expect(screen.queryByText("(24) 99999-8888")).not.toBeInTheDocument();
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
  it("guards the new route with listener.read and makes no request on denial", async () => {
    auth.user.permissions = ["campaign.read"];
    open(<App />);
    expect(await screen.findByRole("heading", { name: "Acesso não autorizado" })).toBeVisible();
    expect(api.listListeners).not.toHaveBeenCalled();
    expect(api.getListener).not.toHaveBeenCalled();
  });
  it("opens the new route for listener.read", async () => {
    open(<App />);
    expect(await screen.findByRole("heading", { name: "Cadastros" })).toBeVisible();
    expect((await screen.findAllByText("Ana Silva"))[0]).toBeVisible();
  });
});


describe("Histórico paginado do ouvinte", () => {
  it("loads subsequent pages without truncating at 100 records and returns to page one", async () => {
    vi.mocked(api.getListener).mockImplementation(async (_id, _signal, history) => ({
      ...detail,
      participations: [{ ...detail.participations[0], campaignName: history?.page === 2 ? "Segunda página" : "Primeira página" }],
      participationsPagination: { page: history?.page ?? 1, pageSize: 20, total: 121, totalPages: 7 },
    }));
    open();
    await clickProfile();
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText("Primeira página")).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Próxima" }));
    expect(await within(dialog).findByText("Segunda página")).toBeVisible();
    expect(api.getListener).toHaveBeenLastCalledWith("listener-1", expect.any(AbortSignal), { page: 2, pageSize: 20 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Anterior" }));
    expect(await within(dialog).findByText("Primeira página")).toBeVisible();
  });
});

it("exposes real origin and account-status options without a second account filter", async () => {
  open();
  await screen.findByRole("table", { name: "Ouvintes" });
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Origem do perfil" }), { key: "ArrowDown" });
  expect(await screen.findByRole("option", { name: "Site" })).toBeVisible();
  expect(screen.getByRole("option", { name: "Aplicativo iOS" })).toBeVisible();
  expect(screen.getByRole("option", { name: "Aplicativo Android" })).toBeVisible();
  expect(screen.getByRole("option", { name: "Base legada" })).toBeVisible();
  fireEvent.click(screen.getByRole("option", { name: "Site" }));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Tipo de registro" }), { key: "ArrowDown" });
  await screen.findByRole("option", { name: "Todos os perfis" });
  expect(screen.getByRole("option", { name: "Conta verificada" })).toBeVisible();
  expect(screen.getByRole("option", { name: "Perfil legado sem conta" })).toBeVisible();
  expect(screen.queryByRole("option", { name: "Pendente" })).not.toBeInTheDocument();
  expect(screen.getByText(/Conta verificada não significa inscrição/)).toBeVisible();
  expect(screen.queryByRole("link", { name: /workspace de enquetes/ })).not.toBeInTheDocument();
});

it("links the existing poll workspace only with participation.read", () => {
  auth.user.permissions.push("participation.read");
  open();
  expect(screen.getByRole("link", { name: /workspace de enquetes/ })).toHaveAttribute("href", "/enquetes/gestao");
});

it("resets the directory and closes details on actor switch without old PII", async () => {
  auth.user.permissions.push("listener.phone.read");
  const view = open();
  await clickProfile();
  await within(screen.getByRole("dialog")).findByText("Campanha de Natal");
  auth.user = { id: "other", permissions: ["listener.read"] };
  vi.mocked(api.listListeners).mockReturnValue(new Promise(() => {}));
  view.rerenderPage();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("ana@example.com");
  expect(document.body).not.toHaveTextContent("***.456.789-**");
  expect(screen.getByRole("status")).toHaveTextContent("Carregando");
});

it("hides previously loaded detail contacts on a 403 history response", async () => {
  auth.user.permissions.push("listener.phone.read");
  vi.mocked(api.getListener).mockResolvedValue({ ...detail, participationsPagination: { page: 1, pageSize: 20, total: 21, totalPages: 2 } });
  open();
  await clickProfile();
  const dialog = screen.getByRole("dialog");
  await within(dialog).findByText("ana@example.com");
  vi.mocked(api.getListener).mockRejectedValue(new ApiError(403, "FORBIDDEN", "internal"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Próxima" }));
  expect(await within(dialog).findByRole("alert")).toBeVisible();
  expect(within(dialog).queryByText("ana@example.com")).not.toBeInTheDocument();
  expect(within(dialog).queryByText("***.456.789-**")).not.toBeInTheDocument();
});
it('labels participation count without inventing a legacy-only origin',async()=>{open();expect(await screen.findByRole('columnheader',{name:'Participações vinculadas'})).toBeVisible();expect(screen.queryByRole('columnheader',{name:'Vínculos legados'})).not.toBeInTheDocument();});
