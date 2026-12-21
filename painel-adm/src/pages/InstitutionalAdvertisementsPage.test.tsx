import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstitutionalAdvertisementsPage } from "./InstitutionalAdvertisementsPage";
import { INSTITUTIONAL_AD_PLACEMENTS } from "@/features/institutional-advertisements/placements";

vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PageHeader: ({ title, description }: { title: string; description?: string }) => <header><h1>{title}</h1><p>{description}</p></header>,
}));

afterEach(cleanup);

describe("Controle de Anúncios", () => {
  it("centraliza as posições registradas e abre a Faixa superior", () => {
    render(<MemoryRouter><InstitutionalAdvertisementsPage /></MemoryRouter>);

    expect(screen.getByRole("heading", { level: 1, name: "Controle de Anúncios" })).toBeInTheDocument();
    expect(screen.getByText("Faixa superior")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Gerenciar posição" })).toHaveAttribute("href", "/anuncios/faixa-superior");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(INSTITUTIONAL_AD_PLACEMENTS.map((placement) => placement.id)).toEqual(["header-strip"]);
  });
});
