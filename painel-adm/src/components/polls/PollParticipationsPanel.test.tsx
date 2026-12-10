import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PollParticipationsPanel } from "./PollParticipationsPanel";
import { api, ApiError } from "@/services/api";
import type { ProgramParticipation } from "@/types/participations";

if (!Element.prototype.scrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: () => {} });

afterEach(() => vi.unstubAllGlobals());

const auth = vi.hoisted(() => ({ user: { id: "actor-one", permissions: ["participation.read"] } as { id: string; permissions: string[] } | null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
type Page = Awaited<ReturnType<typeof api.listParticipations>>;
function message(id: string, overrides: Partial<ProgramParticipation> = {}): ProgramParticipation {
  return Object.assign({ id, pollId: "poll-one", programId: "program", programName: "Programa", pollQuestion: "Pergunta", editionStartsAt: "2026-11-23T00:00:00Z", editionEndsAt: "2026-11-24T00:00:00Z", receivedAt: "2026-11-23T02:30:00Z", state: "selected", version: 4, displayName: `Pessoa ${id}`, neighborhood: "Centro", message: `Opinião completa ${id}`, moderationNote: "NEVER_CACHE_PRIVATE_NOTE", moderatedAt: "2026-11-23T02:35:00Z", phone: "24999998888", email: "NEVER_CACHE_EMAIL@example.test" }, overrides);
}
const first: Page = { items: [message("m1"), message("m2"), message("m3")], nextCursor: "cursor-one" };
function open(initialPoll = "poll-one") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let pollId = initialPoll;
  const tree = (): ReactNode => <QueryClientProvider client={client}><PollParticipationsPanel pollId={pollId} /></QueryClientProvider>;
  const view = render(tree());
  return { ...view, client, update: (next = pollId) => { pollId = next; view.rerender(tree()); } };
}
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const row = (id: string) => screen.getByRole("button", { name: new RegExp(`Abrir participação de Pessoa ${id},`) });
const scrollBody = () => document.querySelector<HTMLDivElement>(".poll-participations-scroll")!;
function cachedData(client: QueryClient) { return client.getQueryCache().getAll().map((query) => query.state.data); }
async function loaded() { return screen.findByRole("button", { name: /Abrir participação de Pessoa m1,/ }); }
beforeEach(() => {
  auth.user = { id: "actor-one", permissions: ["participation.read"] };
  vi.spyOn(api, "listParticipations").mockResolvedValue(first);
  vi.spyOn(api, "getParticipation");
  vi.spyOn(api, "moderateParticipation");
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
});

describe("PollParticipationsPanel private contract", () => {
  it("loads one explicit cursor page, with API order and cancellation, without fetching details", async () => {
    open();
    await loaded();
    expect(api.listParticipations).toHaveBeenCalledTimes(1);
    expect(api.listParticipations).toHaveBeenCalledWith({ pollId: "poll-one", order: "newest", after: undefined }, expect.any(AbortSignal));
    expect(screen.getByRole("button", { name: "Carregar mais participações" })).toBeEnabled();
    expect(api.getParticipation).not.toHaveBeenCalled();
    expect(api.moderateParticipation).not.toHaveBeenCalled();
    expect(screen.getByText(/Horários em Brasília/)).toBeVisible();
    expect(within(row("m1")).getByText(/22\/11\/2026/)).toBeVisible();
  });
  it.each([null, [], ["participation.moderate"], ["poll.read"], ["poll.results.read"]])("never queries without the specific participation capability %j", (permissions) => {
    auth.user = permissions ? { id: "actor-one", permissions } : null;
    open();
    expect(api.listParticipations).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Participações privadas" })).not.toBeInTheDocument();
  });
  it("stores only the projected presentation fields, excludes foreign polls and legacy/private fields", async () => {
    vi.mocked(api.listParticipations).mockResolvedValue({ items: [...first.items, message("foreign", { pollId: "another-poll" })], nextCursor: null });
    const view = open();
    await loaded();
    expect(screen.queryByText("Pessoa foreign")).not.toBeInTheDocument();
    const data = cachedData(view.client)[0] as { pages: Array<{ items: unknown[] }>; pageParams: string[] };
    expect(data.pageParams).toEqual([""]);
    expect(data.pages[0].items[0]).toEqual({ id: "m1", displayName: "Pessoa m1", neighborhood: "Centro", message: "Opinião completa m1", receivedAt: "2026-11-23T02:30:00Z" });
    for (const forbidden of ["NEVER_CACHE", "moderationNote", "moderatedAt", "phone", "email", "selected", "programName", "pollQuestion"]) expect(JSON.stringify(data)).not.toContain(forbidden);
    expect(document.body).not.toHaveTextContent("24999998888");
    expect(document.body).not.toHaveTextContent("NEVER_CACHE");
  });
  it("renders anonymous and long untrusted messages as text, not markup, without invented vote state", async () => {
    const text = '<img src="x" onerror="alert(1)">\nOpinião completa';
    vi.mocked(api.listParticipations).mockResolvedValue({ items: [message("anonymous", { displayName: null, neighborhood: null, message: text })], nextCursor: null });
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Abrir participação de participante anônimo/ }));
    expect(screen.getByRole("heading", { name: "Participação anônima" })).toBeVisible();
    expect(screen.getByText(/Opinião completa/).textContent).toBe(text);
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(screen.queryByText(/Resposta:|Selecionada|Revisada/)).not.toBeInTheDocument();
  });
  it("searches only loaded messages in memory with accent-insensitive matching and no requests/storage", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    vi.mocked(api.listParticipations).mockResolvedValue({ items: [message("m1", { message: "Minha EXPERIÊNCIA na rádio" }), message("m2")], nextCursor: "cursor-one" });
    open();
    await loaded();
    const location = window.location.href;
    fireEvent.change(screen.getByLabelText("Buscar nas participações carregadas"), { target: { value: "experiencia" } });
    expect(row("m1")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Pessoa m2,/ })).not.toBeInTheDocument();
    expect(api.listParticipations).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe(location);
    expect(storage).not.toHaveBeenCalled();
    expect(screen.getByText(/Busca somente nos 2 registros carregados/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Buscar nas participações carregadas"), { target: { value: "nenhuma correspondência" } });
    expect(screen.getByText("Nenhuma participação corresponde à busca nos registros carregados")).toBeVisible();
    expect(screen.getByRole("button", { name: "Carregar mais participações" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
    expect(row("m1")).toBeVisible();
  });
  it("keeps loaded search active when explicitly appending another page and deduplicates ids", async () => {
    vi.mocked(api.listParticipations).mockResolvedValueOnce(first).mockResolvedValue({ items: [message("m3"), message("m4", { message: "Texto procurado" })], nextCursor: null });
    open();
    await loaded();
    fireEvent.change(screen.getByLabelText("Buscar nas participações carregadas"), { target: { value: "procurado" } });
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais participações" }));
    expect(await screen.findByRole("button", { name: /Pessoa m4,/ })).toBeVisible();
    expect(api.listParticipations).toHaveBeenLastCalledWith({ pollId: "poll-one", order: "newest", after: "cursor-one" }, expect.any(AbortSignal));
    expect(screen.getByText(/Busca somente nos 4 registros carregados/)).toBeVisible();
    expect(screen.getByLabelText("Buscar nas participações carregadas")).toHaveValue("procurado");
    expect(api.listParticipations).toHaveBeenCalledTimes(2);
  });
  it("sends order to the server and resets private selection/search instead of sorting the whole database locally", async () => {
    const view = open();
    await loaded();
    fireEvent.change(screen.getByLabelText("Buscar nas participações carregadas"), { target: { value: "m1" } });
    fireEvent.click(row("m1"));
    vi.mocked(api.listParticipations).mockResolvedValue({ items: [message("oldest")], nextCursor: null });
    fireEvent.change(screen.getByLabelText("Ordem das participações"), { target: { value: "oldest" } });
    expect(await screen.findByRole("button", { name: /Pessoa oldest,/ })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Pessoa m1" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Buscar nas participações carregadas")).toHaveValue("");
    expect(api.listParticipations).toHaveBeenLastCalledWith({ pollId: "poll-one", order: "oldest", after: undefined }, expect.any(AbortSignal));
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(1));
  });
  it("opens inline, moves previous/next and returns focus to the current loaded row", async () => {
    vi.mocked(api.listParticipations).mockResolvedValueOnce(first).mockResolvedValue({ items: [message("m4")], nextCursor: null });
    open();
    await loaded();
    scrollBody().scrollTop = 180;
    fireEvent.click(row("m3"));
    const reader = screen.getByRole("region", { name: "Pessoa m3" });
    expect(reader).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Próxima participação" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais participações" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Próxima participação" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Próxima participação" }));
    expect(screen.getByRole("heading", { name: "Pessoa m4" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Voltar às participações" }));
    expect(row("m4")).toHaveFocus();
    expect(scrollBody().scrollTop).toBe(180);
    expect(screen.getAllByRole("button", { name: /Abrir participação de Pessoa/ })).toHaveLength(4);
    fireEvent.click(row("m1"));
    expect(screen.getByRole("button", { name: "Participação anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima participação" }));
    fireEvent.click(screen.getByRole("button", { name: "Participação anterior" }));
    expect(screen.getByRole("heading", { name: "Pessoa m1" })).toBeVisible();
  });
  it("maintains reader id and scroll during a manual refresh and a parent filter rerender", async () => {
    const view = open();
    await loaded();
    fireEvent.click(row("m2"));
    scrollBody().scrollTop = 180;
    view.update();
    expect(screen.getByRole("heading", { name: "Pessoa m2" })).toBeVisible();
    expect(scrollBody().scrollTop).toBe(180);
    vi.mocked(api.listParticipations).mockResolvedValue({ items: [message("new"), ...first.items], nextCursor: null });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar participações" }));
    await waitFor(() => expect(api.listParticipations).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(scrollBody().scrollTop).toBe(180));
    expect(screen.getByRole("heading", { name: "Pessoa m2" })).toBeVisible();
  });
  it("restores the visible list anchor when a refresh prepends a new message", async () => {
    open();
    await loaded();
    const body = scrollBody();
    body.scrollTop = 180;
    Object.defineProperties(body, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 300 } });
    let top = 100;
    vi.spyOn(row("m1"), "getBoundingClientRect").mockImplementation(() => ({ top, bottom: top + 40, left: 0, right: 100, width: 100, height: 40, x: 0, y: top, toJSON: () => ({}) }));
    vi.mocked(api.listParticipations).mockImplementation(async () => { top = 140; return { items: [message("new"), ...first.items], nextCursor: null }; });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar participações" }));
    await screen.findByRole("button", { name: /Pessoa new,/ });
    await waitFor(() => expect(body.scrollTop).toBe(220));
  });
  it("does not show a cached message removed by refresh or auto-select another message", async () => {
    open(); await loaded(); fireEvent.click(row("m2"));
    vi.mocked(api.listParticipations).mockResolvedValue({ items: [message("m1")], nextCursor: null });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar participações" }));
    expect(await screen.findByText("Participação não disponível nos registros carregados")).toBeVisible();
    expect(screen.queryByText("Opinião completa m2")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar às participações" }));
    expect(row("m1")).toBeVisible();
  });
  it("handles loading and successful empty results without fabricating global totals", async () => {
    const pending = deferred<Page>();
    vi.mocked(api.listParticipations).mockReturnValueOnce(pending.promise);
    open();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando participações");
    expect(screen.queryByText("Nenhuma participação carregada")).not.toBeInTheDocument();
    await act(async () => pending.resolve({ items: [], nextCursor: null }));
    expect(await screen.findByText("Nenhuma participação carregada")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Carregar mais participações" })).not.toBeInTheDocument();
  });
  it("retries a safe initial network error without reflecting private diagnostics", async () => {
    vi.mocked(api.listParticipations).mockRejectedValueOnce(new Error("NEVER_ECHO_BACKEND"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar");
    expect(document.body).not.toHaveTextContent("NEVER_ECHO_BACKEND");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByRole("button", { name: /Pessoa m1,/ })).toBeVisible();
  });
  it("retains only already loaded authorized data after a load-more network error, with explicit retry", async () => {
    vi.mocked(api.listParticipations).mockResolvedValueOnce(first).mockRejectedValueOnce(new Error("private network diagnostics")).mockResolvedValue({ items: [message("m4")], nextCursor: null });
    open(); await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais participações" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("registros já carregados foram mantidos");
    expect(row("m1")).toBeVisible();
    expect(document.body).not.toHaveTextContent("private network diagnostics");
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais participações" }));
    expect(await screen.findByRole("button", { name: /Pessoa m4,/ })).toBeVisible();
  });
  it("stops repeated cursors without issuing unbounded requests", async () => {
    vi.mocked(api.listParticipations).mockResolvedValueOnce(first).mockResolvedValue({ items: [message("m4")], nextCursor: "cursor-one" });
    open(); await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais participações" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("cursor repetido");
    expect(screen.queryByRole("button", { name: "Carregar mais participações" })).not.toBeInTheDocument();
    expect(api.listParticipations).toHaveBeenCalledTimes(2);
  });
  it.each([401, 403, 404])("purges every private message page and reader after access error %s", async (status) => {
    const view = open(); await loaded(); fireEvent.click(row("m1"));
    vi.mocked(api.listParticipations).mockRejectedValue(new ApiError(status, "DENIED", "NEVER_ECHO_PRIVATE"));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar participações" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Acesso às participações indisponível");
    expect(screen.queryByRole("heading", { name: "Pessoa m1" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Opinião completa m1");
    expect(document.body).not.toHaveTextContent("NEVER_ECHO_PRIVATE");
    await waitFor(() => expect(JSON.stringify(cachedData(view.client))).not.toContain("Opinião completa"));
  });
  it("aborts and purges loaded data immediately on capability revocation", async () => {
    const view = open(); await loaded();
    auth.user = { id: "actor-one", permissions: ["poll.results.read"] };
    view.update();
    expect(screen.queryByText("Pessoa m1")).not.toBeInTheDocument();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
  it.each(["actor", "poll", "capabilities", "order", "unmount"] as const)("aborts pending reads and ignores late old responses on %s change", async (change) => {
    const pending = deferred<Page>();
    vi.mocked(api.listParticipations).mockReturnValueOnce(pending.promise).mockResolvedValue({ items: [], nextCursor: null });
    const view = open();
    await waitFor(() => expect(api.listParticipations).toHaveBeenCalledTimes(1));
    const signal = vi.mocked(api.listParticipations).mock.calls[0][1]!;
    if (change === "actor") { auth.user = { id: "actor-two", permissions: ["participation.read"] }; view.update(); }
    if (change === "poll") view.update("poll-two");
    if (change === "capabilities") { auth.user = { id: "actor-one", permissions: ["participation.read", "poll.results.read"] }; view.update(); }
    if (change === "order") fireEvent.change(screen.getByLabelText("Ordem das participações"), { target: { value: "oldest" } });
    if (change === "unmount") view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(first));
    expect(screen.queryByText("Pessoa m1")).not.toBeInTheDocument();
    expect(JSON.stringify(cachedData(view.client))).not.toContain("Opinião completa");
    if (change !== "unmount") view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
  it("does not reuse loaded data or in-memory search/reader when actor changes", async () => {
    const view = open(); await loaded();
    fireEvent.change(screen.getByLabelText("Buscar nas participações carregadas"), { target: { value: "m1" } });
    fireEvent.click(row("m1"));
    auth.user = { id: "actor-two", permissions: ["participation.read"] };
    vi.mocked(api.listParticipations).mockResolvedValue({ items: [message("other")], nextCursor: null });
    view.update();
    expect(await screen.findByRole("button", { name: /Pessoa other,/ })).toBeVisible();
    expect(screen.getByLabelText("Buscar nas participações carregadas")).toHaveValue("");
    expect(screen.queryByRole("heading", { name: "Pessoa m1" })).not.toBeInTheDocument();
    const keys = view.client.getQueryCache().getAll().map((item) => item.queryKey);
    expect(keys.every((key) => String(key[1]).includes("actor-two"))).toBe(true);
    expect(keys.every((key) => key[0] === "poll-private" && key[2] === "poll-one" && key[3] === "messages" && key[4] === "newest")).toBe(true);
  });
  it("never refetches private messages due to focus, reconnection, timers or an unchanged capability set", async () => {
    const view = open(); await loaded();
    await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); onlineManager.setOnline(false); onlineManager.setOnline(true); });
    auth.user = { id: "actor-one", permissions: ["participation.read"] }; view.update();
    vi.useFakeTimers();
    try { await act(async () => { vi.advanceTimersByTime(900000); }); expect(api.listParticipations).toHaveBeenCalledTimes(1); }
    finally { vi.useRealTimers(); focusManager.setFocused(undefined); onlineManager.setOnline(true); }
    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
});

it("shows only an error, not a successful empty state, after an empty page refresh fails", async () => {
  vi.mocked(api.listParticipations).mockResolvedValueOnce({ items: [], nextCursor: null }).mockRejectedValueOnce(new ApiError(503, "UNAVAILABLE", "private diagnostics"));
  open();
  expect(await screen.findByText("Nenhuma participação carregada")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Atualizar participações" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar as participações");
  expect(screen.queryByText("Nenhuma participação carregada")).not.toBeInTheDocument();
  expect(screen.queryByText("As participações autorizadas desta enquete aparecerão aqui.")).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("private diagnostics");
});

it("uses the existing no-store request utility and forwards an actual AbortSignal", async () => {
  vi.mocked(api.listParticipations).mockRestore();
  const fetcher = vi.fn().mockResolvedValue(Response.json(first));
  vi.stubGlobal("fetch", fetcher);
  open();
  await loaded();
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, options] = fetcher.mock.calls[0];
  const parsed = new URL(url);
  expect(parsed.pathname).toBe("/api/admin/participations");
  expect(Object.fromEntries(parsed.searchParams)).toEqual({ pollId: "poll-one", order: "newest" });
  expect(options).toMatchObject({ cache: "no-store", signal: expect.any(AbortSignal) });
  expect(options.body).toBeUndefined();
});
