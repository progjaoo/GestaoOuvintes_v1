import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Clipboard, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { api } from "@/services/api";
import { Button } from "@/components/ui/shadcn/button";
import { Badge } from "@/components/ui/shadcn/badge";
import { clearParticipationCache } from "@/components/participations/participation-utils";
import { PollError, PollLoading } from "./PollFeedback";
import { PollResultsPanel } from "./PollResultsPanel";
import { PollParticipationsPanel } from "./PollParticipationsPanel";
import { pollEdition, pollStateLabel } from "./poll-operations-utils";
import "./poll-management.css";

function pollDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Horário indisponível";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(date);
}

function pollModeLabel(mode: "vote" | "message" | "mixed") {
  if (mode === "message") return "Mensagens, sem votação";
  if (mode === "mixed") return "Votação e mensagens";
  return "Votação";
}

function identificationLabel(policy: "anonymous" | "optional" | "required") {
  if (policy === "anonymous") return "Anônima";
  if (policy === "required") return "Identificação obrigatória";
  return "Identificação opcional";
}

export function PollWorkspace({ id, onBack, active = true }: { id: string; onBack?: () => void; active?: boolean }) {
  const { user } = useAuth();
  if (!user) return null;
  const canRead = hasPermission(user, "poll.read"), canResults = hasPermission(user, "poll.results.read"), canMessages = hasPermission(user, "participation.read");
  return <Workspace key={`${user.id}:${id}:${canRead}:${canResults}:${canMessages}`} id={id} actorId={user.id} canRead={canRead} canResults={canResults} canMessages={canMessages} onBack={onBack} active={active} />;
}
function Workspace({ id, actorId, canRead, canResults, canMessages, onBack, active }: { id: string; actorId: string; canRead: boolean; canResults: boolean; canMessages: boolean; onBack?: () => void; active: boolean }) {
  const client = useQueryClient();
  const [refreshRequest,setRefreshRequest]=useState(0);
  const [,setMessageCount]=useState<{loaded:number;hasMore:boolean}|null>(null);
  const [reading,setReading]=useState(false);
  const onCountChange=useCallback((loaded:number,hasMore:boolean)=>setMessageCount(previous=>previous?.loaded===loaded&&previous.hasMore===hasMore?previous:{loaded,hasMore}),[]);
  const heading = useRef<HTMLHeadingElement>(null);
  const detail = useQuery({ queryKey:["polls","operations-detail",actorId,id], queryFn:({signal})=>api.getPoll(id,signal), enabled:canRead, gcTime:0, retry:false, refetchOnWindowFocus:false, refetchOnReconnect:false });
  useEffect(() => () => clearParticipationCache(client,["polls","operations-detail",actorId,id]),[client,actorId,id]);
  const hasLibrary = !!onBack;
  useEffect(() => { if(active && hasLibrary && window.matchMedia("(max-width:1199px)").matches) { heading.current?.focus({preventScroll:true}); heading.current?.closest(".poll-workspace")?.scrollIntoView?.({block:"start"}); } },[id,active,hasLibrary]);
  const poll = canRead && !detail.isError ? detail.data : undefined;
  return <div className="poll-workspace flex min-h-0 min-w-0 flex-1 flex-col">
    {onBack && <Button variant="ghost" className="poll-back-library min-h-11 self-start" onClick={onBack}><ChevronLeft aria-hidden="true" data-icon="inline-start" />Voltar às enquetes</Button>}
    <header className="poll-workspace-heading flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"><span>{poll ? `${poll.programName} · ${pollEdition(poll.editionStartsAt)}` : "Resultados e participações"}</span>{poll && <Badge variant="secondary">{pollStateLabel(poll.state)}</Badge>}</div>
      <h2 ref={heading} tabIndex={-1} className="break-words text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{poll?.question ?? "Enquete selecionada"}</h2>

    </header>
    {canRead && detail.isPending && <div className="p-5"><PollLoading /></div>}
    {canRead && detail.isError && <div className="p-5"><PollError error={detail.error} /></div>}
    {poll && (
      <div className="poll-workspace-metadata flex min-w-0 flex-col gap-4 px-4 pb-4 sm:px-5">
        {poll.context && <p className="max-w-[70ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{poll.context}</p>}
        <dl className="grid min-w-0 gap-x-6 gap-y-3 border-y border-border py-4 text-sm sm:grid-cols-2">
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">Janela da edição</dt><dd className="mt-1 break-words font-medium">{pollDateTime(poll.editionStartsAt)} – {pollDateTime(poll.editionEndsAt)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">Vigência da enquete</dt><dd className="mt-1 break-words font-medium">{pollDateTime(poll.startsAt)} – {pollDateTime(poll.endsAt)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">Formato</dt><dd className="mt-1 font-medium">{pollModeLabel(poll.mode)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">Identificação</dt><dd className="mt-1 font-medium">{identificationLabel(poll.identificationPolicy)}</dd></div>
        </dl>
      </div>
    )}
    <>
      {canResults && poll?.mode !== "message" && <PollResultsPanel id={id} compact refreshRequest={refreshRequest} collapsed={reading} />}
      {poll?.mode === "message" && <p className="poll-message-only text-sm text-muted-foreground">Esta enquete recebe apenas mensagens, sem votação.</p>}
      {(poll || canResults || canMessages) && <div className="poll-copy-question">{poll && <Button variant="outline" className="min-h-11" onClick={async () => { try { await navigator.clipboard.writeText(poll.question); toast.success("Pergunta copiada."); } catch { toast.error("Não foi possível copiar a pergunta."); } }}><Clipboard aria-hidden="true" />Copiar pergunta</Button>}{(canResults || canMessages) && <Button variant="ghost" className="min-h-11" aria-label="Atualizar enquete" disabled={detail.isFetching} onClick={() => { setRefreshRequest(value => value + 1); if (canRead) void detail.refetch(); }}><RefreshCw aria-hidden="true" />Atualizar</Button>}</div>}
      {canMessages ? <div className="poll-participation-host flex min-h-0 min-w-0 flex-1 flex-col"><PollParticipationsPanel pollId={id} embedded refreshRequest={refreshRequest} onCountChange={onCountChange} onReadingChange={setReading} /></div> : <p className="p-6 text-sm text-muted-foreground">Seu perfil não possui acesso às participações desta enquete.</p>}
      {!canMessages && !canResults && <p className="px-6 pb-6 text-sm text-muted-foreground">A consulta de votos requer poll.results.read e a de mensagens requer participation.read.</p>}
    </>
  </div>;
}
