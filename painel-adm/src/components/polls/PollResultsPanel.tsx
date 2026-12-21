import { useEffect, useRef } from "react";
import { RefreshCw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { api } from "@/services/api";
import { Button } from "@/components/ui/shadcn/button";
import { Progress } from "@/components/ui/shadcn/progress";
import { PollError, PollLoading } from "./PollFeedback";
import { usePrivatePollQuery } from "./usePrivatePollQuery";

export function PollResultsPanel({ id, compact = false, refreshRequest = 0, collapsed = false }: { id: string; compact?: boolean; refreshRequest?: number; collapsed?: boolean }) {
  const { user } = useAuth();
  if (!user || !hasPermission(user, "poll.results.read")) return null;
  return <Results key={`${user.id}:${id}`} id={id} actorId={user.id} compact={compact} refreshRequest={refreshRequest} collapsed={collapsed} />;
}
function Results({ id, actorId, compact, refreshRequest, collapsed }: { id: string; actorId: string; compact: boolean; refreshRequest: number; collapsed: boolean }) {
  const { query: results, accessError } = usePrivatePollQuery({
    actorId,
    pollId: id,
    kind: "results",
    queryFn: (signal) => api.pollResults(id, signal),
  });
  const lastRefresh = useRef(refreshRequest);
  const refetch=results.refetch;
  useEffect(()=>{if(lastRefresh.current!==refreshRequest){lastRefresh.current=refreshRequest;if(!accessError)void refetch();}},[refreshRequest,refetch,accessError]);
  if (compact) return (
    <div className="poll-compact-results relative">
      <details open={!collapsed}>
        <summary className="pr-14"><span>Votação</span><span className="tabular-nums text-muted-foreground">{results.data?.totalVotes.toLocaleString("pt-BR") ?? "—"} votos</span></summary>
        <div className="flex flex-col gap-3 pb-4">
          {accessError ? <PollError error={accessError} /> : results.isPending ? <PollLoading /> : results.isError ? <PollError error={results.error} /> : <>
            <ol className="flex flex-col gap-4">
              {results.data.options.map(option => <li key={option.id} className="flex min-w-0 flex-col gap-2">
                <div className="flex items-center justify-between gap-3 text-xs"><span className="break-words text-sm">{option.text}</span><span className="shrink-0 tabular-nums">{option.votes.toLocaleString("pt-BR")} · {option.percentage.toLocaleString("pt-BR")}%</span></div>
                <Progress aria-label={option.text} value={option.percentage} />
              </li>)}
            </ol>
            {!results.data.totalVotes && <p className="text-xs text-muted-foreground">Nenhum voto registrado.</p>}
          </>}
        </div>
      </details>
      <Button className="absolute right-0 top-0 min-h-11 min-w-11" variant="ghost" size="icon" title="Atualizar resultados" aria-label="Atualizar resultados" disabled={results.isFetching || !!accessError} onClick={() => void results.refetch()}><RefreshCw aria-hidden="true" /></Button>
    </div>
  );
  return (
    <section
      aria-label="Resultados"
      className="flex min-w-0 flex-col gap-5 rounded-xl border border-border bg-background p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold">Resultados</h2>
        <Button
          variant="outline"
          disabled={results.isFetching || !!accessError}
          onClick={() => void results.refetch()}
        >
          Atualizar resultados
        </Button>
      </div>
      {accessError ? (
        <PollError error={accessError} />
      ) : results.isPending ? (
        <PollLoading />
      ) : results.isError ? (
        <PollError error={results.error} />
      ) : (
        <>
          <p className="tabular-nums">
            Total de votos: {results.data.totalVotes}
          </p>
          {results.data.options.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Esta enquete não possui alternativas de voto.
            </p>
          )}
          <ol className="flex flex-col gap-5">
            {results.data.options.map((option) => (
              <li key={option.id} className="flex min-w-0 flex-col gap-2">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0 break-words font-medium">
                    {option.text}
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">
                    {option.votes.toLocaleString("pt-BR")} votos ·{" "}
                    {option.percentage.toLocaleString("pt-BR")}%
                  </span>
                </div>
                <Progress aria-label={option.text} value={option.percentage} />
              </li>
            ))}
          </ol>
          {results.data.totalVotes === 0 && (
            <p className="text-sm text-muted-foreground">
              Nenhum voto registrado.
            </p>
          )}
        </>
      )}
    </section>
  );
}
