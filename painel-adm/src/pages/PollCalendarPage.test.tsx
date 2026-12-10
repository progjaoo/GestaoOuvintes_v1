import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PollCalendarPage } from "./PollCalendarPage";

const auth = vi.hoisted(() => ({ user: { permissions: ["calendar_integration.read", "poll.read", "poll.manage"] } }));
const calendarApi = vi.hoisted(() => ({ listPollCalendar: vi.fn(), listCalendarSources: vi.fn(), syncCalendarSource: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/services/api", () => ({ api: calendarApi }));
vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  PageHeader: ({ title, actions }: { title: string; actions?: ReactNode }) => <header><h1>{title}</h1>{actions}</header>,
}));

const response = {
  items: [{
    id: "stage-1", title: "Pergunta real da agenda?", programId: "program-1", programName: "Bom Dia 88",
    startDate: "2026-11-17", endDate: "2026-11-18", startsAt: "2026-11-17T12:30:00.000Z", endsAt: "2026-11-17T15:00:00.000Z",
    allDay: false, origin: "google_calendar" as const, importState: "review" as const, state: "review" as const,
    reason: "INVALID_CONFIG" as const, linkedPollId: null, pollState: null, updatedAt: "2026-11-17T12:00:00.000Z",
  }],
  nextCursor: null, from: "2026-11-01", to: "2026-12-06", timezone: "America/Sao_Paulo" as const,
  readOnly: true as const, configured: true, connected: true, lastSyncedAt: "2026-11-17T12:00:00.000Z",
};

function LocationProbe() {
  return <output data-testid="location-search">{useLocation().search}</output>;
}

