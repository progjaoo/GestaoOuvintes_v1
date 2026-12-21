import { useMemo, useRef, useState, type ComponentProps } from "react";
import { addMonths, isSameMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clipboard, ExternalLink, ListFilter, LockKeyhole, Search, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Calendar, CalendarDayButton } from "@/components/ui/shadcn/calendar";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/shadcn/empty";
import { Field, FieldLabel } from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import { Progress } from "@/components/ui/shadcn/progress";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/shadcn/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs";

type PollState = "review" | "scheduled" | "published" | "closed" | "archived" | "canceled" | "invalid" | "conflict";
type PollMode = "vote" | "message";
type ParticipationFixture = { id: string; name: string; neighborhood: string; message: string; receivedAt: string };
type PollFixture = {
  id: string;
  question: string;
  context: string;
  programId: string;
  program: string;
  startDate: string;
  endDateExclusive: string;
  state: PollState;
  mode: PollMode;
  totalVotes: number;
  options: { id: string; text: string; votes: number }[];
  participations: ParticipationFixture[];
};

const sourceLabel = "Google Calendar · 88 - ENQUETE";
const today = new Date(2026, 11, 8);
const programs = [
  { id: "bom-dia-88", name: "Bom Dia 88" },
  { id: "manha-em-pauta", name: "Manhã em Pauta" },
  { id: "tarde-88", name: "Tarde 88" },
  { id: "fim-de-semana", name: "Fim de Semana 88" },
];

