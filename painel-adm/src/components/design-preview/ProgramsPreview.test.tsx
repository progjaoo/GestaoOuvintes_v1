import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProgramsPreview } from "./ProgramsPreview";
describe("Programas preview", () => {
  it("exposes scheduling, host validity and exceptions without network operations", () => {
    const fetchSpy = vi.fn(); vi.stubGlobal("fetch", fetchSpy);
    render(<ProgramsPreview />);
    expect(screen.getByRole("region", { name: "Grade semanal · 7 dias" })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Horários" }), { button: 0 });
    expect(screen.queryByLabelText("Vigência inicial")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar horário" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Vigência inicial")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "Simular" })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Locutores" }), { button: 0 });
    expect(screen.getByLabelText("Início do vínculo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nova exceção" })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
