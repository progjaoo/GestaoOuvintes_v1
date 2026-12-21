import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignSystemPage } from "./DesignSystemPage";

describe("Plano025 prévia integrada", () => {
  it("keeps module navigation and theme local without network requests", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<DesignSystemPage />);
    const nav = screen.getByRole("navigation", { name: "Navegação demonstrativa" });
    expect(within(nav).getByRole("button", { name: "Enquetes" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(nav).getByRole("button", { name: "Programas e grade" }));
    expect(within(nav).getByRole("button", { name: "Programas e grade" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Ativar tema escuro" }));
    expect(screen.getByRole("button", { name: "Ativar tema claro" })).toHaveAttribute("aria-pressed", "true");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps unfinished modules disabled and provides a skip link", () => {
    render(<DesignSystemPage />);
    const nav = screen.getByRole("navigation", { name: "Navegação demonstrativa" });
    expect(within(nav).getByRole("button", { name: "Campanhas" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Pular para o conteúdo" })).toHaveAttribute("href", "#preview-content");
  });

  it("uses collapsible navigation groups and a synthetic profile footer", () => {
    render(<DesignSystemPage />);
    const group = screen.getByText("Conteúdo").closest("details");
    expect(group).toBeInTheDocument();
    expect(group).toHaveAttribute("open");
    expect(screen.getByText("Perfil demonstrativo")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Conteúdo"));
    expect(group).not.toHaveAttribute("open");
  });
});
