import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { clearSession, setSession } from "@/services/session";

const apiMocks = vi.hoisted(() => ({ me: vi.fn(), login: vi.fn(), logout: vi.fn(), bootstrapAdmin: vi.fn() }));
vi.mock("@/services/api", () => ({
  api: apiMocks,
  UNAUTHORIZED_EVENT: "radio88-admin:unauthorized",
}));

const user = { id: "synthetic-admin", name: "Administrador sintético", username: "synthetic", role: "viewer" as const };
const sessionEndedKey = "radio88-admin-session-ended";

function Probe() {
  const auth = useAuth();
  return <>
    <p>{auth.user ? "authenticated" : "signed out"}</p>
    <button onClick={() => void auth.logout()}>Logout</button>
  </>;
}

function mount(queryClient = new QueryClient()) {
  return {
    queryClient,
    view: render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider><Probe/></AuthProvider>
      </QueryClientProvider>,
    ),
  };
}

beforeEach(() => {
  clearSession();
  localStorage.removeItem(sessionEndedKey);
  apiMocks.me.mockReset().mockResolvedValue({ user });
  apiMocks.login.mockReset();
  apiMocks.logout.mockReset().mockResolvedValue(undefined);
  apiMocks.bootstrapAdmin.mockReset();
});

describe("admin session lifecycle", () => {
  it("clears the session and private query cache when another tab ends the session", async () => {
    setSession({ accessToken: "synthetic-token", user });
    const { queryClient } = mount();
    queryClient.setQueryData(["private-data"], { value: "sensitive" });
    await screen.findByText("authenticated");

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: sessionEndedKey,
        newValue: "synthetic-event",
        storageArea: localStorage,
      }));
    });

    await screen.findByText("signed out");
    await waitFor(() => expect(sessionStorage.length).toBe(0));
    expect(queryClient.getQueryData(["private-data"])).toBeUndefined();
  });

  it("announces the current tab logout without persisting its token", async () => {
    setSession({ accessToken: "synthetic-token", user });
    mount();
    await screen.findByText("authenticated");
    fireEvent.click(screen.getByText("Logout"));

    await waitFor(() => expect(screen.getByText("signed out")).toBeInTheDocument());
    expect(apiMocks.logout).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(sessionEndedKey)).toBeTruthy();
    expect(localStorage.getItem(sessionEndedKey)).not.toContain("synthetic-token");
  });
});
