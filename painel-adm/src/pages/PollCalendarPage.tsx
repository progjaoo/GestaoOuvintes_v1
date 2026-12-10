import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ListFilter,
  LoaderCircle,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { PollWorkspace } from "@/components/polls/PollWorkspace";
import { PollAreaNavigation } from "@/components/polls/PollAreaNavigation";
import { Calendar, CalendarDayButton } from "@/components/ui/shadcn/calendar";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";

import { Input } from "@/components/ui/shadcn/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/shadcn/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/shadcn/toggle-group";
import { Field, FieldLabel } from "@/components/ui/shadcn/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePageTitle } from "@/hooks/usePageTitle";
import { hasPermission } from "@/services/permissions";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/services/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { toast } from "sonner";
import type { PollCalendarItem, PollCalendarState } from "@/types/calendar-integration";

type CalendarView = "month" | "list";
const stateLabels: Record<PollCalendarState, string> = {
  review: "Aguardando conferência",
  scheduled: "Agendada",
  published: "No ar",
  closed: "Encerrada",
  archived: "Arquivada",
  canceled: "Cancelada",
  invalid: "Precisa de ajuste",
  conflict: "Conflito",
};

const reasonLabels: Record<string, string> = {
  INVALID_SOURCE: "A origem precisa ser revisada.", INVALID_EVENT: "O evento está sem título ou horário reconhecível.",
  UNSUPPORTED_EVENT: "O formato ou recorrência ainda não é compatível.", UNSAFE_DESCRIPTION: "A descrição não pode ser importada com segurança.",
  INVALID_CONFIG: "A configuração editorial precisa ser revisada.", PROGRAM_UNAVAILABLE: "O programa não está identificado ou permitido.",
  EDITION_UNAVAILABLE: "Não foi possível relacionar o evento a uma edição da grade.", INVALID_WINDOW: "O período não corresponde a uma janela válida.",
  INVALID_POLL: "A pergunta ou configuração precisa de revisão.",
};

function stateVariant(state: PollCalendarState): "default" | "secondary" | "destructive" | "outline" {
  if (state === "published") return "default";
  if (state === "scheduled" || state === "review") return "secondary";
  if (state === "invalid" || state === "conflict") return "destructive";
  return "outline";
}

function dayKey(date: Date) {
  return format(date, "yyyy-MM-dd");
}

function parseSelectedDate(value: string | null) {
  if (!value) return new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date();
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) || dayKey(parsed) !== value ? new Date() : parsed;
}

function calendarDate(item: PollCalendarItem) {
  if (item.startDate) return parseISO(item.startDate);
  return item.startsAt ? new Date(item.startsAt) : null;
}

function eventTime(item: PollCalendarItem) {
  if (item.allDay) return "Dia inteiro";
  if (!item.startsAt) return "Horário não definido";
  const start = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(item.startsAt));
  if (!item.endsAt) return start;
  const end = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(item.endsAt));
  return `${start}–${end}`;
}

function apiErrorStatus(error: unknown) {
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  return typeof error.status === "number" ? error.status : undefined;
}

function itemOccursOnDay(item: PollCalendarItem, date: string) {
  if (item.allDay && item.startDate && item.endDate) {
    return item.startDate <= date && item.endDate > date;
  }
  const startsAt = calendarDate(item);
  return startsAt !== null && dayKey(startsAt) === date;
}

