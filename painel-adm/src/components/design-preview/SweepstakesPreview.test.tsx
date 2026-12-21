import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SweepstakesPreview } from "./SweepstakesPreview";

afterEach(() => vi.unstubAllGlobals());

describe("Sorteios preview", () => {
  it("keeps editorial page, entries, draw, checking and delivery as separate local stages", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<SweepstakesPreview />);

    expect(screen.getByRole("heading", { name: "Sorteios" })).toBeInTheDocument();
    expect(screen.getByText(/Sorteios autenticados são independentes da área de Campanhas legadas\./)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Abrir sorteio" })[0]);
    expect(screen.getByRole("tab", { name: "Inscritos" })).toBeInTheDocument();
    expect(screen.getByText("Publicação e inscrições são etapas separadas")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Apuração" }), { button: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Simular apuração" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Executar apuração demonstrativa?");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("não representa seleção, elegibilidade ou apuração de um sorteio real");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "Simular apuração" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Simular apuração" }));
    fireEvent.click(screen.getByRole("button", { name: "Executar simulação local" }));
    expect(screen.getByText(/Resultado inventado para demonstrar a tela/)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Contemplados e entregas" }), { button: 0 });
    fireEvent.click(screen.getAllByRole("button", { name: "Confirmar contemplado" })[0]);
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Nenhum contato será enviado");
    fireEvent.click(screen.getByRole("button", { name: "Simular conferência" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Registrar entrega" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Simular entrega" }));
    expect(screen.getAllByText("Entregue · fictício").length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("creates a local draft without publishing or opening entries", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<SweepstakesPreview />);

    fireEvent.click(screen.getByRole("button", { name: "Novo sorteio" }));
    expect(screen.getByLabelText("Descrição")).toBeVisible();
    expect(screen.getByRole("img", { name: "Prévia ilustrativa da capa" })).toBeVisible();
    expect(screen.getByRole("img", { name: "Exemplo visual de uma imagem da galeria" })).toBeVisible();
    expect(screen.queryByText("Privacidade e destino de campanha")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nome interno"), { target: { value: "Sorteio de demonstração" } });
    fireEvent.change(screen.getByLabelText("Título público"), { target: { value: "Um prêmio fictício" } });
    fireEvent.change(screen.getByLabelText("Endereço da página"), { target: { value: "premio-ficticio" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));

    expect(screen.getAllByRole("heading", { name: "Um prêmio fictício" })).toHaveLength(2);
    expect(screen.getByText("Rascunho salvo apenas nesta prévia. Nenhum serviço foi chamado.")).toBeInTheDocument();
    expect(screen.getAllByText("Rascunho").length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
