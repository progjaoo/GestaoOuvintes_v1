import { describe, expect, it } from "vitest";
import { INSTITUTIONAL_AD_PLACEMENTS } from "./placements";

describe("catálogo do Controle de Anúncios", () => {
  it("registra só a posição Faixa superior neste primeiro corte", () => {
    expect(INSTITUTIONAL_AD_PLACEMENTS).toEqual([
      {
        id: "header-strip",
        title: "Faixa superior",
        description: "Espaço horizontal exibido acima do cabeçalho do site Institucional.",
        route: "/anuncios/faixa-superior",
      },
    ]);
  });
});