function PollCalendarDayButton({
  events,
  ...props
}: ComponentProps<typeof CalendarDayButton> & { events: PollCalendarItem[] }) {
  const date = dayKey(props.day.date);
  const dayEvents = events.filter((item) => itemOccursOnDay(item, date))
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  const titles = dayEvents.map((item) => `${item.programName ?? "Programa não identificado"}: ${item.title}`).join(". ");
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(props.day.date);

  return (
    <CalendarDayButton
      {...props}
      aria-label={`${dateLabel}. ${dayEvents.length === 0 ? "Sem pautas" : `${dayEvents.length} ${dayEvents.length === 1 ? "pauta" : "pautas"}: ${titles}`}. Selecione para abrir os detalhes.`}
      className="h-full min-h-[4rem] w-full min-w-0 aspect-auto items-stretch justify-start whitespace-normal p-1.5 text-left data-[selected-single=true]:bg-accent data-[selected-single=true]:text-accent-foreground data-[selected-single=true]:ring-2 data-[selected-single=true]:ring-inset data-[selected-single=true]:ring-primary/60 focus-visible:ring-2 sm:min-h-[9rem] sm:p-2"
    >
      <span className="flex h-full w-full min-w-0 flex-col gap-1.5 sm:gap-2">
        <span className="flex min-w-0 items-center justify-between gap-1 text-xs font-medium sm:text-sm">
          <span>{props.day.date.getDate()}</span>
          {dayEvents.length > 0 && <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[0.65rem] font-semibold text-primary sm:hidden">{dayEvents.length}</span>}
          {dayEvents.length > 0 && <span className="hidden rounded-full bg-primary/10 px-2 py-0.5 text-[0.68rem] font-semibold text-primary sm:inline-flex">{dayEvents.length} {dayEvents.length === 1 ? "pauta" : "pautas"}</span>}
        </span>
        {dayEvents.slice(0, 2).map((item) => (
          <span key={item.id} className="hidden min-w-0 rounded-sm border-l-2 border-primary bg-primary/5 px-1.5 py-1 text-left text-[0.68rem] leading-tight text-foreground sm:block">
            <span className="block line-clamp-2 break-words">{item.title}</span>
            <span className="mt-1 block truncate text-[0.62rem] text-muted-foreground">{item.programName ?? "Programa não identificado"} · {eventTime(item)}</span>
          </span>
        ))}
        {dayEvents.length > 2 && <span className="hidden text-left text-xs text-muted-foreground sm:block">+{dayEvents.length - 2} pautas</span>}
      </span>
    </CalendarDayButton>
  );
}

export function PollCalendarPage() {
  usePageTitle("Calendário · Enquetes");
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const sheetTrigger = useRef<HTMLElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const selectedDate = parseSelectedDate(params.get("date"));
  const viewParam = params.get("view");
  const view: CalendarView = viewParam === "month" || viewParam === "list"
    ? viewParam
    : isMobile ? "list" : "month";
  const program = params.get("program") ?? "";
  const stateParam = params.get("state") ?? "";
  const allowedStates: PollCalendarState[] = ["review", "scheduled", "published", "closed", "archived", "canceled", "invalid", "conflict"];
  const state = allowedStates.includes(stateParam as PollCalendarState) ? stateParam : "";
  const query = params.get("q") ?? "";
  const monthStart = startOfMonth(selectedDate);
  const monthEnd = endOfMonth(selectedDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
  const rangeFrom = dayKey(gridStart);
  const rangeTo = dayKey(addDays(gridEnd, 1));
  const rangeLength = differenceInCalendarDays(parseISO(rangeTo), parseISO(rangeFrom));
  const validRange = rangeLength > 0 && rangeLength <= 42;
  const canReadCalendar = hasPermission(user, "calendar_integration.read");
  const canSyncCalendar = hasPermission(user, "calendar_integration.sync");
  const actorId = user?.id ?? "anonymous";
  const sourcesQuery = useQuery({
    queryKey: ["calendar-integration", "sources", actorId],
    queryFn: ({ signal }) => api.listCalendarSources(signal),
    enabled: canSyncCalendar,
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
  });
  const activeSource = sourcesQuery.data?.find((source) => source.active) ?? null;
  const calendarQuery = useQuery({
    queryKey: ["poll-calendar", actorId, rangeFrom, rangeTo, program, state, query],
    queryFn: ({ signal }) => api.listPollCalendar({
      from: rangeFrom,
      to: rangeTo,
      ...(program ? { programId: program } : {}),
      ...(state ? { state } : {}),
      ...(query ? { q: query } : {}),
    }, signal),
    enabled: canReadCalendar && validRange,
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const syncMutation = useMutation({
    mutationFn: () => {
      if (!activeSource) throw new Error("Não há uma fonte ativa da agenda 88 - ENQUETE.");
      return api.syncCalendarSource(activeSource.id);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["poll-calendar", actorId] }),
        queryClient.invalidateQueries({ queryKey: ["calendar-integration", "sources", actorId] }),
        queryClient.invalidateQueries({ queryKey: ["calendar-integration", "oauth-status"] }),
        queryClient.invalidateQueries({ queryKey: ["calendar-integration", "events"] }),
        queryClient.invalidateQueries({ queryKey: ["polls"] }),
      ]);
      if (result.status === "resync_required" || result.fullSyncRequired) {
        toast.warning("O cursor expirou. A leitura completa será retomada; a agenda Google não foi alterada.");
      } else if (result.status === "partial" || (result.publication?.failed ?? 0) > 0) {
        toast.warning(`Leitura concluída com pendências: ${result.publication?.failed ?? 0} falha(s) na aplicação e ${result.publication?.needsReview ?? 0} revisão(ões).`);
      } else {
        toast.success(`Google consultado: ${result.scanned} evento(s), ${result.publication?.scheduled ?? 0} enquete(s) agendada(s).`);
      }
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível sincronizar o Google Calendar."),
  });
  useEffect(() => {
    const updateTime = () => setCurrentTime(Date.now());
    updateTime();
    const timer = window.setInterval(updateTime, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const errorStatus = apiErrorStatus(calendarQuery.error);
  const accessDenied = calendarQuery.isError && (errorStatus === 401 || errorStatus === 403);
  const calendarData = canReadCalendar && !accessDenied ? calendarQuery.data : undefined;
  const connectionNeedsReconnect = calendarData?.health?.connectionState === "reconnect_required";
  const events = useMemo(() => calendarData?.items ?? [], [calendarData?.items]);
  const visibleEvents = canReadCalendar && !accessDenied ? events : [];
  const lastSyncedAt = calendarData?.lastSyncedAt;
  const syncIsStale = calendarData?.health?.syncState === "stale"
    || Boolean(lastSyncedAt && currentTime && currentTime - new Date(lastSyncedAt).getTime() > 10 * 60_000);
  const datedEvents = visibleEvents.filter((item) => calendarDate(item) !== null);
  const undatedEvents = visibleEvents.filter((item) => calendarDate(item) === null);
  const eventsForMonth = [...datedEvents].filter((item) => {
    const itemDate = calendarDate(item);
    return itemDate !== null && isSameMonth(itemDate, selectedDate);
  }).sort((a, b) => {
    const byDate = (calendarDate(a)?.getTime() ?? 0) - (calendarDate(b)?.getTime() ?? 0);
    return byDate || (a.startsAt ?? "").localeCompare(b.startsAt ?? "");
  });
  const activeDayEvents = selectedDay
    ? visibleEvents.filter((item) => itemOccursOnDay(item, selectedDay))
    : [];
  const selectedEvent = activeDayEvents.find((item) => item.id === selectedEventId) ?? null;
  const canCreatePolls = hasPermission(user, "poll.manage") && hasPermission(user, "poll.read");
  const canOpenGoogleIntegration = ["calendar_integration.read", "calendar_integration.manage", "calendar_integration.sync"]
    .some((permission) => hasPermission(user, permission));
  const programs = (() => {
    const byId = new Map<string, string>();
    for (const item of visibleEvents) if (item.programId && item.programName) byId.set(item.programId, item.programName);
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  })();

  function updateParams(updates: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  function moveMonth(amount: number) {
    updateParams({ date: dayKey(addMonths(selectedDate, amount)) });
  }

  function showSheet(day: Date, eventId: string | null = null) {
    sheetTrigger.current = document.activeElement as HTMLElement | null;
    setSelectedDay(dayKey(day));
    setSelectedEventId(eventId);
  }

  const today = new Date();
  const monthHeading = format(selectedDate, "MMMM 'de' yyyy", { locale: ptBR });

  return (
    <AppShell>
      <div className="mx-auto flex w-full min-w-0 max-w-[88rem] flex-col gap-5 sm:gap-6">
        <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-pretty sm:text-3xl">Enquetes</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Agenda de pautas e acompanhamento de votação e participações em uma única área.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canCreatePolls && (
              <Button asChild className="min-h-11">
                <Link to={`/enquetes/nova?editionStartsAt=${encodeURIComponent(`${dayKey(selectedDate)}T09:30`)}`}>
                  <Plus aria-hidden="true" data-icon="inline-start" /> Nova enquete
                </Link>
              </Button>
            )}

          </div>
        </header>
        <PollAreaNavigation />

        {canOpenGoogleIntegration && (
          <section aria-label="Conexão Google Calendar" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><CalendarDays aria-hidden="true" className="size-5" /></span>
              <div className="min-w-0">
                <h2 className="font-semibold">Conexão Google Calendar</h2>
                <p className="mt-1 text-sm text-muted-foreground">Agenda 88 - ENQUETE · acesso somente para leitura.</p>
                <p className="mt-2 text-sm font-medium" role="status">
                  {connectionNeedsReconnect
                    ? "Reconexão necessária"
                    : calendarQuery.isLoading
                      ? "Consultando conexão…"
                      : calendarData?.connected
                        ? "Conectada · somente leitura"
                        : calendarData
                          ? "Conta Google desconectada"
                          : "Consulte as permissões e o estado da conexão"}
                </p>
              </div>
            </div>
            <Button variant={connectionNeedsReconnect || (calendarData && !calendarData.connected) ? "default" : "outline"} className="min-h-11 shrink-0" asChild>
              <Link to="/enquetes/integracao">
                <CalendarDays aria-hidden="true" data-icon="inline-start" />
                {connectionNeedsReconnect || (calendarData && !calendarData.connected) ? "Conectar ou reconectar" : "Gerenciar conexão"}
              </Link>
            </Button>
          </section>
        )}

        {!canReadCalendar && (
          <Alert>
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Sem permissão para consultar a agenda</AlertTitle>
            <AlertDescription>Solicite o acesso <code>calendar_integration.read</code> para visualizar os eventos sincronizados.</AlertDescription>
          </Alert>
        )}
        {canReadCalendar && !validRange && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Intervalo fora do limite</AlertTitle>
            <AlertDescription>A agenda aceita períodos de até 42 dias. Escolha outra data para continuar.</AlertDescription>
          </Alert>
        )}
        {canReadCalendar && calendarQuery.isError && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{errorStatus === 401
              ? "Sessão expirada"
              : errorStatus === 403
                ? "Acesso à agenda recusado"
                : errorStatus === 404
                  ? "Consulta da agenda indisponível"
                  : "Não foi possível carregar a agenda"}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{errorStatus === 401
                ? "Entre novamente para consultar a agenda."
                : errorStatus === 403
                  ? "Seu perfil não tem permissão para consultar esta agenda."
                  : errorStatus === 404
                    ? "A rota de consulta não está disponível neste ambiente."
                    : "Confira a conexão e tente atualizar a visualização."}</span>
              <Button variant="outline" size="sm" onClick={() => void calendarQuery.refetch()}>Tentar novamente</Button>
            </AlertDescription>
          </Alert>
        )}
        {canReadCalendar && calendarData && !calendarData.connected && (
          <Alert>
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Conta Google desconectada</AlertTitle>
            <AlertDescription>A agenda conectada ainda não está disponível. Confira a integração Google.</AlertDescription>
          </Alert>
        )}
        {canReadCalendar && calendarData?.connected && !calendarData.configured && (
          <Alert>
            <CircleAlert aria-hidden="true" />
            <AlertTitle>A agenda 88 - ENQUETE ainda não está configurada</AlertTitle>
            <AlertDescription>Configure a fonte permitida na integração Google para exibir os eventos aqui.</AlertDescription>
          </Alert>
        )}

        <section aria-label="Filtros de enquetes no calendário" className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-[minmax(12rem,0.8fr)_minmax(12rem,0.8fr)_minmax(16rem,1.4fr)]">
          <Field className="min-w-0 gap-1.5">
            <FieldLabel htmlFor="calendar-program">Programa</FieldLabel>
            <Select value={program || "all"} onValueChange={(value) => updateParams({ program: value === "all" ? "" : value })}>
              <SelectTrigger id="calendar-program" className="min-h-11 min-w-0"><SelectValue placeholder="Todos os programas" /></SelectTrigger>
              <SelectContent><SelectGroup>
                <SelectItem value="all">Todos os programas</SelectItem>
                {program && !programs.some((item) => item.id === program) && <SelectItem value={program}>Programa selecionado</SelectItem>}
                {programs.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
              </SelectGroup></SelectContent>
            </Select>
          </Field>
          <Field className="min-w-0 gap-1.5">
            <FieldLabel htmlFor="calendar-state">Situação</FieldLabel>
            <Select value={state || "all"} onValueChange={(value) => updateParams({ state: value === "all" ? "" : value })}>
              <SelectTrigger id="calendar-state" className="min-h-11 min-w-0"><SelectValue placeholder="Todas as situações" /></SelectTrigger>
              <SelectContent><SelectGroup>
                <SelectItem value="all">Todas as situações</SelectItem>
                {allowedStates.map((item) => <SelectItem key={item} value={item}>{stateLabels[item]}</SelectItem>)}
              </SelectGroup></SelectContent>
            </Select>
          </Field>
          <Field className="min-w-0 gap-1.5">
            <FieldLabel htmlFor="calendar-search">Buscar</FieldLabel>
            <Input id="calendar-search" name="q" type="search" autoComplete="off" value={query} onChange={(event) => updateParams({ q: event.target.value })} placeholder="Pergunta, programa ou situação…" className="min-h-11 min-w-0" />
          </Field>
        </section>

        <section aria-label="Calendário de enquetes" className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-4 border-b border-border p-3 sm:p-5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                <Button variant="outline" size="icon" className="min-h-11 min-w-11" aria-label="Mês anterior" onClick={() => moveMonth(-1)}>
                  <ChevronLeft aria-hidden="true" data-icon="only" />
                </Button>
                <Button variant="outline" size="icon" className="min-h-11 min-w-11" aria-label="Próximo mês" onClick={() => moveMonth(1)}>
                  <ChevronRight aria-hidden="true" data-icon="only" />
                </Button>
                <Button variant="ghost" className="min-h-11 px-3" onClick={() => updateParams({ date: dayKey(today) })}>Hoje</Button>
                <h2 role="status" aria-label="Mês em exibição" className="ml-1 min-w-0 truncate px-1 font-display text-base font-semibold capitalize text-foreground sm:px-2 sm:text-xl">
                  {monthHeading.charAt(0).toLocaleUpperCase("pt-BR") + monthHeading.slice(1)}
                </h2>
              </div>
              <ToggleGroup
                type="single"
                value={view}
                onValueChange={(next) => next && updateParams({ view: next })}
                aria-label="Visualização do calendário"
                className="w-fit rounded-lg bg-muted p-1"
              >
                <ToggleGroupItem value="month" aria-label="Visualização mensal" className="min-h-11 gap-2 px-3">
                  <CalendarDays aria-hidden="true" data-icon="inline-start" className="size-4" /> Mês
                </ToggleGroupItem>
                <ToggleGroupItem value="list" aria-label="Visualização em lista" className="min-h-11 gap-2 px-3">
                  <ListFilter aria-hidden="true" data-icon="inline-start" className="size-4" /> Lista
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

          </div>

          {canReadCalendar && calendarQuery.isLoading && (
            <div className="flex items-center justify-center gap-2 border-b border-border py-8 text-sm text-muted-foreground" role="status">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> Carregando eventos da agenda 88 - ENQUETE…
            </div>
          )}
          {canReadCalendar && syncIsStale && (
            <p role="status" className="border-b border-border px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
              A última sincronização foi há mais de 10 minutos. O conteúdo salvo continua visível; verifique a integração Google se necessário.
            </p>
          )}
          {canReadCalendar && calendarData?.health?.connectionState === "reconnect_required" && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>Reconexão Google necessária</AlertTitle>
              <AlertDescription>A leitura foi recusada pelo Google. Os dados existentes continuam preservados; abra Integração Google para reconectar.</AlertDescription>
            </Alert>
          )}
          {canReadCalendar && calendarData?.health?.syncState === "partial" && (
            <Alert>
              <CircleAlert aria-hidden="true" />
              <AlertTitle>Leitura atualizada com pendências</AlertTitle>
              <AlertDescription>A agenda foi lida, mas parte da aplicação editorial precisa de conferência. A última leitura completa permanece registrada.</AlertDescription>
            </Alert>
          )}
          {canReadCalendar && calendarData?.health?.syncState === "resync_required" && (
            <Alert>
              <CircleAlert aria-hidden="true" />
              <AlertTitle>Leitura completa pendente</AlertTitle>
              <AlertDescription>O cursor incremental expirou. A próxima sincronização refará a leitura sem apagar eventos, enquetes ou participações.</AlertDescription>
            </Alert>
          )}

          {view === "month" ? (
            <section aria-label="Calendário mensal de enquetes" className="min-w-0 px-2 pb-3 sm:px-5 sm:pb-5">
              <Calendar
                mode="single"
                required
                month={selectedDate}
                onMonthChange={(month) => updateParams({ date: dayKey(month) })}
                selected={selectedDate}
                onSelect={(day) => { if (day) showSheet(day); }}
                weekStartsOn={0}
                locale={ptBR}
                showOutsideDays
                components={{ DayButton: (props) => <PollCalendarDayButton {...props} events={datedEvents} /> }}
                className="w-full max-w-none p-0 [--cell-size:2.25rem] sm:[--cell-size:2.75rem]"
                classNames={{
                  root: "w-full max-w-none",
                  months: "relative flex w-full",
                  month: "flex w-full min-w-0 flex-col gap-2 sm:gap-3",
                  nav: "hidden",
                  month_caption: "sr-only",
                  month_grid: "block w-full table-fixed border-collapse [&_thead]:block [&_thead]:w-full",
                  weeks: "block w-full",
                  weekdays: "grid w-full grid-cols-7 gap-1",
                  weekday: "min-w-0 flex-1 select-none py-2 text-center text-[0.65rem] font-medium text-muted-foreground sm:text-xs",
                  week: "mt-1 grid w-full grid-cols-7 gap-1",
                  day: "flex aspect-auto min-h-[4rem] min-w-0 flex-1 items-stretch overflow-hidden rounded-md border border-border bg-background align-top sm:min-h-[9rem]",
                  outside: "text-muted-foreground opacity-60",
                  hidden: "invisible",
                }}
              />
              <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-sm border-l-2 border-primary bg-primary/10" />Pautas do dia</span><span>Selecione uma data para abrir os eventos.</span></p>
            </section>
          ) : (
            <div className="divide-y divide-border px-4 sm:px-5">
              {eventsForMonth.length || undatedEvents.length ? eventsForMonth.map((item) => {
                const itemDate = calendarDate(item)!;
                return (
                <div key={item.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-4 sm:grid-cols-[6.8rem_minmax(0,1fr)_auto] sm:items-center">
                  <span className="col-span-2 text-xs text-muted-foreground sm:col-span-1">{format(itemDate, "dd 'de' MMM 'de' yyyy", { locale: ptBR })}</span>
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-medium text-foreground">{item.title}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{item.programName ?? "Programa não identificado"} · {stateLabels[item.state]}</span>
                  </span>
                  <Button variant="outline" className="min-h-11" onClick={() => showSheet(itemDate, item.id)} aria-label={`Abrir pauta: ${item.title}`}>Abrir pauta</Button>
                </div>
              ); }) : null}
              {undatedEvents.length > 0 && (
                <section aria-labelledby="undated-events-title" className="px-4 py-3 sm:px-5">
                  <h3 id="undated-events-title" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sem data reconhecida</h3>
                  {undatedEvents.map((item) => (
                    <div key={item.id} className="border-b border-border py-3 last:border-b-0">
                      <p className="font-medium text-foreground">{item.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{item.programName ?? "Programa não identificado"} · Agenda 88 - ENQUETE</p>
                      <Badge className="mt-2" variant={stateVariant(item.state)}>{stateLabels[item.state]}</Badge>
                    </div>
                  ))}
                </section>
              )}
              {!eventsForMonth.length && !undatedEvents.length && !calendarQuery.isLoading && !calendarQuery.isError && calendarData?.connected && calendarData.configured && (
                <div className="px-5 py-12 text-center">
                  <p className="font-medium text-foreground">Nenhum evento da agenda neste período.</p>
                  <p className="mt-1 text-sm text-muted-foreground">A agenda está conectada. Ajuste os filtros ou navegue para outro mês.</p>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-5">
            <span className="inline-flex items-center gap-2"><span className="size-2 rounded-full bg-sky-500" /> Agenda Google · 88 - ENQUETE · somente leitura</span>
            <span className="ml-auto">{visibleEvents.length} evento(s) no período</span>
            {calendarData?.lastSyncedAt && <span>Sincronizada {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(calendarData.lastSyncedAt))}</span>}
            <Button variant="ghost" className="min-h-11" onClick={() => void calendarQuery.refetch()} disabled={!canReadCalendar || calendarQuery.isFetching}>
              <RefreshCw aria-hidden="true" data-icon="inline-start" className={calendarQuery.isFetching ? "animate-spin" : undefined} /> Atualizar visualização
            </Button>
            {canSyncCalendar && (
              <Button variant="outline" className="min-h-11" onClick={() => syncMutation.mutate()} disabled={!activeSource || !calendarData?.connected || syncMutation.isPending}>
                <RefreshCw aria-hidden="true" data-icon="inline-start" className={syncMutation.isPending ? "animate-spin" : undefined} />
                {syncMutation.isPending ? "Sincronizando Google" : "Sincronizar Google"}
              </Button>
            )}
          </div>
        </section>
      </div>

      <Sheet open={Boolean(selectedDay)} onOpenChange={(open) => { if (!open) { setSelectedDay(null); setSelectedEventId(null); } }}>
        <SheetContent
          side="right"
          className="w-full min-w-0 overflow-y-auto overscroll-contain p-4 text-foreground sm:max-w-2xl sm:p-6"
          onCloseAutoFocus={(event) => { event.preventDefault(); sheetTrigger.current?.focus(); }}
        >
          <SheetHeader className="pr-8 text-left">
            <SheetTitle>{selectedDay ? `Agenda · ${format(parseISO(selectedDay), "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR })}` : "Pauta do dia"}</SheetTitle>
            <SheetDescription>
              {activeDayEvents.length} evento(s) · Google Calendar · 88 - ENQUETE · somente leitura
            </SheetDescription>
          </SheetHeader>
          <div className="mt-6 flex flex-col gap-2">{activeDayEvents.map(item => <Button key={item.id} variant="outline" className={`h-auto min-h-16 justify-start whitespace-normal p-3 text-left ${selectedEventId === item.id ? "border-primary bg-primary/5" : ""}`} onClick={() => setSelectedEventId(item.id)}><span><span className="block font-medium">{item.title}</span><span className="mt-1 block text-xs text-muted-foreground">{item.programName ?? "Programa não identificado"} · {stateLabels[item.state]}</span></span></Button>)}</div>
          {selectedEvent?.linkedPollId && hasPermission(user, "poll.read") ? <div className="mt-5"><PollWorkspace id={selectedEvent.linkedPollId} /></div> : selectedEvent ? (
            <div className="mt-6 flex flex-col gap-5">
              <h2 className="text-lg font-semibold">{selectedEvent.title}</h2>
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">Google Agenda · 88 - ENQUETE</Badge>
                <Badge variant={stateVariant(selectedEvent.state)}>{stateLabels[selectedEvent.state]}</Badge>
                {selectedEvent.pollState && <Badge variant="outline">Enquete local: {stateLabels[selectedEvent.pollState]}</Badge>}
              </div>
              {selectedEvent.reason && <p className="border-l-2 border-amber-500 pl-3 text-sm text-muted-foreground">{reasonLabels[selectedEvent.reason] ?? "Este evento precisa de conferência."}</p>}
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div><dt className="text-xs font-medium text-muted-foreground">Data</dt><dd className="mt-1 font-medium">{selectedEvent.startDate ? format(parseISO(selectedEvent.startDate), "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR }) : "Não reconhecida"}</dd></div>
                <div><dt className="text-xs font-medium text-muted-foreground">Programa</dt><dd className="mt-1 font-medium">{selectedEvent.programName ?? "Não identificado"}</dd></div>
                <div><dt className="text-xs font-medium text-muted-foreground">Período</dt><dd className="mt-1 font-medium">{eventTime(selectedEvent)}</dd></div>
                {selectedEvent.endDate && <div><dt className="text-xs font-medium text-muted-foreground">Fim (exclusivo)</dt><dd className="mt-1 font-medium">{format(parseISO(selectedEvent.endDate), "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR })}</dd></div>}
                <div><dt className="text-xs font-medium text-muted-foreground">Origem</dt><dd className="mt-1 font-medium">Google Agenda · 88 - ENQUETE</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground">A agenda é consultada em modo somente leitura. Revisar ou visualizar aqui não publica, altera nem exclui eventos.</p>
            </div>
          ) : (
            <div className="mt-6 divide-y divide-border">
              {activeDayEvents.length ? activeDayEvents.map((item) => (
                <button type="button" key={item.id} aria-label={`Abrir pauta do Google Calendar: ${item.title}`} onClick={() => setSelectedEventId(item.id)} className="block min-h-11 w-full py-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="block text-xs text-muted-foreground">{eventTime(item)} · {item.programName ?? "Programa não identificado"}</span>
                  <span className="mt-1 block font-medium text-foreground">{item.title}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">Google Agenda · 88 - ENQUETE · {stateLabels[item.state]}</span>
                </button>
              )) : <p className="py-6 text-sm text-muted-foreground">Nenhum evento da agenda nesta data.</p>}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </AppShell>
  );
}
