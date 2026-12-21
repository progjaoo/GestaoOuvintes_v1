import type { PollState } from "@/types/polls";
import { pollStates } from "./poll-utils";
const editionFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Sao_Paulo" });
export function pollEdition(iso: string) { return editionFormat.format(new Date(iso)); }
export function pollStateLabel(state: PollState) { return state === "published" ? "Publicada" : pollStates[state]; }

