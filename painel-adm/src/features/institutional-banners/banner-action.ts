import type {
  InstitutionalBannerActionType,
  InstitutionalBannerInput,
} from "@/types/api";

export function resolveInstitutionalBannerActionType(
  actionType: InstitutionalBannerActionType | undefined,
  destinationUrl: string | null | undefined,
): InstitutionalBannerActionType {
  return actionType ?? (destinationUrl ? "external_url" : "none");
}

export function buildInstitutionalBannerAction(
  actionType: InstitutionalBannerActionType,
  destinationUrl: string,
  openInNewTab: boolean,
  sweepstakeId?: string,
  scrollToEntry = false,
): Pick<
  InstitutionalBannerInput,
  "actionType" | "destinationUrl" | "openInNewTab" | "sweepstakeId" | "scrollToEntry"
> {
  if (actionType === "sweepstake_page") {
    if (!sweepstakeId) throw new Error("Selecione um sorteio publicado.");
    return { actionType, destinationUrl: null, openInNewTab: false, sweepstakeId, scrollToEntry };
  }
  if (actionType !== "external_url") {
    return {
      actionType,
      destinationUrl: null,
      openInNewTab: false,
    };
  }

  const normalizedUrl = destinationUrl.trim();
  if (!normalizedUrl) {
    throw new Error("Informe o link de destino para a ação externa.");
  }

  return {
    actionType,
    destinationUrl: normalizedUrl,
    openInNewTab,
  };
}

export const institutionalBannerActionLabels: Record<
  InstitutionalBannerActionType,
  string
> = {
  sweepstake_page: "Abrir página de sorteio",
  none: "Sem ação",
  external_url: "Abrir link externo",
  listener_registration_modal: "Abrir modal de cadastro/sorteio",
};