// Fixtures are synthetic and stay in this isolated preview; no API or calendar sync runs here.
const pollFixtures: PollFixture[] = [
  {
    id: "fixture-01", question: "Qual música merece voltar à programação?", context: "A equipe reúne sugestões para a faixa de pedidos da manhã.", programId: "bom-dia-88", program: "Bom Dia 88", startDate: "2026-12-02", endDateExclusive: "2026-12-03", state: "published", mode: "vote", totalVotes: 286,
    options: [{ id: "a", text: "Oceano", votes: 146 }, { id: "b", text: "Lanterna dos Afogados", votes: 92 }, { id: "c", text: "Tempo Perdido", votes: 48 }],
    participations: [
      { id: "m1", name: "Ana Ribeiro", neighborhood: "Centro", message: "Oceano me lembra as viagens com a minha família.", receivedAt: "2026-12-02T11:28:00-03:00" },
      { id: "m2", name: "Marcos Lima", neighborhood: "Jardim América", message: "Lanterna dos Afogados, sem dúvida.", receivedAt: "2026-12-02T10:47:00-03:00" },
      { id: "m3", name: "Participação anônima", neighborhood: "", message: "Tempo Perdido marcou uma época aqui em casa.", receivedAt: "2026-12-02T09:15:00-03:00" },
    ],
  },
  {
    id: "fixture-02", question: "O que não pode faltar no café da manhã?", context: "Pergunta de interação para a abertura da edição.", programId: "bom-dia-88", program: "Bom Dia 88", startDate: "2026-12-08", endDateExclusive: "2026-12-09", state: "scheduled", mode: "vote", totalVotes: 94,
    options: [{ id: "a", text: "Pão de queijo", votes: 51 }, { id: "b", text: "Fruta da estação", votes: 26 }, { id: "c", text: "Café passado", votes: 17 }],
    participations: [
      { id: "m4", name: "Bruna Costa", neighborhood: "Santa Rosa", message: "Pão de queijo quentinho e café passado.", receivedAt: "2026-12-08T08:43:00-03:00" },
      { id: "m5", name: "Pedro Alves", neighborhood: "Vila Nova", message: "Fruta da estação para começar leve.", receivedAt: "2026-12-08T08:21:00-03:00" },
    ],
  },
  {
    id: "fixture-03", question: "Qual assunto local merece uma conversa mais longa?", context: "A produção está recebendo temas dos ouvintes para a próxima edição.", programId: "manha-em-pauta", program: "Manhã em Pauta", startDate: "2026-12-08", endDateExclusive: "2026-12-09", state: "review", mode: "message", totalVotes: 0,
    options: [],
    participations: [
      { id: "m6", name: "Camila Santos", neighborhood: "Boa Vista", message: "A situação das linhas de ônibus nos bairros mais afastados.", receivedAt: "2026-12-08T09:52:00-03:00" },
      { id: "m7", name: "Rafael Moraes", neighborhood: "São José", message: "Mais horários de atividades esportivas para crianças.", receivedAt: "2026-12-08T09:10:00-03:00" },
      { id: "m8", name: "Lia Martins", neighborhood: "Centro", message: "A feira de produtores locais e como ela pode crescer.", receivedAt: "2026-12-08T08:55:00-03:00" },
    ],
  },
  {
    id: "fixture-04", question: "Qual destino combina com um fim de semana livre?", context: "Escolha da equipe para a edição especial de sábado.", programId: "fim-de-semana", program: "Fim de Semana 88", startDate: "2026-12-12", endDateExclusive: "2026-12-13", state: "scheduled", mode: "vote", totalVotes: 138,
    options: [{ id: "a", text: "Trilha e natureza", votes: 64 }, { id: "b", text: "Praia e descanso", votes: 45 }, { id: "c", text: "Passeio cultural", votes: 29 }],
    participations: [
      { id: "m9", name: "Fernanda Rocha", neighborhood: "Lagoa", message: "Uma trilha leve com almoço no caminho.", receivedAt: "2026-12-12T11:02:00-03:00" },
      { id: "m10", name: "Paulo Nunes", neighborhood: "Centro", message: "Praia para descansar sem olhar o relógio.", receivedAt: "2026-12-12T10:18:00-03:00" },
    ],
  },
  {
    id: "fixture-05", question: "Que lembrança da cidade você guarda com carinho?", context: "Mensagens para a conversa de encerramento da semana.", programId: "tarde-88", program: "Tarde 88", startDate: "2026-12-16", endDateExclusive: "2026-12-17", state: "published", mode: "message", totalVotes: 0,
    options: [],
    participations: [
      { id: "m11", name: "Joana Ferreira", neighborhood: "São José", message: "As tardes de domingo na praça com meus avós.", receivedAt: "2026-12-16T15:36:00-03:00" },
      { id: "m12", name: "Eduardo Reis", neighborhood: "Vila Nova", message: "O primeiro show que assisti no centro cultural.", receivedAt: "2026-12-16T14:41:00-03:00" },
    ],
  },
  {
    id: "fixture-06", question: "Qual tema deve abrir a conversa de segunda-feira?", context: "A pauta será conferida antes de entrar na programação.", programId: "manha-em-pauta", program: "Manhã em Pauta", startDate: "2026-12-21", endDateExclusive: "2026-12-22", state: "review", mode: "vote", totalVotes: 42,
    options: [{ id: "a", text: "Mobilidade", votes: 19 }, { id: "b", text: "Cultura local", votes: 15 }, { id: "c", text: "Educação", votes: 8 }],
    participations: [{ id: "m13", name: "Nina Lopes", neighborhood: "Boa Vista", message: "Cultura local e os espaços de formação artística.", receivedAt: "2026-12-21T08:12:00-03:00" }],
  },
  {
    id: "fixture-07", question: "Que receita simples merece espaço no ar?", context: "Sugestões de receitas para a edição de fim de ano.", programId: "bom-dia-88", program: "Bom Dia 88", startDate: "2026-12-24", endDateExclusive: "2026-12-25", state: "scheduled", mode: "message", totalVotes: 0,
    options: [],
    participations: [{ id: "m14", name: "Davi Almeida", neighborhood: "Centro", message: "Bolo de milho de liquidificador, receita da minha mãe.", receivedAt: "2026-12-24T09:03:00-03:00" }],
  },
  {
    id: "fixture-08", question: "Como você quer começar o próximo ano?", context: "Enquete de encerramento da programação especial.", programId: "fim-de-semana", program: "Fim de Semana 88", startDate: "2026-12-31", endDateExclusive: "2027-01-01", state: "closed", mode: "vote", totalVotes: 311,
    options: [{ id: "a", text: "Com mais tempo para a família", votes: 128 }, { id: "b", text: "Aprendendo algo novo", votes: 103 }, { id: "c", text: "Conhecendo lugares", votes: 80 }],
    participations: [{ id: "m15", name: "Sofia Carvalho", neighborhood: "Jardim América", message: "Com mais passeios ao ar livre.", receivedAt: "2026-12-31T11:45:00-03:00" }],
  },
];

const stateLabels: Record<PollState, string> = {
  review: "Aguardando conferência", scheduled: "Agendada", published: "No ar", closed: "Encerrada",
  archived: "Arquivada", canceled: "Cancelada", invalid: "Precisa de ajuste", conflict: "Conflito",
};

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateAtNoon(date: string) {
  return new Date(`${date}T12:00:00`);
}

function dateLabel(date: string, style: "short" | "long" = "short") {
  return new Intl.DateTimeFormat("pt-BR", style === "long" ? { dateStyle: "full" } : { day: "2-digit", month: "short", year: "numeric" }).format(dateAtNoon(date));
}

function pollsOnDay(polls: PollFixture[], date: string) {
  return polls.filter((poll) => poll.startDate <= date && poll.endDateExclusive > date);
}

function stateVariant(state: PollState): "default" | "secondary" | "destructive" | "outline" {
  if (state === "published") return "default";
  if (state === "scheduled" || state === "review") return "secondary";
  if (state === "invalid" || state === "conflict") return "destructive";
  return "outline";
}

