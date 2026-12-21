import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RegistrationsPreview } from "./RegistrationsPreview";

afterEach(() => vi.unstubAllGlobals());

describe("Cadastros preview", () => {
  it("keeps listener profiles separate from legacy form submissions even when names match", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<RegistrationsPreview />);

    expect(screen.getByRole("heading", { name: "Cadastros" })).toBeInTheDocument();
    expect(screen.getAllByText("Marina Azevedo").length).toBeGreaterThan(0);
    expect(screen.getAllByText("OUV-031").length).toBeGreaterThan(0);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Formulários legados" }), { button: 0 });
    expect(screen.getAllByText("SUB-104").length).toBeGreaterThan(0);
    expect(screen.getByText(/Histórico de campanhas consultado pelo registro da submissão/)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Ver submissão" })[0]);
    expect(screen.getByRole("dialog", { name: "Detalhe da submissão" })).toBeInTheDocument();
    expect(screen.getByText("Registro histórico fictício SUB-104; identidade independente de perfis de ouvintes.")).toBeInTheDocument();
    expect(screen.getByText("Nome igual ao de um perfil não cria vínculo. Este formulário continua consultado pelo ID da submissão.")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("opens a listener profile in a sheet with its account origin and no private contact fields", () => {
    render(<RegistrationsPreview />);
    fireEvent.click(screen.getAllByRole("button", { name: "Ver perfil" })[0]);

    expect(screen.getByRole("dialog", { name: "Perfil de ouvinte" })).toBeInTheDocument();
    expect(screen.getByText("Registro fictício OUV-031. O perfil não absorve submissões de campanhas.")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog", { name: "Perfil de ouvinte" })).getByText("Site")).toBeInTheDocument();
    expect(screen.queryByText(/[\w.-]+@[\w.-]+\.\w+/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\(\d{2}\)/)).not.toBeInTheDocument();
  });

  it("filters profiles by exact account type without merging their records", () => {
    render(<RegistrationsPreview />);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Tipo de registro" }), { key: " " });
    fireEvent.click(screen.getByRole("option", { name: "Perfil legado sem conta" }));

    expect(screen.getByText("1 perfil neste exemplo")).toBeInTheDocument();
    expect(screen.getAllByText("Marina Azevedo").length).toBeGreaterThan(0);
    expect(screen.queryByText("OUV-031")).not.toBeInTheDocument();
    expect(screen.getAllByText("OUV-014").length).toBeGreaterThan(0);
  });
});
