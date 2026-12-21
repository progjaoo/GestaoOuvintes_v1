import type { ListenerAccountStatus, ListenerOrigin } from "@/types/listeners";

export const listenerOriginLabels: Record<ListenerOrigin, string> = {
  web: "Site",
  expo_ios: "Aplicativo iOS",
  expo_android: "Aplicativo Android",
  legacy: "Base legada",
};

export const listenerAccountLabels: Record<ListenerAccountStatus, string> = {
  verified: "Conta verificada",
  pending: "Pendente",
  legacy: "Perfil legado sem conta",
};

export function listenerStatusLabel(status: string) {
  const labels: Record<string, string> = {
    active: "Ativo", inactive: "Inativo", blocked: "Bloqueado",
    pending: "Pendente", confirmed: "Confirmada", eligible: "Elegível",
    disqualified: "Desclassificada", winner: "Premiada",
  };
  return labels[status] ?? status;
}

export function maskedCpfLabel(value: string | null) {
  // Fail closed if the API accidentally returns an unmasked CPF in this field.
  if (!value || !/^[\d*.\-\s]+$/.test(value) || !value.includes("*") || value.replace(/\D/g, "").length > 6) {
    return "Não disponível";
  }
  return value;
}
