import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Poll } from "@/types/polls";
import { PollManagement } from "./PollManagement";

const actor = vi.hoisted(() => ({
  user: { id: "actor-1", permissions: ["poll.read", "poll.results.read", "participation.read", "program.read"] },
}));
const pollsApi = vi.hoisted(() => ({
  listPolls: vi.fn(),
  getPoll: vi.fn(),
  pollResults: vi.fn(),
  listParticipations: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => actor }));
vi.mock("@/services/api", () => ({ api: pollsApi }));
vi.mock("@/hooks/usePageTitle", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("./usePollPrograms", () => ({
  usePollPrograms: () => ({ data: [{ id: "program-1", name: "Bom Dia 88" }], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("./PollActions", () => ({
  PollActions: ({ poll }: { poll: Poll }) => <button type="button" aria-label={`Ações de ${poll.question}`}>Ações</button>,
}));

const firstPoll: Poll = {
  id: "poll-1", programId: "program-1", programName: "Bom Dia 88", slug: "pergunta-um",
  question: "Qual música abre o programa?", context: "Contexto da primeira edição.", mode: "vote",
  identificationPolicy: "optional", allowMessage: true, options: [{ id: "yes", text: "Sim" }],
  editionStartsAt: "2026-12-08T09:00:00.000Z", editionEndsAt: "2026-12-08T12:00:00.000Z",
  startsAt: "2026-12-08T09:30:00.000Z", endsAt: "2026-12-08T11:00:00.000Z", state: "published", version: 2, totalVotes: 3,
};
const secondPoll: Poll = {
  ...firstPoll, id: "poll-2", slug: "pergunta-dois", question: "Qual tema merece conversa?", state: "scheduled", totalVotes: 1,
};

function LocationProbe() {
  return <output data-testid="location-search">{useLocation().search}</output>;
}

function renderManagement(path = "/enquetes/gestao?programId=program-1&state=published&q=manhã") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <PollManagement />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

beforeEach(() => {
  actor.user.permissions = ["poll.read", "poll.results.read", "participation.read", "program.read"];
  pollsApi.listPolls.mockReset()
    .mockResolvedValueOnce({ items: [firstPoll], nextCursor: "cursor-next" })
    .mockResolvedValueOnce({ items: [secondPoll], nextCursor: null });
  pollsApi.getPoll.mockReset().mockImplementation(async (id: string) => id === secondPoll.id ? secondPoll : firstPoll);
  pollsApi.pollResults.mockReset().mockResolvedValue({
    totalVotes: 3,
    options: [{ id: "yes", text: "Sim", votes: 3, percentage: 100 }],
  });
  pollsApi.listParticipations.mockReset().mockImplementation(async ({ pollId }: { pollId: string }) => ({
    items: [{
      id: `${pollId}-message`, pollId, programId: "program-1", programName: "Bom Dia 88",
      pollQuestion: pollId === firstPoll.id ? firstPoll.question : secondPoll.question,
      editionStartsAt: firstPoll.editionStartsAt, editionEndsAt: firstPoll.editionEndsAt,
      receivedAt: "2026-12-08T12:00:00.000Z", state: "received", version: 1,
      displayName: pollId === firstPoll.id ? "Ana" : "Bruna", neighborhood: "Centro",
      message: "Mensagem privada da enquete.", moderationNote: null, moderatedAt: null,
    }],
    nextCursor: null,
  }));
});

describe("PollManagement", () => {
  it("keeps URL filters and selected poll while loading another page, with results and participations still available", async () => {
    const view = renderManagement();
    expect(await screen.findByRole("heading", { name: "Qual música abre o programa?" })).toBeVisible();
    expect((await screen.findAllByText(/3\s*votos/)).length).toBeGreaterThan(0);
    expect(await screen.findByText("Ana")).toBeVisible();
    expect(pollsApi.listPolls).toHaveBeenCalledWith(
      expect.objectContaining({ programId: "program-1", state: "published", q: "manhã", after: undefined }),
      expect.any(AbortSignal),
    );

    fireEvent.click(screen.getByRole("button", { name: "Carregar mais enquetes" }));
    expect(await screen.findByRole("button", { name: /Qual tema merece conversa/, pressed: false })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Qual música abre o programa?" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /Qual tema merece conversa/, pressed: false }));
    expect(await screen.findByRole("heading", { name: "Qual tema merece conversa?" })).toBeVisible();
    expect(await screen.findByText("Bruna")).toBeVisible();
    expect(screen.getByRole("progressbar", { name: "Sim" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Participações privadas" })).toBeVisible();
    const selectedUrl = new URLSearchParams(screen.getByTestId("location-search").textContent ?? "");
    expect(selectedUrl.get("pollId")).toBe("poll-2");
    expect(selectedUrl.get("programId")).toBe("program-1");
    expect(selectedUrl.get("state")).toBe("published");
    expect(selectedUrl.get("q")).toBe("manhã");
    expect(pollsApi.listParticipations).toHaveBeenCalledWith(
      { pollId: "poll-2", order: "newest", after: undefined },
      expect.any(AbortSignal),
    );

    view.unmount();
    await waitFor(() => expect(view.client.getQueryCache().getAll()).toHaveLength(0));
  });
});
