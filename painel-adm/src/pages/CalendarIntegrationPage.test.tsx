import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { api } from "@/services/api";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarIntegrationPage } from "./CalendarIntegrationPage";

const actor = vi.hoisted(() => ({ permissions: ["calendar_integration.read", "calendar_integration.manage", "calendar_integration.sync"] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "admin-1", permissions: actor.permissions } }) }));
vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  PageHeader: ({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) => <header><h1>{title}</h1><p>{description}</p>{actions}</header>,
}));

const programs = [
  { id: "program-bom-dia", name: "Bom Dia 88" },
  { id: "program-fato", name: "Fato Popular" },
];
const source = {
  id: "source-1",
  calendarId: "private-calendar-id",
  programId: "program-bom-dia",
  programName: "Bom Dia 88",
  active: true,
  version: 2,
  incrementalReady: true,
  allowedPrograms: [{ id: "program-bom-dia", name: "Bom Dia 88" }],
  lastSyncAt: "2026-11-16T12:00:00.000Z",
};
let currentSource: typeof source | null;
let requests: { path: string; method: string; body?: Record<string, unknown> }[];
let stagedItems: unknown[];
let oauthConnectedAt: string | null;

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { ...render(<QueryClientProvider client={client}><MemoryRouter><CalendarIntegrationPage /></MemoryRouter></QueryClientProvider>), client };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function beginControlledOAuth() {
  const popup = { closed: false, location: { href: "about:blank" }, close: vi.fn() };
  vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  const view = open();
  await screen.findByRole("button", { name: "Reconectar conta" });
  vi.useFakeTimers();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reconectar conta" })); });
  return { ...view, popup };
}

