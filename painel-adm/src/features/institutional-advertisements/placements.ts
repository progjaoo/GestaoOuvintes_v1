export type InstitutionalAdPlacement = {
  id: string;
  title: string;
  description: string;
  route: string;
};

export const INSTITUTIONAL_AD_PLACEMENTS: readonly InstitutionalAdPlacement[] = [
  {
    id: "header-strip",
    title: "Faixa superior",
    description: "Espaço horizontal exibido acima do cabeçalho do site Institucional.",
    route: "/anuncios/faixa-superior",
  },
];