function PollDayButton({ polls, ...props }: ComponentProps<typeof CalendarDayButton> & { polls: PollFixture[] }) {
  const { day } = props;
  const dayPolls = pollsOnDay(polls, dayKey(day.date));
  const titles = dayPolls.map((poll) => `${poll.program}: ${poll.question}`).join(". ");
  const accessibleDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(day.date);

  return (
    <CalendarDayButton
      {...props}
      aria-label={`${accessibleDate}. ${dayPolls.length === 0 ? "Sem pautas" : `${dayPolls.length} ${dayPolls.length === 1 ? "pauta" : "pautas"}: ${titles}`}. Selecione para abrir os detalhes.`}
      className="h-full min-h-[4rem] w-full min-w-0 aspect-auto items-stretch justify-start whitespace-normal p-1.5 text-left data-[selected-single=true]:bg-accent data-[selected-single=true]:text-accent-foreground data-[selected-single=true]:ring-2 data-[selected-single=true]:ring-inset data-[selected-single=true]:ring-primary/60 focus-visible:ring-2 sm:min-h-[9rem] sm:p-2"
    >
      <span className="flex h-full w-full min-w-0 flex-col gap-1.5 sm:gap-2">
        <span className="flex min-w-0 items-center justify-between gap-1 text-xs font-medium sm:text-sm">
          <span>{day.date.getDate()}</span>
          {dayPolls.length > 0 && <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[0.65rem] font-semibold text-primary sm:hidden">{dayPolls.length}</span>}
          {dayPolls.length > 0 && <span className="hidden rounded-full bg-primary/10 px-2 py-0.5 text-[0.68rem] font-semibold text-primary sm:inline-flex">{dayPolls.length} {dayPolls.length === 1 ? "pauta" : "pautas"}</span>}
        </span>
        {dayPolls.slice(0, 2).map((poll) => (
          <span key={poll.id} className="hidden min-w-0 rounded-sm border-l-2 border-primary bg-primary/5 px-1.5 py-1 text-left text-[0.68rem] leading-tight text-foreground sm:block">
            <span className="block line-clamp-2 break-words">{poll.question}</span>
            <span className="mt-1 block truncate text-[0.62rem] text-muted-foreground">{poll.program}</span>
          </span>
        ))}
        {dayPolls.length > 2 && <span className="hidden text-left text-xs text-muted-foreground sm:block">+{dayPolls.length - 2} pautas</span>}
      </span>
    </CalendarDayButton>
  );
}

function PollDetail({ poll, onCopy, copyStatus }: { poll: PollFixture; onCopy: (question: string) => void; copyStatus: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{poll.program} · {dateLabel(poll.startDate)}</p>
          <h3 className="mt-2 break-words text-lg font-semibold leading-snug text-pretty">{poll.question}</h3>
        </div>
        <Badge variant={stateVariant(poll.state)}>{stateLabels[poll.state]}</Badge>
      </div>
      <p className="max-w-[70ch] break-words text-sm leading-relaxed text-muted-foreground">{poll.context}</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-y border-border py-4 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-muted-foreground">Origem da agenda</dt><dd className="mt-1 font-medium">{sourceLabel}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Vigência</dt><dd className="mt-1 font-medium">Dia inteiro · fim exclusivo em {dateLabel(poll.endDateExclusive)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Formato</dt><dd className="mt-1 font-medium">{poll.mode === "message" ? "Mensagens, sem votação" : "Votação"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Participações fictícias</dt><dd className="mt-1 font-medium tabular-nums">{poll.participations.length}</dd></div>
      </dl>
      {poll.mode === "message" ? (
        <div className="rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">Esta enquete recebe mensagens, sem votação.</div>
      ) : (
        <section aria-label="Resultados fictícios da votação" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="font-semibold">Votação</h4>
            <span className="text-sm tabular-nums text-muted-foreground">{poll.totalVotes.toLocaleString("pt-BR")} votos fictícios</span>
          </div>
          <ol className="flex min-w-0 flex-col gap-4">
            {poll.options.map((option) => {
              const percentage = poll.totalVotes ? Math.round((option.votes / poll.totalVotes) * 100) : 0;
              return (
                <li key={option.id} className="flex min-w-0 flex-col gap-2">
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                    <span className="min-w-0 break-words font-medium">{option.text}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{option.votes.toLocaleString("pt-BR")} · {percentage}%</span>
                  </div>
                  <Progress aria-label={`${option.text}: ${percentage}%`} value={percentage} />
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => onCopy(poll.question)}><Clipboard aria-hidden="true" />Copiar pergunta</Button>
        {copyStatus && <span role="status" aria-live="polite" className="text-sm text-muted-foreground">{copyStatus}</span>}
      </div>
    </div>
  );
}

export function PollsPreview() {
  const sheetTrigger = useRef<HTMLElement | null>(null);
  const [section, setSection] = useState<"calendar" | "management" | "integration">("calendar");
  const [calendarView, setCalendarView] = useState<"month" | "list">(() => window.matchMedia("(max-width: 639px)").matches ? "list" : "month");
  const [visibleMonth, setVisibleMonth] = useState(new Date(2026, 11, 1));
  const [selectedDay, setSelectedDay] = useState(today);
  const [calendarProgram, setCalendarProgram] = useState("all");
  const [calendarState, setCalendarState] = useState("all");
  const [calendarSearch, setCalendarSearch] = useState("");
  const [managementProgram, setManagementProgram] = useState("all");
  const [managementState, setManagementState] = useState("all");
  const [managementSearch, setManagementSearch] = useState("");
  const [selectedPollId, setSelectedPollId] = useState(pollFixtures[1].id);
  const [participationSearch, setParticipationSearch] = useState("");
  const [participationOrder, setParticipationOrder] = useState<"newest" | "oldest">("newest");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetDate, setSheetDate] = useState<string | null>(null);
  const [sheetPollId, setSheetPollId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState("");

  const filteredCalendarPolls = useMemo(() => {
    const term = calendarSearch.trim().toLocaleLowerCase("pt-BR");
    return pollFixtures.filter((poll) =>
      (calendarProgram === "all" || poll.programId === calendarProgram)
      && (calendarState === "all" || poll.state === calendarState)
      && (!term || `${poll.question} ${poll.program} ${stateLabels[poll.state]}`.toLocaleLowerCase("pt-BR").includes(term)),
    );
  }, [calendarProgram, calendarSearch, calendarState]);

  const filteredManagementPolls = useMemo(() => {
    const term = managementSearch.trim().toLocaleLowerCase("pt-BR");
    return pollFixtures.filter((poll) =>
      (managementProgram === "all" || poll.programId === managementProgram)
      && (managementState === "all" || poll.state === managementState)
      && (!term || `${poll.question} ${poll.program} ${stateLabels[poll.state]}`.toLocaleLowerCase("pt-BR").includes(term)),
    );
  }, [managementProgram, managementSearch, managementState]);

  const selectedPoll = filteredManagementPolls.find((poll) => poll.id === selectedPollId) ?? filteredManagementPolls[0] ?? null;
  const sheetPoll = pollFixtures.find((poll) => poll.id === sheetPollId) ?? null;
  const sheetDayPolls = sheetDate ? pollsOnDay(filteredCalendarPolls, sheetDate) : [];
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(visibleMonth);
  const visibleMonthPolls = filteredCalendarPolls.filter((poll) => isSameMonth(dateAtNoon(poll.startDate), visibleMonth));
  const sortedParticipations = useMemo(() => {
    const term = participationSearch.trim().toLocaleLowerCase("pt-BR");
    return [...(selectedPoll?.participations ?? [])]
      .filter((item) => `${item.name} ${item.neighborhood} ${item.message}`.toLocaleLowerCase("pt-BR").includes(term))
      .sort((a, b) => participationOrder === "newest" ? b.receivedAt.localeCompare(a.receivedAt) : a.receivedAt.localeCompare(b.receivedAt));
  }, [participationOrder, participationSearch, selectedPoll]);

  function openDay(date: Date) {
    sheetTrigger.current = document.activeElement as HTMLElement;
    const key = dayKey(date);
    setSelectedDay(date);
    setSheetDate(key);
    setSheetPollId(pollsOnDay(filteredCalendarPolls, key)[0]?.id ?? null);
    setSheetOpen(true);
  }

  function openPollDetail(poll: PollFixture) {
    sheetTrigger.current = document.activeElement as HTMLElement;
    setSheetDate(null);
    setSheetPollId(poll.id);
    setSheetOpen(true);
  }

  async function copyQuestion(question: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard indisponível");
      await navigator.clipboard.writeText(question);
      setCopyStatus("Pergunta copiada.");
    } catch {
      setCopyStatus("A cópia do navegador não está disponível nesta prévia.");
    }
  }

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[88rem] flex-col gap-5 sm:gap-6">
      <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-pretty sm:text-3xl">Enquetes</h1>
            <Badge variant="outline">Prévia · dados fictícios</Badge>
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Agenda de pautas e acompanhamento de votação e participações em uma única área.</p>
        </div>
        <p className="inline-flex items-center gap-2 text-xs text-muted-foreground"><CalendarDays aria-hidden="true" className="size-4 shrink-0" />{sourceLabel} · somente leitura</p>
      </header>

      <Tabs value={section} onValueChange={(value) => setSection(value as "calendar" | "management" | "integration")}>
        <TabsList aria-label="Área de enquetes" className="grid h-auto w-full max-w-lg grid-cols-3 p-1">
          <TabsTrigger value="calendar" className="min-h-11">Calendário</TabsTrigger>
          <TabsTrigger value="management" className="min-h-11">Gestão</TabsTrigger>
          <TabsTrigger value="integration" className="min-h-11">Integração Google</TabsTrigger>
        </TabsList>

        <TabsContent value="calendar" className="mt-4 flex min-w-0 flex-col gap-5 sm:mt-5">
          <section aria-label="Conexão Google Calendar" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><CalendarDays aria-hidden="true" className="size-5" /></span>
              <div className="min-w-0">
                <h2 className="font-semibold">Conexão Google Calendar</h2>
                <p className="mt-1 text-sm text-muted-foreground">Agenda 88 - ENQUETE · acesso somente para leitura.</p>
                <p className="mt-2 inline-flex items-center gap-2 text-sm font-medium"><CheckCircle2 aria-hidden="true" className="size-4 text-primary" />Conectada · somente leitura</p>
              </div>
            </div>
            <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={() => setSection("integration")}>
              <ExternalLink aria-hidden="true" />Gerenciar conexão
            </Button>
          </section>

          <section aria-label="Filtros de enquetes no calendário" className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,0.8fr)_minmax(12rem,0.8fr)_minmax(16rem,1.4fr)] sm:p-5">
            <Field className="min-w-0 gap-1.5">
              <FieldLabel htmlFor="poll-calendar-program">Programa</FieldLabel>
              <Select value={calendarProgram} onValueChange={setCalendarProgram}>
                <SelectTrigger id="poll-calendar-program" className="min-h-11 min-w-0"><SelectValue placeholder="Todos os programas" /></SelectTrigger>
                <SelectContent><SelectGroup><SelectItem value="all">Todos os programas</SelectItem>{programs.map((program) => <SelectItem key={program.id} value={program.id}>{program.name}</SelectItem>)}</SelectGroup></SelectContent>
              </Select>
            </Field>
            <Field className="min-w-0 gap-1.5">
              <FieldLabel htmlFor="poll-calendar-state">Situação</FieldLabel>
              <Select value={calendarState} onValueChange={setCalendarState}>
                <SelectTrigger id="poll-calendar-state" className="min-h-11 min-w-0"><SelectValue placeholder="Todas as situações" /></SelectTrigger>
                <SelectContent><SelectGroup><SelectItem value="all">Todas as situações</SelectItem>{Object.entries(stateLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup></SelectContent>
              </Select>
            </Field>
            <Field className="min-w-0 gap-1.5">
              <FieldLabel htmlFor="poll-calendar-search">Buscar</FieldLabel>
              <div className="relative min-w-0"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input id="poll-calendar-search" name="poll-calendar-search" type="search" autoComplete="off" value={calendarSearch} onChange={(event) => setCalendarSearch(event.target.value)} placeholder="Pergunta, programa ou situação…" className="min-h-11 min-w-0 pl-9" /></div>
            </Field>
          </section>

          <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-3 sm:gap-5 sm:p-5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div className="flex min-w-0 items-center gap-1">
                <Button type="button" variant="outline" className="min-h-11 min-w-11" size="icon" aria-label="Mês anterior" onClick={() => setVisibleMonth((month) => addMonths(month, -1))}><ChevronLeft aria-hidden="true" /></Button>
                <Button type="button" variant="outline" className="min-h-11 min-w-11" size="icon" aria-label="Mês seguinte" onClick={() => setVisibleMonth((month) => addMonths(month, 1))}><ChevronRight aria-hidden="true" /></Button>
                <Button type="button" variant="ghost" className="min-h-11 px-3" onClick={() => { setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1)); setSelectedDay(today); }}>Hoje</Button>
                <h2 role="status" aria-label="Mês em exibição" className="ml-1 min-w-0 truncate text-base font-semibold capitalize sm:ml-2 sm:text-lg">{monthLabel}</h2>
              </div>
              <Tabs value={calendarView} onValueChange={(value) => setCalendarView(value as "month" | "list")}>
                <TabsList aria-label="Visualização do calendário" className="h-auto">
                  <TabsTrigger value="month" className="min-h-11 px-3">Mês</TabsTrigger>
                  <TabsTrigger value="list" className="min-h-11 px-3">Lista</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            {calendarView === "month" ? (
              <section aria-label="Calendário mensal de enquetes" className="min-w-0">
                <Calendar
                  mode="single"
                  required
                  month={visibleMonth}
                  onMonthChange={setVisibleMonth}
                  selected={selectedDay}
                  onSelect={(date) => { if (date) openDay(date); }}
                  weekStartsOn={0}
                  locale={ptBR}
                  showOutsideDays
                  components={{ DayButton: (props) => <PollDayButton {...props} polls={filteredCalendarPolls} /> }}
                  className="w-full max-w-none p-0 [--cell-size:2.25rem] sm:[--cell-size:2.75rem]"
                  classNames={{
                    root: "w-full max-w-none",
                    months: "relative flex w-full",
                    month: "flex w-full min-w-0 flex-col gap-2 sm:gap-3",
                    nav: "hidden",
                    month_caption: "sr-only",
                    month_grid: "block w-full table-fixed border-collapse",
                    weekdays: "grid w-full grid-cols-7 gap-1",
                    weekday: "min-w-0 flex-1 select-none py-2 text-center text-[0.65rem] font-medium text-muted-foreground sm:text-xs",
                    week: "mt-1 grid w-full grid-cols-7 gap-1",
                    day: "flex aspect-auto min-h-[4rem] min-w-0 flex-1 items-stretch overflow-hidden rounded-md border border-border bg-background align-top sm:min-h-[9rem]",
                    outside: "text-muted-foreground opacity-60",
                    hidden: "invisible",
                  }}
                />
                <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-sm border-l-2 border-primary bg-primary/10" />Pautas do dia</span><span>Selecione uma data para abrir seus eventos e detalhes.</span></p>
              </section>
            ) : (
              <section aria-label="Lista mensal de enquetes" className="min-w-0">
                {visibleMonthPolls.length ? (
                  <ol className="divide-y divide-border">
                    {visibleMonthPolls.map((poll) => (
                      <li key={poll.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-4 first:pt-1">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span className="mt-0.5 min-w-16 shrink-0 text-xs font-medium tabular-nums text-muted-foreground">{dateLabel(poll.startDate, "short")}</span>
                          <div className="min-w-0"><h3 className="break-words font-medium leading-snug">{poll.question}</h3><p className="mt-1 text-sm text-muted-foreground">{poll.program} · {stateLabels[poll.state]}</p></div>
                        </div>
                        <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={() => openDay(dateAtNoon(poll.startDate))}>Abrir pauta</Button>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <Empty className="min-h-44 rounded-lg border border-dashed"><EmptyHeader><EmptyTitle>Nenhuma pauta neste mês</EmptyTitle><EmptyDescription>Ajuste os filtros ou avance para outro mês.</EmptyDescription></EmptyHeader></Empty>
                )}
              </section>
            )}
            <p className="border-t border-border pt-3 text-xs text-muted-foreground">Leitura somente de <span className="font-medium text-foreground">{sourceLabel}</span>. Eventos de dia inteiro usam data final exclusiva; sincronização e publicação não estão disponíveis nesta prévia.</p>
          </section>
        </TabsContent>

        <TabsContent value="integration" className="mt-4 min-w-0 sm:mt-5">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="text-xl font-semibold tracking-tight">Agenda Google</h2><p className="mt-1 text-sm text-muted-foreground">Conexão, fonte e permissões para a agenda de enquetes.</p></div>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setSection("calendar")}>Voltar ao calendário</Button>
            </header>
            <Alert>
              <ShieldCheck aria-hidden="true" />
              <AlertTitle>Somente leitura, sem alterações na agenda</AlertTitle>
              <AlertDescription>O painel consulta os eventos da conta Google. Não cria, edita nem exclui eventos no Google. Esta tela é uma prévia visual e não inicia OAuth nem sincroniza eventos.</AlertDescription>
            </Alert>
            <section role="region" aria-label="Conexão Google em prévia" className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><CalendarDays aria-hidden="true" /></span><div className="min-w-0"><h3 className="font-semibold">Conexão Google</h3><p className="mt-1 text-sm text-muted-foreground">A conta autorizada concede acesso de leitura ao calendário selecionado.</p><p className="mt-3 inline-flex items-center gap-2 text-sm font-medium"><CheckCircle2 aria-hidden="true" className="size-4 text-primary" />Conectada · somente leitura</p><p className="mt-1 text-xs text-muted-foreground">Estado de exemplo · Escopo concedido: leitura dos eventos.</p></div></div>
                <Button type="button" className="min-h-11 shrink-0" disabled><LockKeyhole aria-hidden="true" />Reconectar conta</Button>
              </div>
              <p className="border-t border-border pt-3 text-sm text-muted-foreground">Na tela operacional, esse botão inicia o fluxo OAuth existente do Google. Nesta prévia, a ação fica desativada para não alterar a conexão real.</p>
            </section>
            <section aria-labelledby="preview-calendar-source" className="rounded-xl border border-border bg-card p-4 sm:p-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"><div><h3 id="preview-calendar-source" className="font-semibold">Fonte 88 - ENQUETE</h3><p className="mt-1 text-sm text-muted-foreground">Somente esta agenda é consultada pelo calendário de enquetes.</p></div><Badge>Sincronização habilitada</Badge></div>
              <dl className="mt-5 grid gap-4 border-t border-border pt-4 sm:grid-cols-3"><div><dt className="text-xs text-muted-foreground">Agenda monitorada</dt><dd className="mt-1 text-sm font-medium">88 - ENQUETE</dd></div><div><dt className="text-xs text-muted-foreground">Programa padrão</dt><dd className="mt-1 text-sm font-medium">Bom Dia 88</dd></div><div><dt className="text-xs text-muted-foreground">Acesso à agenda</dt><dd className="mt-1 inline-flex items-center gap-2 text-sm font-medium"><LockKeyhole aria-hidden="true" className="size-4 text-muted-foreground" />Somente leitura</dd></div></dl>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"><p className="text-xs text-muted-foreground">Sincronização e alteração de permissões não estão disponíveis nesta prévia.</p><Button type="button" variant="outline" disabled>Sincronizar agora</Button></div>
            </section>
          </div>
        </TabsContent>

        <TabsContent value="management" className="mt-4 min-w-0 sm:mt-5">
          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(18rem,0.88fr)_minmax(0,1.3fr)] lg:gap-5">
            <section aria-labelledby="poll-library-title" className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5 sm:pt-5"><h2 id="poll-library-title" className="font-semibold">Todas as enquetes</h2><span className="text-xs tabular-nums text-muted-foreground">{filteredManagementPolls.length}</span></div>
              <div className="flex flex-col gap-3 border-b border-border px-4 pb-4 sm:px-5">
                <Field className="min-w-0 gap-1.5">
                  <FieldLabel htmlFor="poll-management-search">Buscar enquete</FieldLabel>
                  <Input id="poll-management-search" name="poll-management-search" type="search" autoComplete="off" value={managementSearch} onChange={(event) => setManagementSearch(event.target.value)} placeholder="Pergunta ou programa…" className="min-h-11 min-w-0" />
                </Field>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field className="min-w-0 gap-1.5">
                    <FieldLabel htmlFor="poll-management-program">Programa</FieldLabel>
                    <Select value={managementProgram} onValueChange={setManagementProgram}><SelectTrigger id="poll-management-program" className="min-h-11 min-w-0"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todos</SelectItem>{programs.map((program) => <SelectItem key={program.id} value={program.id}>{program.name}</SelectItem>)}</SelectGroup></SelectContent></Select>
                  </Field>
                  <Field className="min-w-0 gap-1.5">
                    <FieldLabel htmlFor="poll-management-state">Situação</FieldLabel>
                    <Select value={managementState} onValueChange={setManagementState}><SelectTrigger id="poll-management-state" className="min-h-11 min-w-0"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todas</SelectItem>{Object.entries(stateLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup></SelectContent></Select>
                  </Field>
                </div>
              </div>
              <div role="group" aria-label="Enquetes disponíveis para seleção" tabIndex={0} className="min-w-0 max-h-[min(55dvh,32rem)] overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:max-h-[min(68dvh,44rem)]">
                {filteredManagementPolls.length ? (
                  <ol aria-label="Lista de enquetes" className="divide-y divide-border">
                    {filteredManagementPolls.map((poll) => (
                      <li key={poll.id} className={`flex min-w-0 items-start gap-2 px-3 py-3 sm:px-4 ${selectedPoll?.id === poll.id ? "bg-primary/5" : ""}`}>
                        <button type="button" aria-pressed={selectedPoll?.id === poll.id} className="min-h-11 min-w-0 flex-1 rounded-md px-2 py-1 text-left hover:bg-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setSelectedPollId(poll.id)}>
                          <span className="block text-xs text-muted-foreground">{poll.program} · {dateLabel(poll.startDate)}</span>
                          <span className="mt-1 block break-words text-sm font-medium leading-snug">{poll.question}</span>
                          <span className="mt-2 block text-xs text-muted-foreground">{stateLabels[poll.state]} · {poll.mode === "message" ? "Mensagens" : `${poll.totalVotes.toLocaleString("pt-BR")} votos`}</span>
                        </button>
                        <Button type="button" variant="ghost" className="min-h-11 min-w-11 shrink-0 px-2 text-xs" aria-label={`Abrir detalhe de ${poll.question}`} onClick={() => openPollDetail(poll)}>Detalhe</Button>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <Empty className="min-h-44"><EmptyHeader><EmptyTitle>Nenhuma enquete encontrada</EmptyTitle><EmptyDescription>Altere a busca ou os filtros para ver outros resultados.</EmptyDescription></EmptyHeader></Empty>
                )}
              </div>
            </section>

            <section id="selected-poll-panel" aria-label="Detalhe da enquete selecionada" className="flex min-w-0 flex-col gap-5 rounded-xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:overscroll-contain">
              {selectedPoll ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                    <div className="flex items-center gap-2"><ListFilter aria-hidden="true" className="size-4 text-primary" /><h2 className="font-semibold">Resultados e participações</h2></div>
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => openPollDetail(selectedPoll)}>Abrir detalhe</Button>
                  </div>
                  <PollDetail poll={selectedPoll} onCopy={(question) => void copyQuestion(question)} copyStatus={copyStatus} />
                  <section aria-labelledby="poll-participations-heading" className="flex min-w-0 flex-col gap-3 border-t border-border pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div><h3 id="poll-participations-heading" className="font-semibold">Participações</h3><p className="mt-1 text-xs text-muted-foreground">Registros sintéticos para demonstrar busca e ordem.</p></div>
                      <Field className="w-full min-w-0 gap-1.5 sm:w-44"><FieldLabel className="sr-only" htmlFor="poll-participation-order">Ordem das participações</FieldLabel><Select value={participationOrder} onValueChange={(value) => setParticipationOrder(value as "newest" | "oldest")}><SelectTrigger id="poll-participation-order" className="min-h-11 min-w-0"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="newest">Mais recentes</SelectItem><SelectItem value="oldest">Mais antigas</SelectItem></SelectGroup></SelectContent></Select></Field>
                    </div>
                    <Field className="min-w-0 gap-1.5"><FieldLabel htmlFor="poll-participation-search">Buscar nas participações carregadas</FieldLabel><Input id="poll-participation-search" name="poll-participation-search" type="search" autoComplete="off" value={participationSearch} onChange={(event) => setParticipationSearch(event.target.value)} placeholder="Nome, bairro ou mensagem…" className="min-h-11 min-w-0" /></Field>
                    <p className="text-xs text-muted-foreground">Busca local nos {selectedPoll.participations.length} registros fictícios exibidos.</p>
                    {sortedParticipations.length ? (
                      <ol className="divide-y divide-border rounded-lg border border-border">
                        {sortedParticipations.map((item) => (
                          <li key={item.id} className="min-w-0 px-3 py-3 sm:px-4">
                            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><strong className="break-words text-sm">{item.name}</strong><time className="shrink-0 text-xs tabular-nums text-muted-foreground" dateTime={item.receivedAt}>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.receivedAt))}</time></div>
                            {item.neighborhood && <p className="mt-1 break-words text-xs text-muted-foreground">{item.neighborhood}</p>}
                            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed [overflow-wrap:anywhere]">{item.message}</p>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <Empty className="min-h-36 rounded-lg border border-dashed p-4"><EmptyHeader><EmptyTitle>Nenhuma participação corresponde à busca</EmptyTitle><EmptyDescription>Tente outro nome, bairro ou trecho de mensagem.</EmptyDescription></EmptyHeader></Empty>
                    )}
                  </section>
                </>
              ) : (
                <Empty className="min-h-64"><EmptyHeader><EmptyTitle>Selecione uma enquete</EmptyTitle><EmptyDescription>Os resultados e participações aparecerão aqui.</EmptyDescription></EmptyHeader></Empty>
              )}
            </section>
          </div>
        </TabsContent>
      </Tabs>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent onCloseAutoFocus={(event) => { event.preventDefault(); sheetTrigger.current?.focus(); }} side="right" className="w-full min-w-0 overflow-y-auto overscroll-contain p-4 text-foreground sm:max-w-2xl sm:p-6">
          <SheetHeader className="pr-9 text-left">
            <SheetTitle className="break-words text-pretty">{sheetDate ? `Agenda · ${dateLabel(sheetDate, "long")}` : sheetPoll?.question ?? "Detalhe da enquete"}</SheetTitle>
            <SheetDescription>{sheetDate ? `${sheetDayPolls.length} ${sheetDayPolls.length === 1 ? "evento" : "eventos"} · ${sourceLabel} · dia inteiro` : "Detalhe local de fixture; nenhuma ação é enviada ao sistema."}</SheetDescription>
          </SheetHeader>
          <div className="mt-6 flex min-w-0 flex-col gap-5">
            {sheetDate && (
              <section aria-label="Eventos do dia" className="flex min-w-0 flex-col gap-2">
                {sheetDayPolls.length ? sheetDayPolls.map((poll) => (
                  <button key={poll.id} type="button" aria-pressed={sheetPoll?.id === poll.id} onClick={() => setSheetPollId(poll.id)} className={`min-h-11 min-w-0 rounded-lg border px-3 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${sheetPoll?.id === poll.id ? "border-primary bg-primary/5" : "border-border hover:bg-accent/50"}`}>
                    <span className="flex min-w-0 flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words font-medium">{poll.question}</span><span className="text-xs text-muted-foreground">Dia inteiro</span></span>
                    <span className="mt-1 block text-xs text-muted-foreground">{poll.program} · {stateLabels[poll.state]}</span>
                  </button>
                )) : (
                  <Empty className="min-h-40 rounded-lg border border-dashed p-4"><EmptyHeader><EmptyTitle>Nenhuma pauta nesta data</EmptyTitle><EmptyDescription>Escolha outra data ou ajuste os filtros do calendário.</EmptyDescription></EmptyHeader></Empty>
                )}
              </section>
            )}
            {sheetPoll ? <PollDetail poll={sheetPoll} onCopy={(question) => void copyQuestion(question)} copyStatus={copyStatus} /> : !sheetDate && <p className="text-sm text-muted-foreground">Selecione uma enquete na lista para ver o detalhe.</p>}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