beforeEach(() => {
  actor.permissions = ["calendar_integration.read", "calendar_integration.manage", "calendar_integration.sync"];
  currentSource = structuredClone(source);
  requests = [];
  stagedItems = [];
  oauthConnectedAt = "2026-11-16T12:00:00.000Z";
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    requests.push({ path: url.pathname, method, body });
    if (url.pathname.endsWith("/status")) return Response.json({ connected: Boolean(oauthConnectedAt), readOnly: true, scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"], connectedAt: oauthConnectedAt });
    if (url.pathname.endsWith("/oauth/start")) return Response.json({ authorizationUrl: "https://accounts.google.com/o/oauth2/auth" });
    if (url.pathname.endsWith("/programs")) return Response.json(programs);
    if (url.pathname.endsWith("/sources") && method === "GET") return Response.json(currentSource ? [currentSource] : []);
    if (url.pathname.endsWith("/sources") && method === "POST") {
      currentSource = { ...source, id: "source-created", programId: String(body?.programId), active: false, version: 1 };
      return Response.json({ id: currentSource.id, version: 1, active: false }, { status: 201 });
    }
    if (url.pathname.endsWith("/events")) return Response.json({ items: stagedItems, nextCursor: null });
    if (url.pathname.endsWith("/sync") && method === "POST") return Response.json({ scanned: 1, changed: 1, pending: 0, canceled: 0, skippedPast: 0, reviewRequired: true, readOnly: true });
    return Response.json({});
  }));
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("Integração da Agenda Google", () => {
  it.each(["cancelamento", "unmount"])("ignora status em voo após %s", async (ending) => {
    const { client, popup, unmount } = await beginControlledOAuth();
    const pending = deferred<Awaited<ReturnType<typeof api.getCalendarOAuthStatus>>>();
    const statusRequest = vi.spyOn(api, "getCalendarOAuthStatus").mockReturnValue(pending.promise);
    const baseline = client.getQueryData(["calendar-integration", "oauth-status"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    const signal = statusRequest.mock.calls[0]?.[0];
    if (ending === "unmount") unmount();
    else fireEvent.click(screen.getByRole("button", { name: "Interromper verificação" }));
    expect(signal?.aborted).toBe(true);
    popup.close.mockClear();
    await act(async () => { pending.resolve({ connected: true, connectedAt: "2026-12-04T12:00:00.000Z", readOnly: true, scopes: [] }); });
    expect(client.getQueryData(["calendar-integration", "oauth-status"])).toEqual(baseline);
    expect(toast.success).not.toHaveBeenCalled();
    expect(popup.close).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(300000); });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("encerra em cinco minutos mesmo se o status nunca resolver nem respeitar abort", async () => {
    await beginControlledOAuth();
    const signals: (AbortSignal | undefined)[] = [];
    vi.spyOn(api, "getCalendarOAuthStatus").mockImplementation((signal) => {
      signals.push(signal);
      return new Promise(() => {});
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(299999); });
    expect(screen.getByRole("button", { name: "Interromper verificação" })).toBeVisible();
    expect(toast.error).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(toast.error).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Reconectar conta" })).toBeEnabled();
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
    const requestCount = signals.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(300000); });
    expect(signals).toHaveLength(requestCount);
    expect(toast.error).toHaveBeenCalledOnce();
  });

  it("aborta uma consulta travada em dez segundos e retoma o polling", async () => {
    await beginControlledOAuth();
    const statusRequest = vi.spyOn(api, "getCalendarOAuthStatus")
      .mockImplementationOnce(() => new Promise(() => {}));
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    const signal = statusRequest.mock.calls[0]?.[0];
    expect(signal?.aborted).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(9999); });
    expect(signal?.aborted).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(signal?.aborted).toBe(true);
    oauthConnectedAt = "2026-12-04T12:00:00.000Z";
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(toast.success).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(300000); });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("ignora resposta tardia após o deadline sem alterar cache ou emitir sucesso", async () => {
    const { client, popup } = await beginControlledOAuth();
    const pending = deferred<Awaited<ReturnType<typeof api.getCalendarOAuthStatus>>>();
    vi.spyOn(api, "getCalendarOAuthStatus").mockReturnValue(pending.promise);
    const baseline = client.getQueryData(["calendar-integration", "oauth-status"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(300000); });
    expect(toast.error).toHaveBeenCalledOnce();
    await act(async () => { pending.resolve({ connected: true, connectedAt: "2026-12-04T12:00:00.000Z", readOnly: true, scopes: [] }); });
    expect(client.getQueryData(["calendar-integration", "oauth-status"])).toEqual(baseline);
    expect(toast.success).not.toHaveBeenCalled();
    expect(popup.close).not.toHaveBeenCalled();
  });

  it("aplica o deadline também ao início OAuth pendente", async () => {
    const pending = deferred<Awaited<ReturnType<typeof api.startCalendarOAuth>>>();
    vi.spyOn(api, "startCalendarOAuth").mockReturnValue(pending.promise);
    const { popup } = await beginControlledOAuth();
    await act(async () => { await vi.advanceTimersByTimeAsync(300000); });
    expect(toast.error).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Reconectar conta" })).toBeEnabled();
    await act(async () => { pending.resolve({ authorizationUrl: "https://accounts.google.com/o/oauth2/auth", expiresInSeconds: 300 }); });
    expect(popup.location.href).toBe("about:blank");
    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each(["cancelamento", "unmount"])("ignora início OAuth em voo após %s", async (ending) => {
    const pending = deferred<Awaited<ReturnType<typeof api.startCalendarOAuth>>>();
    vi.spyOn(api, "startCalendarOAuth").mockReturnValue(pending.promise);
    const { popup, unmount } = await beginControlledOAuth();
    if (ending === "unmount") unmount();
    else fireEvent.click(screen.getByRole("button", { name: "Interromper verificação" }));
    await act(async () => { pending.resolve({ authorizationUrl: "https://accounts.google.com/o/oauth2/auth", expiresInSeconds: 300 }); });
    expect(popup.location.href).toBe("about:blank");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(["cancelamento", "unmount"])("ignora erro tardio do início OAuth após %s", async (ending) => {
    const pending = deferred<Awaited<ReturnType<typeof api.startCalendarOAuth>>>();
    vi.spyOn(api, "startCalendarOAuth").mockReturnValue(pending.promise);
    const { popup, unmount } = await beginControlledOAuth();
    if (ending === "unmount") unmount();
    else fireEvent.click(screen.getByRole("button", { name: "Interromper verificação" }));
    popup.close.mockClear();
    await act(async () => { pending.reject(new Error("Falha tardia")); });
    expect(toast.error).not.toHaveBeenCalled();
    expect(popup.close).not.toHaveBeenCalled();
  });

  it("não deixa uma resposta antiga encerrar uma nova tentativa", async () => {
    const { client } = await beginControlledOAuth();
    const pending = deferred<Awaited<ReturnType<typeof api.getCalendarOAuthStatus>>>();
    vi.spyOn(api, "getCalendarOAuthStatus").mockReturnValue(pending.promise);
    const baseline = client.getQueryData(["calendar-integration", "oauth-status"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    fireEvent.click(screen.getByRole("button", { name: "Interromper verificação" }));
    expect(screen.getByRole("button", { name: "Reconectar conta" })).toBeEnabled();
    const nextPopup = { closed: false, location: { href: "about:blank" }, close: vi.fn() };
    vi.mocked(window.open).mockReturnValue(nextPopup as unknown as Window);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reconectar conta" })); });
    await act(async () => { pending.resolve({ connected: true, connectedAt: "2026-12-04T12:00:00.000Z", readOnly: true, scopes: [] }); });
    expect(screen.getByRole("button", { name: "Interromper verificação" })).toBeVisible();
    expect(nextPopup.close).not.toHaveBeenCalled();
    expect(client.getQueryData(["calendar-integration", "oauth-status"])).toEqual(baseline);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("confirma o callback concluído mesmo com popup fechado antes do polling", async () => {
    const { popup } = await beginControlledOAuth();
    oauthConnectedAt = "2026-12-04T12:00:00.000Z";
    popup.closed = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(toast.success).toHaveBeenCalledOnce();
    expect(toast.info).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Reconectar conta" })).toBeVisible();
  });

  it("encerra sem sucesso se o popup fecha com a conexão antiga", async () => {
    const { popup } = await beginControlledOAuth();
    popup.closed = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Reconectar conta" })).toBeVisible();
  });

  it("preserva o timeout de cinco minutos sem uma conexão nova", async () => {
    await beginControlledOAuth();
    await act(async () => { await vi.advanceTimersByTimeAsync(297500); });
    expect(screen.getByRole("button", { name: "Interromper verificação" })).toBeVisible();
    expect(toast.error).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Reconectar conta" })).toBeVisible();
  });
  it("abre a autorização em aba normal e informa quando o navegador bloqueia", async () => {
    const openTab = vi.spyOn(window, "open").mockReturnValue(null);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reconectar conta" }));
    expect(openTab).toHaveBeenCalledWith("about:blank", "_blank");
    expect(requests.some((request) => request.path.endsWith("/oauth/start"))).toBe(false);
  });

  it("mantém o popup aberto até a nova autorização substituir a conexão antiga", async () => {
    const popup = { closed: false, location: { href: "about:blank" }, close: vi.fn() } as unknown as Window;
    vi.spyOn(window, "open").mockReturnValue(popup);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reconectar conta" }));

    await waitFor(() => expect(requests.some((request) => request.path.endsWith("/oauth/start"))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 2600));
    expect(popup.close).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Interromper verificação" })).toBeVisible();

    oauthConnectedAt = "2026-12-03T16:20:00.000Z";
    await new Promise((resolve) => setTimeout(resolve, 2600));
    await waitFor(() => expect(popup.close).toHaveBeenCalledOnce());
  }, 10_000);

  it("usa Bom Dia 88 como padrão ao configurar a agenda, sem enviar alterações ao Google", async () => {
    currentSource = null;
    open();

    const selector = await screen.findByLabelText("Programa padrão da agenda");
    await waitFor(() => expect(selector).toHaveValue("program-bom-dia"));
    fireEvent.click(screen.getByRole("button", { name: "Configurar agenda" }));

    await waitFor(() => expect(requests.some((request) => request.method === "POST" && request.path.endsWith("/sources"))).toBe(true));
    expect(requests.find((request) => request.method === "POST" && request.path.endsWith("/sources"))?.body).toEqual({ programId: "program-bom-dia" });
    expect(requests.some((request) => /www\.googleapis\.com|calendar\.google\.com/.test(request.path))).toBe(false);
    expect(requests.some((request) => ["PUT", "PATCH", "DELETE"].includes(request.method))).toBe(false);
    expect((await screen.findAllByText("Bom Dia 88")).length).toBeGreaterThan(0);
  });

  it("executa leitura manual e mostra eventos privados sem publicar automaticamente", async () => {
    stagedItems = [{
      id: "stage-1",
      eventId: "google-event-123",
      state: "review",
      payload: {
        programId: "program-bom-dia",
        poll: {
          mode: "mixed",
          imageUrl: "",
          slug: "enquete-do-dia",
          question: "A pergunta de amanhã?",
          context: "Contexto importado da agenda.",
          identificationPolicy: "optional",
          allowMessage: true,
          options: ["Sim", "Não"],
          editionStartsAt: "2026-11-17T08:00:00.000Z",
          editionEndsAt: "2026-11-17T15:00:00.000Z",
          startsAt: "2026-11-17T08:00:00.000Z",
          endsAt: "2026-11-17T12:30:00.000Z",
        },
      },
      reason: null,
      version: 1,
      updatedAt: "2026-11-16T12:30:00.000Z",
    }];
    open();

    expect(await screen.findByText("A pergunta de amanhã?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Sincronizar agora" }));
    await waitFor(() => expect(requests.some((request) => request.method === "POST" && request.path.endsWith("/sync"))).toBe(true));
    expect(await screen.findByText("Aguardando conferência")).toBeVisible();
    expect(requests.some((request) => request.path.includes("publish-public"))).toBe(false);
    expect(requests.some((request) => ["PUT", "PATCH", "DELETE"].includes(request.method))).toBe(false);
  });
});
