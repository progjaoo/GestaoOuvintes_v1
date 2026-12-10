import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PollsPreview } from "./PollsPreview";

describe("Enquetes preview", () => {
  it("shows Google connection from the calendar and previews the existing read-only connection controls", () => {
    render(<PollsPreview />);
    const connection = screen.getByRole("region", { name: "Conexão Google Calendar" });
    expect(within(connection).getByText(/Conectada · somente leitura/)).toBeInTheDocument();
    fireEvent.click(within(connection).getByRole("button", { name: "Gerenciar conexão" }));
    expect(screen.getByRole("tab", { name: "Integração Google" })).toHaveAttribute("data-state", "active");
    expect(screen.getByRole("region", { name: "Conexão Google em prévia" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reconectar conta" })).toBeDisabled();
    expect(screen.getByText(/prévia.*não inicia.*OAuth/i)).toBeInTheDocument();
  });

  it("shows event summaries inside official calendar day buttons without nested controls", () => {
    const { container } = render(<PollsPreview />);
    expect(screen.getByRole("region", { name: "Calendário mensal de enquetes" })).toBeInTheDocument();
    const day = screen.getByRole("button", { name: /terça-feira, 8 de dezembro de 2026/ });
    expect(day).toHaveTextContent("O que não pode faltar");
    expect(container.querySelector("button button")).toBeNull();
    fireEvent.click(day);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Eventos do dia" })).toBeInTheDocument();
  });

  it("keeps management list filtering separate from the selected poll details", () => {
    render(<PollsPreview />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Gestão" }), { button: 0 });
    const library = screen.getByRole("region", { name: "Todas as enquetes" });
    fireEvent.change(within(library).getByRole("searchbox", { name: "Buscar enquete" }), { target: { value: "destino" } });
    expect(within(library).getByRole("list", { name: "Lista de enquetes" }).children).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Detalhe da enquete selecionada" })).toBeInTheDocument();
    fireEvent.change(within(library).getByRole("searchbox", { name: "Buscar enquete" }), { target: { value: "texto inexistente" } });
    expect(within(library).getByText("Nenhuma enquete encontrada")).toBeInTheDocument();
  });

  it("keeps the list scrollable and updates the persistent results and participation panel on selection", () => {
    render(<PollsPreview />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Gestão" }), { button: 0 });
    const library = screen.getByRole("region", { name: "Todas as enquetes" });
    const scrollList = within(library).getByRole("group", { name: "Enquetes disponíveis para seleção" });
    expect(scrollList).toHaveClass("overflow-y-auto");
    const details = screen.getByRole("region", { name: "Detalhe da enquete selecionada" });

    fireEvent.click(within(scrollList).getAllByRole("button", { name: /Qual música merece voltar à programação/ })[0]);

    expect(within(details).getByRole("heading", { name: "Qual música merece voltar à programação?" })).toBeInTheDocument();
    expect(within(details).getByRole("region", { name: "Resultados fictícios da votação" })).toBeInTheDocument();
    expect(within(details).getByText("Ana Ribeiro")).toBeInTheDocument();
  });
});