function renderCalendar(path = "/enquetes/calendario?date=2026-11-17") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}><PollCalendarPage /><LocationProbe /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PollCalendarPage", () => {
  beforeEach(() => {
    auth.user.permissions = ["calendar_integration.read", "poll.read", "poll.manage"];
    calendarApi.listPollCalendar.mockReset().mockResolvedValue(response);
    calendarApi.listCalendarSources.mockReset().mockResolvedValue([{ id: "source-1", active: true }]);
    calendarApi.syncCalendarSource.mockReset().mockResolvedValue({ status: "completed", scanned: 1, changed: 1, pending: 0, canceled: 0, skippedPast: 0, publication: { scheduled: 1, alreadyLinked: 0, canceled: 0, needsReview: 0, failed: 0 }, readOnly: true });
  });

  it("renders server-provided Google Calendar items and no synthetic fixtures", async () => {
    renderCalendar();
    expect(await screen.findByText("Pergunta real da agenda?")).toBeVisible();
    expect(screen.getByText(/Agenda Google · 88 - ENQUETE · somente leitura/)).toBeVisible();
    const connection = screen.getByRole("region", { name: "Conexão Google Calendar" });
    expect(within(connection).getByText("Conectada · somente leitura")).toBeVisible();
    expect(within(connection).getByRole("link", { name: "Gerenciar conexão" })).toHaveAttribute("href", "/enquetes/integracao");
    expect(screen.queryByText("Qual tema merece um espaço no programa?")).not.toBeInTheDocument();
    expect(calendarApi.listPollCalendar).toHaveBeenCalledWith(expect.objectContaining({ from: "2026-11-01", to: "2026-12-06" }), expect.any(AbortSignal));
  });

  it("opens event details with only safe projection fields", async () => {
    renderCalendar();
    fireEvent.click(await screen.findByRole("button", { name: /1 pauta:.*Pergunta real da agenda/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Abrir pauta do Google Calendar: Pergunta real da agenda/ }));
    expect(within(await screen.findByRole("dialog")).getAllByText("Google Agenda · 88 - ENQUETE")).toHaveLength(2);
    expect(screen.getByText("A configuração editorial precisa ser revisada.")).toBeVisible();
    expect(screen.queryByText("Private context from Google")).not.toBeInTheDocument();
  });

  it("shows an empty agenda without inserting sample items", async () => {
    calendarApi.listPollCalendar.mockResolvedValue({ ...response, items: [] });
    renderCalendar("/enquetes/calendario?date=2026-11-17&view=list");
    expect(await screen.findByText("Nenhum evento da agenda neste período.")).toBeVisible();
    expect(screen.queryByText(/demonstrativ/i)).not.toBeInTheDocument();
  });

  it("defaults to list view on narrow screens", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query.includes("max-width"), media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
    renderCalendar();
    expect(screen.getByLabelText("Visualização em lista")).toHaveAttribute("data-state", "on");
    expect(await screen.findByText("Pergunta real da agenda?")).toBeVisible();
  });

  it("uses the official day buttons for a 42-day range and keeps all-day dates civil across year boundaries", async () => {
    calendarApi.listPollCalendar.mockResolvedValue({
      ...response,
      from: "2026-12-27",
      to: "2027-02-07",
      items: [{
        ...response.items[0],
        id: "year-end",
        title: "Pauta atravessa o ano",
        startDate: "2026-12-31",
        endDate: "2027-01-02",
        startsAt: null,
        endsAt: null,
        allDay: true,
      }],
    });
    renderCalendar("/enquetes/calendario?date=2027-01-13&view=month");

    const janFirst = await screen.findByRole("button", {
      name: /sexta-feira, 1 de janeiro de 2027\. 1 pauta:.*Pauta atravessa o ano/,
    });
    expect(calendarApi.listPollCalendar).toHaveBeenCalledWith(
      expect.objectContaining({ from: "2026-12-27", to: "2027-02-07" }),
      expect.any(AbortSignal),
    );
    const month = screen.getByRole("region", { name: "Calendário mensal de enquetes" });
    for (const button of month.querySelectorAll("button")) {
      expect(button.querySelector("button")).toBeNull();
    }

    fireEvent.click(janFirst);
    const dayDialog = await screen.findByRole("dialog");
    fireEvent.click(within(dayDialog).getByRole("button", { name: /Abrir pauta do Google Calendar: Pauta atravessa o ano/ }));
    expect(screen.getByText("Dia inteiro")).toBeVisible();
    expect(screen.getByText(/quinta-feira, 31 de dezembro de 2026/)).toBeVisible();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", {
      name: /sábado, 2 de janeiro de 2027\. Sem pautas/,
    }));
    expect(await screen.findByText("Nenhum evento da agenda nesta data.")).toBeVisible();
  });

  it("keeps calendar filters in the URL while the month and view change", async () => {
    renderCalendar("/enquetes/calendario?date=2026-11-17&view=month&program=program-1&state=review&q=manhã");
    await screen.findByText("Pergunta real da agenda?");

    fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
    await waitFor(() => expect(screen.getByTestId("location-search")).toHaveTextContent("date=2026-12-17"));
    const searchAfterMonth = new URLSearchParams(screen.getByTestId("location-search").textContent ?? "");
    expect(searchAfterMonth.get("program")).toBe("program-1");
    expect(searchAfterMonth.get("state")).toBe("review");
    expect(searchAfterMonth.get("q")).toBe("manhã");

    fireEvent.click(screen.getByLabelText("Visualização em lista"));
    await waitFor(() => expect(new URLSearchParams(screen.getByTestId("location-search").textContent ?? "").get("view")).toBe("list"));
    expect(new URLSearchParams(screen.getByTestId("location-search").textContent ?? "").get("q")).toBe("manhã");
  });

  it("does not query events without the calendar-read permission", async () => {
    auth.user.permissions = ["calendar_integration.manage"];
    renderCalendar();
    expect(screen.getByText("Sem permissão para consultar a agenda")).toBeVisible();
    await waitFor(() => expect(calendarApi.listPollCalendar).not.toHaveBeenCalled());
  });

  it("separates local refresh from Google synchronization and requires sync permission", async () => {
    auth.user.permissions = ["calendar_integration.read", "calendar_integration.sync"];
    renderCalendar();
    await screen.findByText("Pergunta real da agenda?");
    fireEvent.click(screen.getByRole("button", { name: "Atualizar visualização" }));
    await waitFor(() => expect(calendarApi.listPollCalendar).toHaveBeenCalledTimes(2));
    expect(calendarApi.syncCalendarSource).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Sincronizar Google" }));
    await waitFor(() => expect(calendarApi.syncCalendarSource).toHaveBeenCalledTimes(1));
    expect(calendarApi.syncCalendarSource).toHaveBeenCalledWith("source-1");
  });

  it("does not expose Google synchronization to read-only users", async () => {
    renderCalendar();
    await screen.findByText("Pergunta real da agenda?");
    expect(screen.queryByRole("button", { name: "Sincronizar Google" })).not.toBeInTheDocument();
  });
});
