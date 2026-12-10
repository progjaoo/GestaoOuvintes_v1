import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, Plus } from "lucide-react";
import coverDemo from "./assets/sweepstakes-cover-demo.webp";
import galleryDemo from "./assets/sweepstakes-gallery-demo.webp";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/shadcn/alert-dialog";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
} from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/shadcn/select";
import { Separator } from "@/components/ui/shadcn/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs";
import { Textarea } from "@/components/ui/shadcn/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/shadcn/table";

type PageStatus = "Publicado" | "Rascunho" | "Arquivado";
type DemoAction = "publish" | "open" | "close" | "draw" | "verify" | "deliver";
type WorkspaceSection = "overview" | "page" | "entries" | "draw" | "awards" | "history";

interface DemoEntry {
  receipt: string;
  name: string;
  city: string;
  received: string;
  eligible: boolean;
}

interface DemoAward {
  receipt: string;
  name: string;
  prize: string;
}

interface DemoMedia {
  name: string;
  alt: string;
  focalX: number;
  focalY: number;
  src: string;
}

interface DemoSweepstake {
  id: string;
  internalName: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  prizeDescription: string;
  regulation: string;
  program: string;
  startsAt: string;
  endsAt: string;
  winnerCount: number;
  alternateCount: number;
  externalRequirements: string;
  privacyNoticeVersion: string;
  privacyNoticeUrl: string;
  termsUrl: string;
  coverName: string;
  coverAlt: string;
  coverFocalX: number;
  coverFocalY: number;
  coverSrc: string;
  gallery: DemoMedia[];
  pageStatus: PageStatus;
  entriesOpen: boolean;
  entriesCount: number;
  entryWindow: string;
  drawCompleted: boolean;
  winnerVerified: boolean;
  deliveryLogged: boolean;
  entries: DemoEntry[];
  awards: DemoAward[];
  bannerTitle: string;
  bannerPlacement: string;
  bannerDestination: string;
  bannerActive: boolean;
  history: string[];
}

interface EditorialDraft {
  internalName: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  prizeDescription: string;
  regulation: string;
  program: string;
  startsAt: string;
  endsAt: string;
  winnerCount: number;
  alternateCount: number;
  externalRequirements: string;
  privacyNoticeVersion: string;
  privacyNoticeUrl: string;
  termsUrl: string;
  coverName: string;
  coverAlt: string;
  coverFocalX: number;
  coverFocalY: number;
  coverSrc: string;
  gallery: DemoMedia[];
}

const initialSweepstakes: DemoSweepstake[] = [
  {
    id: "demo-88-noite-musica",
    internalName: "Aniversário 88 · experiência musical",
    title: "Uma noite de música com a 88 FM",
    slug: "noite-de-musica-88",
    summary: "Um par de convites para uma noite especial. Conteúdo e dados desta tela são exemplos fictícios.",
    description: "Uma noite de música ao vivo para celebrar com a Rádio 88. Esta descrição detalhada é apenas conteúdo demonstrativo.",
    prizeDescription: "Dois convites para uma experiência musical de demonstração.",
    regulation: "Exemplo de regulamento para apresentação do layout. Não possui validade.",
    program: "Tarde 88",
    startsAt: "2026-12-01T05:00",
    endsAt: "2026-12-18T23:59",
    winnerCount: 1,
    alternateCount: 1,
    externalRequirements: "",
    privacyNoticeVersion: "2026-12",
    privacyNoticeUrl: "https://radio88.example/privacidade",
    termsUrl: "",
    coverName: "capa-aniversario-exemplo.webp",
    coverSrc: coverDemo,
    coverAlt: "Arte fictícia do especial de aniversário da 88 FM",
    coverFocalX: 50,
    coverFocalY: 50,
    gallery: [{ name: "galeria-exemplo-01.webp", alt: "Público em um show ao ar livre", focalX: 50, focalY: 50, src: galleryDemo }],
    pageStatus: "Publicado",
    entriesOpen: true,
    entriesCount: 214,
    entryWindow: "01 a 18 dez 2026 · Brasília",
    drawCompleted: false,
    winnerVerified: false,
    deliveryLogged: false,
    entries: [
      { receipt: "#0041", name: "Marina Azevedo", city: "Cachoeirinha", received: "08 dez · 09:18", eligible: true },
      { receipt: "#0040", name: "Rafael Nogueira", city: "Gravataí", received: "08 dez · 08:52", eligible: true },
      { receipt: "#0039", name: "Lívia Ferreira", city: "Canoas", received: "07 dez · 19:36", eligible: false },
    ],
    awards: [
      { receipt: "#0018", name: "Camila Duarte", prize: "Par de convites · titular" },
      { receipt: "#0012", name: "Pedro Martins", prize: "Experiência de bastidores · suplente" },
    ],
    bannerTitle: "Especial de aniversário 88",
    bannerPlacement: "Home · destaque institucional",
    bannerDestination: "/sorteios/noite-de-musica-88",
    bannerActive: true,
    history: ["Rascunho editorial salvo · demonstração", "Página publicada · demonstração", "Inscrições abertas · demonstração"],
  },
  {
    id: "demo-kit-cafe",
    internalName: "Kit de café da manhã · demonstração",
    title: "Um café da manhã com a Rádio 88",
    slug: "cafe-da-manha-88",
    summary: "Uma cesta de produtos locais para começar o dia com a rádio.",
    description: "Detalhes fictícios do sorteio de demonstração.",
    prizeDescription: "Kit fictício com itens de produtores locais.",
    regulation: "Regulamento de demonstração, sem validade.",
    program: "Bom Dia 88",
    startsAt: "",
    endsAt: "",
    winnerCount: 1,
    alternateCount: 0,
    externalRequirements: "",
    privacyNoticeVersion: "2026-12",
    privacyNoticeUrl: "https://radio88.example/privacidade",
    termsUrl: "",
    coverName: "",
    coverSrc: "",
    coverAlt: "",
    coverFocalX: 50,
    coverFocalY: 50,
    gallery: [],
    pageStatus: "Rascunho",
    entriesOpen: false,
    entriesCount: 0,
    entryWindow: "Período ainda não configurado",
    drawCompleted: false,
    winnerVerified: false,
    deliveryLogged: false,
    entries: [],
    awards: [],
    bannerTitle: "",
    bannerPlacement: "Sem banner vinculado",
    bannerDestination: "",
    bannerActive: false,
    history: ["Rascunho criado · demonstração"],
  },
  {
    id: "demo-ingressos-verao",
    internalName: "Ingressos de verão · demonstração",
    title: "Sábado de verão na cidade",
    slug: "sabado-de-verao",
    summary: "Dois ingressos para uma agenda cultural de demonstração.",
    description: "Descrição encerrada de demonstração, sem validade.",
    prizeDescription: "Dois ingressos fictícios.",
    regulation: "Regulamento encerrado de demonstração, sem validade.",
    program: "Fim de Semana 88",
    startsAt: "2026-01-10T08:00",
    endsAt: "2026-01-28T23:59",
    winnerCount: 1,
    alternateCount: 1,
    externalRequirements: "",
    privacyNoticeVersion: "2026-01",
    privacyNoticeUrl: "https://radio88.example/privacidade",
    termsUrl: "",
    coverName: "",
    coverSrc: "",
    coverAlt: "",
    coverFocalX: 50,
    coverFocalY: 50,
    gallery: [],
    pageStatus: "Arquivado",
    entriesOpen: false,
    entriesCount: 96,
    entryWindow: "10 a 28 jan 2026 · Brasília",
    drawCompleted: true,
    winnerVerified: true,
    deliveryLogged: true,
    entries: [{ receipt: "#0096", name: "João Ribeiro", city: "Alvorada", received: "28 jan · 11:20", eligible: true }],
    awards: [{ receipt: "#0044", name: "Bruna Lopes", prize: "Dois ingressos · titular" }],
    bannerTitle: "",
    bannerPlacement: "Banner retirado manualmente",
    bannerDestination: "",
    bannerActive: false,
    history: ["Página arquivada · demonstração", "Entrega registrada · demonstração"],
  },
];

const emptyDraft: EditorialDraft = {
  internalName: "",
  title: "",
  slug: "",
  summary: "",
  description: "",
  prizeDescription: "",
  regulation: "",
  program: "",
  startsAt: "",
  endsAt: "",
  winnerCount: 1,
  alternateCount: 0,
  externalRequirements: "",
  privacyNoticeVersion: "2026-12",
  privacyNoticeUrl: "https://radio88.example/privacidade",
  termsUrl: "",
  coverName: "",
  coverSrc: coverDemo,
  coverAlt: "",
  coverFocalX: 50,
  coverFocalY: 50,
  gallery: [],
};

const actionCopy: Record<DemoAction, { title: string; description: string; confirm: string }> = {
  publish: {
    title: "Publicar esta página?",
    description: "A página do sorteio será marcada como publicada nesta demonstração. Isso não abre inscrições nem publica um banner.",
    confirm: "Simular publicação",
  },
  open: {
    title: "Abrir inscrições?",
    description: "As inscrições serão marcadas como abertas apenas neste protótipo. O período e o regulamento exibidos são fictícios.",
    confirm: "Simular abertura",
  },
  close: {
    title: "Encerrar inscrições?",
    description: "As inscrições serão marcadas como encerradas apenas nesta demonstração. A apuração continua sendo uma etapa separada.",
    confirm: "Simular encerramento",
  },
  draw: {
    title: "Executar apuração demonstrativa?",
    description: "O resultado será um exemplo local e não representa seleção, elegibilidade ou apuração de um sorteio real.",
    confirm: "Executar simulação local",
  },
  verify: {
    title: "Confirmar contemplado?",
    description: "A conferência ficará marcada no estado local desta prévia. Nenhum contato será enviado e nenhum dado real será alterado.",
    confirm: "Simular conferência",
  },
  deliver: {
    title: "Registrar entrega?",
    description: "A entrega ficará registrada somente na demonstração local. A operação real exige as permissões e validações atuais.",
    confirm: "Simular entrega",
  },
};

function draftFrom(item: DemoSweepstake): EditorialDraft {
  return {
    internalName: item.internalName,
    title: item.title,
    slug: item.slug,
    summary: item.summary,
    description: item.description,
    prizeDescription: item.prizeDescription,
    regulation: item.regulation,
    program: item.program,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    winnerCount: item.winnerCount,
    alternateCount: item.alternateCount,
    externalRequirements: item.externalRequirements,
    privacyNoticeVersion: item.privacyNoticeVersion,
    privacyNoticeUrl: item.privacyNoticeUrl,
    termsUrl: item.termsUrl,
    coverName: item.coverName,
    coverSrc: item.coverSrc,
    coverAlt: item.coverAlt,
    coverFocalX: item.coverFocalX,
    coverFocalY: item.coverFocalY,
    gallery: item.gallery.map((image) => ({ ...image })),
  };
}

function statusVariant(status: PageStatus): "default" | "secondary" | "outline" {
  if (status === "Publicado") return "default";
  if (status === "Rascunho") return "secondary";
  return "outline";
}

function FieldControl({
  id,
  label,
  value,
  onChange,
  maxLength,
  required = false,
  hint,
  multiline = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  required?: boolean;
  hint?: string;
  multiline?: boolean;
}) {
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {multiline ? (
        <Textarea id={id} value={value} maxLength={maxLength} required={required} onChange={(event) => onChange(event.target.value)} className="min-h-24 resize-y text-base" />
      ) : (
        <Input id={id} value={value} maxLength={maxLength} required={required} onChange={(event) => onChange(event.target.value)} className="min-h-11 text-base" />
      )}
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

export function SweepstakesPreview() {
  const [items, setItems] = useState(initialSweepstakes);
  const [screen, setScreen] = useState<"catalog" | "create" | "workspace">("catalog");
  const [selectedId, setSelectedId] = useState(initialSweepstakes[0].id);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeSection, setActiveSection] = useState<WorkspaceSection>("overview");
  const [draft, setDraft] = useState<EditorialDraft>(emptyDraft);
  const [draftError, setDraftError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<DemoAction | null>(null);
  const [notice, setNotice] = useState("");
  const localImageUrls = useRef<string[]>([]);
  useEffect(() => () => { for (const url of localImageUrls.current) URL.revokeObjectURL(url); }, []);

  const selected = items.find((item) => item.id === selectedId) ?? items[0];
  const visibleItems = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return items.filter((item) =>
      (statusFilter === "all" || item.pageStatus === statusFilter)
      && (!term || `${item.title} ${item.internalName} ${item.program}`.toLocaleLowerCase("pt-BR").includes(term)),
    );
  }, [items, search, statusFilter]);

  function openWorkspace(item: DemoSweepstake, section: WorkspaceSection = "overview") {
    setSelectedId(item.id);
    setDraft(draftFrom(item));
    setActiveSection(section);
    setPreviewOpen(false);
    setNotice("");
    setScreen("workspace");
  }

  function startCreate() {
    setDraft(emptyDraft);
    setDraftError("");
    setPreviewOpen(false);
    setScreen("create");
  }

  function saveEditorial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDraftError("");
    if (!draft.internalName.trim() || !draft.title.trim() || !draft.slug.trim()) {
      setDraftError("Preencha o nome interno, o título e o endereço do sorteio.");
      return;
    }
    if (screen === "create") {
      const id = `demo-novo-${items.length + 1}`;
      const created: DemoSweepstake = {
        ...initialSweepstakes[1],
        id,
        ...draft,
        pageStatus: "Rascunho",
        entriesOpen: false,
        entriesCount: 0,
        drawCompleted: false,
        winnerVerified: false,
        deliveryLogged: false,
        entries: [],
        awards: [],
        bannerTitle: "",
        bannerPlacement: "Sem banner vinculado",
        bannerDestination: "",
        bannerActive: false,
        history: ["Rascunho salvo localmente · demonstração"],
      };
      setItems((current) => [created, ...current]);
      setSelectedId(id);
      setActiveSection("page");
      setNotice("Rascunho salvo apenas nesta prévia. Nenhum serviço foi chamado.");
      setScreen("workspace");
      return;
    }
    setItems((current) => current.map((item) => item.id === selectedId ? { ...item, ...draft, history: [...item.history, "Conteúdo editorial salvo localmente · demonstração"] } : item));
    setNotice("Alterações guardadas somente no estado local desta prévia.");
  }

  function confirmAction() {
    if (!pendingAction) return;
    const labels: Record<DemoAction, string> = {
      publish: "Página publicada · demonstração",
      open: "Inscrições abertas · demonstração",
      close: "Inscrições encerradas · demonstração",
      draw: "Apuração simulada · resultado fictício",
      verify: "Contemplado conferido · demonstração",
      deliver: "Entrega registrada · demonstração",
    };
    setItems((current) => current.map((item) => {
      if (item.id !== selectedId) return item;
      let changes: Partial<DemoSweepstake>;
      switch (pendingAction) {
        case "publish": changes = { pageStatus: "Publicado" }; break;
        case "open": changes = { entriesOpen: true }; break;
        case "close": changes = { entriesOpen: false }; break;
        case "draw": changes = { drawCompleted: true }; break;
        case "verify": changes = { winnerVerified: true }; break;
        case "deliver": changes = { deliveryLogged: true }; break;
      }
      return { ...item, ...changes, history: [...item.history, labels[pendingAction]] };
    }));
    setNotice(`${labels[pendingAction]}. A mudança existe apenas nesta demonstração.`);
    setPendingAction(null);
  }

  function updateDraft<K extends keyof EditorialDraft>(key: K, value: EditorialDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setNotice("");
  }

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[88rem] flex-col gap-5 sm:gap-6">
      <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-primary">Operação / Sorteios</p>
          <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {screen === "catalog" ? "Sorteios" : screen === "create" ? "Novo sorteio" : selected.title}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {screen === "catalog" ? "Páginas editoriais, inscrições e etapas de operação com estados separados." : screen === "create" ? "Monte o conteúdo da página em um rascunho local." : "Visão de operação do sorteio selecionado."}
          </p>
        </div>
        <Badge variant="outline" className="w-fit shrink-0 border-primary/40 text-primary">Demonstração · dados fictícios</Badge>
      </div>

      {notice && <p role="status" className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground">{notice}</p>}

      {screen === "catalog" && (
        <section aria-label="Lista de sorteios" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-3 border-y border-border py-4 sm:flex-row sm:items-end">
            <Field className="min-w-0 flex-1 gap-2">
              <FieldLabel htmlFor="sweepstakes-search">Buscar sorteio</FieldLabel>
              <Input id="sweepstakes-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome, título ou programa" className="min-h-11 text-base" />
            </Field>
            <Field className="w-full gap-2 sm:max-w-56">
              <FieldLabel htmlFor="sweepstakes-status">Página</FieldLabel>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger id="sweepstakes-status" className="min-h-11"><SelectValue placeholder="Todas as páginas" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as páginas</SelectItem>
                  <SelectItem value="Publicado">Publicadas</SelectItem>
                  <SelectItem value="Rascunho">Rascunhos</SelectItem>
                  <SelectItem value="Arquivado">Arquivadas</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Button onClick={startCreate} className="min-h-11 w-full sm:w-auto"><Plus aria-hidden="true" />Novo sorteio</Button>
          </div>
          <p className="text-sm text-muted-foreground">{visibleItems.length} {visibleItems.length === 1 ? "exemplo visível" : "exemplos visíveis"}. Sorteios autenticados são independentes da área de Campanhas legadas.</p>
          {visibleItems.length ? (
            <>
              <div className="hidden min-w-0 md:block">
                <Table aria-label="Sorteios fictícios" className="min-w-[720px]">
                  <TableHeader><TableRow><TableHead>Sorteio</TableHead><TableHead>Página</TableHead><TableHead>Inscrições</TableHead><TableHead>Vigência</TableHead><TableHead><span className="sr-only">Abrir</span></TableHead></TableRow></TableHeader>
                  <TableBody>{visibleItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="max-w-xs"><p className="break-words font-medium text-foreground">{item.title}</p><p className="mt-1 break-words text-xs text-muted-foreground">{item.internalName} · {item.program}</p></TableCell>
                      <TableCell><Badge variant={statusVariant(item.pageStatus)}>{item.pageStatus}</Badge></TableCell>
                      <TableCell>{item.entriesOpen ? "Abertas" : "Encerradas"} · {item.entriesCount.toLocaleString("pt-BR")}</TableCell>
                      <TableCell className="max-w-48 break-words text-muted-foreground">{item.entryWindow}</TableCell>
                      <TableCell><Button variant="outline" size="sm" className="min-h-10" onClick={() => openWorkspace(item)}>Abrir sorteio</Button></TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table>
              </div>
              <ul className="divide-y divide-border md:hidden" aria-label="Sorteios em lista móvel">
                {visibleItems.map((item) => (
                  <li key={item.id} className="flex min-w-0 flex-col gap-3 py-4 first:pt-0">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2 className="break-words font-semibold">{item.title}</h2><p className="mt-1 break-words text-sm text-muted-foreground">{item.internalName}</p></div><Badge variant={statusVariant(item.pageStatus)} className="shrink-0">{item.pageStatus}</Badge></div>
                    <p className="text-sm text-muted-foreground">{item.program} · inscrições {item.entriesOpen ? "abertas" : "encerradas"} · {item.entriesCount.toLocaleString("pt-BR")}</p>
                    <Button variant="outline" className="min-h-11 w-full" onClick={() => openWorkspace(item)}>Abrir sorteio</Button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="border-y border-border py-10 text-center">
              <h2 className="font-semibold">Nenhum sorteio encontrado</h2>
              <p className="mt-2 text-sm text-muted-foreground">Altere a busca ou o filtro de página.</p>
            </div>
          )}
        </section>
      )}

      {screen === "create" && (
        <div className="flex min-w-0 flex-col gap-5">
          <Button variant="ghost" className="min-h-11 w-fit px-0" onClick={() => setScreen("catalog")}><ArrowLeft aria-hidden="true" />Voltar aos sorteios</Button>
          <EditorialForm draft={draft} onChange={updateDraft} onSubmit={saveEditorial} error={draftError} previewOpen={previewOpen} setPreviewOpen={setPreviewOpen} registerLocalPreviewUrl={(url) => localImageUrls.current.push(url)} />
        </div>
      )}

      {screen === "workspace" && selected && (
        <div className="flex min-w-0 flex-col gap-5">
          <Button variant="ghost" className="min-h-11 w-fit px-0" onClick={() => setScreen("catalog")}><ArrowLeft aria-hidden="true" />Voltar aos sorteios</Button>
          <div className="flex min-w-0 flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge variant={statusVariant(selected.pageStatus)}>{selected.pageStatus}</Badge><Badge variant={selected.entriesOpen ? "secondary" : "outline"}>{selected.entriesOpen ? "Inscrições abertas" : "Inscrições encerradas"}</Badge></div><h2 className="mt-2 break-words text-xl font-semibold sm:text-2xl">{selected.title}</h2><p className="mt-1 break-words text-sm text-muted-foreground">{selected.internalName} · {selected.program}</p></div>
          </div>
          <Tabs value={activeSection} onValueChange={(value) => setActiveSection(value as WorkspaceSection)}>
            <TabsList aria-label="Seções do sorteio" className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0">
              <TabsTrigger value="overview" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Visão geral</TabsTrigger>
              <TabsTrigger value="page" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Página</TabsTrigger>
              <TabsTrigger value="entries" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Inscritos</TabsTrigger>
              <TabsTrigger value="draw" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Apuração</TabsTrigger>
              <TabsTrigger value="awards" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Contemplados e entregas</TabsTrigger>
              <TabsTrigger value="history" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Histórico</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="mt-5 flex min-w-0 flex-col gap-6">
              <section aria-label="Estado do sorteio" className="flex min-w-0 flex-col gap-3">
                <h3 className="font-semibold">Publicação e inscrições são etapas separadas</h3>
                <dl className="grid min-w-0 gap-x-8 gap-y-4 border-y border-border py-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div><dt className="text-sm text-muted-foreground">Página pública</dt><dd className="mt-1 font-medium">{selected.pageStatus}</dd></div>
                  <div><dt className="text-sm text-muted-foreground">Inscrições</dt><dd className="mt-1 font-medium">{selected.entriesOpen ? "Abertas" : "Encerradas"} · {selected.entriesCount.toLocaleString("pt-BR")}</dd></div>
                  <div><dt className="text-sm text-muted-foreground">Apuração</dt><dd className="mt-1 font-medium">{selected.drawCompleted ? "Simulada nesta prévia" : "Ainda não realizada"}</dd></div>
                  <div><dt className="text-sm text-muted-foreground">Vigência apresentada</dt><dd className="mt-1 break-words font-medium">{selected.entryWindow}</dd></div>
                  <div><dt className="text-sm text-muted-foreground">Regulamento</dt><dd className="mt-1 font-medium">{selected.regulation ? "Conteúdo editorial preenchido" : "Ainda não preenchido"}</dd></div>
                  <div><dt className="text-sm text-muted-foreground">Conferência e entrega</dt><dd className="mt-1 font-medium">{selected.deliveryLogged ? "Entrega demonstrativa registrada" : "Aguardando operação"}</dd></div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  {selected.pageStatus === "Rascunho" && <Button className="min-h-11" onClick={() => setPendingAction("publish")}>Publicar página</Button>}
                  {selected.pageStatus === "Publicado" && !selected.entriesOpen && <Button className="min-h-11" onClick={() => setPendingAction("open")}>Abrir inscrições</Button>}
                  {selected.entriesOpen && <Button variant="outline" className="min-h-11" onClick={() => setPendingAction("close")}>Encerrar inscrições</Button>}
                  <Button variant="outline" className="min-h-11" onClick={() => setActiveSection("page")}>Editar página</Button>
                </div>
                <p className="max-w-4xl text-sm leading-relaxed text-muted-foreground">Salvar o rascunho não publica a página nem abre inscrições. Publicação, inscrições, apuração e entrega têm confirmações próprias; a API real continua responsável pelas regras e permissões.</p>
              </section>

              <section aria-label="Banner vinculado" className="flex min-w-0 flex-col gap-3 border-t border-border pt-5">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">Banner vinculado</h3><p className="mt-1 text-sm text-muted-foreground">O vínculo informa o destino editorial; a ativação continua manual.</p></div><Badge variant={selected.bannerActive ? "secondary" : "outline"}>{selected.bannerActive ? "Ativo manualmente" : "Sem ativação"}</Badge></div>
                {selected.bannerTitle ? <dl className="grid min-w-0 gap-3 sm:grid-cols-3"><div><dt className="text-xs text-muted-foreground">Peça</dt><dd className="mt-1 break-words font-medium">{selected.bannerTitle}</dd></div><div><dt className="text-xs text-muted-foreground">Posição</dt><dd className="mt-1 break-words font-medium">{selected.bannerPlacement}</dd></div><div><dt className="text-xs text-muted-foreground">Destino</dt><dd className="mt-1 flex min-w-0 items-start gap-1 break-all font-mono text-sm"><ExternalLink aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />{selected.bannerDestination}</dd></div></dl> : <p className="text-sm text-muted-foreground">Nenhum banner associado neste exemplo.</p>}
                <p className="text-xs text-muted-foreground">Datas do sorteio não ativam nem retiram banners automaticamente.</p>
              </section>
            </TabsContent>

            <TabsContent value="page" className="mt-5">
              <EditorialForm draft={draft} onChange={updateDraft} onSubmit={saveEditorial} error={draftError} previewOpen={previewOpen} setPreviewOpen={setPreviewOpen} registerLocalPreviewUrl={(url) => localImageUrls.current.push(url)} />
            </TabsContent>

            <TabsContent value="entries" className="mt-5 flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2"><div><h3 className="text-lg font-semibold">Inscritos</h3><p className="mt-1 text-sm text-muted-foreground">Amostra de recibos fictícios. Contatos não aparecem nesta lista.</p></div><Badge variant="outline">{selected.entriesCount.toLocaleString("pt-BR")} exemplo(s)</Badge></div>
              {selected.entries.length ? <>
                <div className="hidden min-w-0 md:block"><Table aria-label="Inscritos fictícios" className="min-w-[650px]"><TableHeader><TableRow><TableHead>Recibo</TableHead><TableHead>Nome de demonstração</TableHead><TableHead>Cidade</TableHead><TableHead>Recebida</TableHead><TableHead>Elegibilidade</TableHead></TableRow></TableHeader><TableBody>{selected.entries.map((entry) => <TableRow key={entry.receipt}><TableCell className="font-mono">{entry.receipt}</TableCell><TableCell>{entry.name}</TableCell><TableCell>{entry.city}</TableCell><TableCell className="whitespace-nowrap">{entry.received}</TableCell><TableCell><Badge variant={entry.eligible ? "secondary" : "outline"}>{entry.eligible ? "Exemplo elegível" : "Exemplo pendente"}</Badge></TableCell></TableRow>)}</TableBody></Table></div>
                <ul className="divide-y divide-border md:hidden">{selected.entries.map((entry) => <li key={entry.receipt} className="flex flex-col gap-1 py-3 first:pt-0"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{entry.name}</span><Badge variant="outline" className="font-mono">{entry.receipt}</Badge></div><p className="text-sm text-muted-foreground">{entry.city} · {entry.received}</p><p className="text-sm">{entry.eligible ? "Exemplo elegível" : "Exemplo pendente"}</p></li>)}</ul>
              </> : <p className="border-y border-border py-8 text-sm text-muted-foreground">Ainda não há inscrições neste exemplo.</p>}
            </TabsContent>

            <TabsContent value="draw" className="mt-5 flex min-w-0 flex-col gap-5">
              <div><h3 className="text-lg font-semibold">Apuração</h3><p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">A apuração usa inscritos e critérios validados pela operação. Esta prévia não decide elegibilidade nem chama o serviço real.</p></div>
              <dl className="grid gap-4 border-y border-border py-4 sm:grid-cols-3"><div><dt className="text-sm text-muted-foreground">Inscritos no exemplo</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{selected.entriesCount.toLocaleString("pt-BR")}</dd></div><div><dt className="text-sm text-muted-foreground">Apuração</dt><dd className="mt-1 font-medium">{selected.drawCompleted ? "Simulada" : "Pendente"}</dd></div><div><dt className="text-sm text-muted-foreground">Contemplados configurados</dt><dd className="mt-1 font-medium">1 titular · 1 suplente fictícios</dd></div></dl>
              {selected.drawCompleted ? <div role="status" className="flex flex-col gap-2 border-l-2 border-primary pl-4"><p className="font-medium">Resultado desta sessão: Marina Azevedo · recibo #0041</p><p className="text-sm text-muted-foreground">Resultado inventado para demonstrar a tela. Não representa uma apuração verdadeira.</p><Button variant="outline" className="min-h-11 w-fit" onClick={() => setActiveSection("awards")}>Revisar contemplados <ArrowRight aria-hidden="true" /></Button></div> : <Button className="min-h-11 w-fit" onClick={() => setPendingAction("draw")} disabled={!selected.entriesOpen || selected.entriesCount === 0}>Simular apuração</Button>}
            </TabsContent>

            <TabsContent value="awards" className="mt-5 flex min-w-0 flex-col gap-4">
              <div><h3 className="text-lg font-semibold">Contemplados, conferência e entregas</h3><p className="mt-1 text-sm text-muted-foreground">Recibos demonstrativos. A confirmação real mantém suas validações, permissões e histórico.</p></div>
              {selected.awards.length ? <>
                <div className="hidden min-w-0 md:block"><Table aria-label="Contemplados fictícios" className="min-w-[640px]"><TableHeader><TableRow><TableHead>Recibo</TableHead><TableHead>Contemplado de demonstração</TableHead><TableHead>Prêmio</TableHead><TableHead>Conferência</TableHead><TableHead>Entrega</TableHead></TableRow></TableHeader><TableBody>{selected.awards.map((award, index) => <TableRow key={award.receipt}><TableCell className="font-mono">{award.receipt}</TableCell><TableCell>{award.name}</TableCell><TableCell className="max-w-56 break-words">{award.prize}</TableCell><TableCell>{index === 0 && selected.winnerVerified ? <Badge variant="secondary">Conferido · fictício</Badge> : index === 0 ? <Button variant="outline" className="min-h-10" size="sm" onClick={() => setPendingAction("verify")}>Confirmar contemplado</Button> : <span className="text-sm text-muted-foreground">Aguardando vez</span>}</TableCell><TableCell>{index === 0 && selected.deliveryLogged ? <Badge variant="secondary">Entregue · fictício</Badge> : index === 0 && selected.winnerVerified ? <Button className="min-h-10" size="sm" onClick={() => setPendingAction("deliver")}>Registrar entrega</Button> : <span className="text-sm text-muted-foreground">Pendente</span>}</TableCell></TableRow>)}</TableBody></Table></div>
                <ul className="divide-y divide-border md:hidden">{selected.awards.map((award, index) => <li key={award.receipt} className="flex flex-col gap-2 py-4 first:pt-0"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-medium">{award.name}</h4><Badge variant="outline" className="font-mono">{award.receipt}</Badge></div><p className="break-words text-sm text-muted-foreground">{award.prize}</p>{index === 0 && !selected.winnerVerified && <Button variant="outline" className="min-h-11 w-full" onClick={() => setPendingAction("verify")}>Confirmar contemplado</Button>}{index === 0 && selected.winnerVerified && !selected.deliveryLogged && <Button className="min-h-11 w-full" onClick={() => setPendingAction("deliver")}>Registrar entrega</Button>}{index === 0 && selected.deliveryLogged && <Badge variant="secondary" className="w-fit">Entrega fictícia registrada</Badge>}</li>)}</ul>
              </> : <p className="border-y border-border py-8 text-sm text-muted-foreground">Nenhum contemplado neste exemplo. Execute a simulação na seção Apuração.</p>}
              <Separator />
              <p className="text-xs leading-relaxed text-muted-foreground">Não há disparo de contato, alocação ou entrega real nesta tela. Ação demonstrativa não altera sistemas externos.</p>
            </TabsContent>

            <TabsContent value="history" className="mt-5 flex min-w-0 flex-col gap-4">
              <div><h3 className="text-lg font-semibold">Histórico do sorteio</h3><p className="mt-1 text-sm text-muted-foreground">Eventos de exemplo, sem trilha real de auditoria.</p></div>
              <ol className="flex flex-col divide-y divide-border">{selected.history.map((event, index) => <li key={`${event}-${index}`} className="flex flex-col gap-1 py-3 first:pt-0"><span className="font-medium">{event}</span><span className="text-xs text-muted-foreground">Demonstração local · sem operador ou horário real</span></li>)}</ol>
            </TabsContent>
          </Tabs>
        </div>
      )}

      <AlertDialog open={pendingAction !== null} onOpenChange={(open) => { if (!open) setPendingAction(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingAction ? actionCopy[pendingAction].title : "Confirmar ação"}</AlertDialogTitle>
            <AlertDialogDescription>{pendingAction ? actionCopy[pendingAction].description : "Ação demonstrativa."}</AlertDialogDescription>
          </AlertDialogHeader>
          <p className="text-sm font-medium text-destructive">A etapa real pode ser irreversível. Este botão altera somente dados fictícios locais.</p>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancelar</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={(event) => { event.preventDefault(); confirmAction(); }}>{pendingAction ? actionCopy[pendingAction].confirm : "Confirmar"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EditorialForm({
  draft,
  onChange,
  onSubmit,
  error,
  previewOpen,
  setPreviewOpen,
  registerLocalPreviewUrl,
}: {
  draft: EditorialDraft;
  onChange: <K extends keyof EditorialDraft>(key: K, value: EditorialDraft[K]) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  error: string;
  previewOpen: boolean;
  setPreviewOpen: (open: boolean) => void;
  registerLocalPreviewUrl: (url: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">Conteúdo editorial</h3><p className="mt-1 text-sm text-muted-foreground">Texto estruturado, sem editor do Feed. Salvar cria ou atualiza somente um rascunho local.</p></div><Button variant="outline" className="min-h-11" onClick={() => setPreviewOpen(!previewOpen)}>{previewOpen ? "Fechar prévia" : "Prévia local"}</Button></div>
      <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-5">
        <FieldSet className="grid min-w-0 gap-4 border-0 p-0 md:grid-cols-2">
          <legend className="md:col-span-2 text-base font-semibold">Conteúdo editorial</legend>
          <FieldGroup className="gap-4">
            <FieldControl id="sweep-internal-name" label="Nome interno" value={draft.internalName} onChange={(value) => onChange("internalName", value)} maxLength={160} required hint="Identificação usada na operação editorial." />
            <FieldControl id="sweep-title" label="Título público" value={draft.title} onChange={(value) => onChange("title", value)} maxLength={160} required />
            <FieldControl id="sweep-slug" label="Endereço da página" value={draft.slug} onChange={(value) => onChange("slug", value)} maxLength={100} required hint="Exemplo: premio-de-demonstracao" />
            <Field className="gap-2"><FieldLabel htmlFor="sweep-program">Programa vinculado</FieldLabel><Select value={draft.program || "none"} onValueChange={(value) => onChange("program", value === "none" ? "" : value)}><SelectTrigger id="sweep-program" className="min-h-11"><SelectValue placeholder="Selecione um programa" /></SelectTrigger><SelectContent><SelectItem value="none">Sem programa</SelectItem><SelectItem value="Bom Dia 88">Bom Dia 88</SelectItem><SelectItem value="Tarde 88">Tarde 88</SelectItem><SelectItem value="Fim de Semana 88">Fim de Semana 88</SelectItem></SelectContent></Select></Field>
          </FieldGroup>
          <FieldGroup className="gap-4">
            <FieldControl id="sweep-summary" label="Resumo" value={draft.summary} onChange={(value) => onChange("summary", value)} maxLength={500} multiline />
            <FieldControl id="sweep-description" label="Descrição" value={draft.description} onChange={(value) => onChange("description", value)} maxLength={12000} multiline hint="Detalhes editoriais exibidos na página do sorteio." />
            <FieldControl id="sweep-prize" label="Apresentação do prêmio" value={draft.prizeDescription} onChange={(value) => onChange("prizeDescription", value)} maxLength={4000} multiline />
            <FieldControl id="sweep-regulation" label="Regulamento" value={draft.regulation} onChange={(value) => onChange("regulation", value)} maxLength={12000} multiline />
          </FieldGroup>
        </FieldSet>
        <FieldSet className="grid min-w-0 gap-4 border-0 border-t border-border p-0 pt-5 sm:grid-cols-2">
          <legend className="text-base font-semibold">Inscrições e contemplados</legend>
          <Field className="gap-2"><FieldLabel htmlFor="sweep-starts-at">Início das inscrições · Brasília</FieldLabel><Input id="sweep-starts-at" type="datetime-local" value={draft.startsAt} onChange={(event) => onChange("startsAt", event.target.value)} className="min-h-11 text-base" /></Field>
          <Field className="gap-2"><FieldLabel htmlFor="sweep-ends-at">Fim das inscrições · Brasília</FieldLabel><Input id="sweep-ends-at" type="datetime-local" value={draft.endsAt} onChange={(event) => onChange("endsAt", event.target.value)} className="min-h-11 text-base" /></Field>
          <Field className="gap-2"><FieldLabel htmlFor="sweep-winner-count">Contemplados</FieldLabel><Input id="sweep-winner-count" type="number" min={1} max={100} value={draft.winnerCount} onChange={(event) => onChange("winnerCount", Number(event.target.value))} className="min-h-11 text-base" /></Field>
          <Field className="gap-2"><FieldLabel htmlFor="sweep-alternate-count">Suplentes · total</FieldLabel><Input id="sweep-alternate-count" type="number" min={0} max={100} value={draft.alternateCount} onChange={(event) => onChange("alternateCount", Number(event.target.value))} className="min-h-11 text-base" /></Field>
          <Field className="gap-2 sm:col-span-2"><FieldLabel htmlFor="sweep-external-requirements">Condições externas de participação</FieldLabel><Textarea id="sweep-external-requirements" value={draft.externalRequirements} onChange={(event) => onChange("externalRequirements", event.target.value)} maxLength={2000} className="min-h-20 text-base" /></Field>
          <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2">Salvar mantém um rascunho. Período, regulamento e quantidade ficam sujeitos às regras de congelamento após a primeira inscrição.</p>
        </FieldSet>
        <FieldSet className="grid min-w-0 gap-4 border-0 border-t border-border p-0 pt-5 sm:grid-cols-2">
          <legend className="text-base font-semibold">Capa e galeria</legend>
          <div className="flex min-w-0 flex-col gap-3 sm:row-span-2">
            <img src={draft.coverSrc || coverDemo} alt={draft.coverAlt || "Prévia ilustrativa da capa"} className="aspect-video w-full rounded-md border border-border object-cover" style={{ objectPosition: `${draft.coverFocalX}% ${draft.coverFocalY}%` }} />
            <p className="break-words text-sm font-medium">{draft.coverName || "Prévia ilustrativa · escolha uma capa"}</p>
            {!draft.coverName && <p className="text-xs text-muted-foreground">Imagem de referência da demonstração; ainda não faz parte do rascunho.</p>}
          </div>
          <Field className="gap-2"><FieldLabel htmlFor="sweep-cover-upload">Selecionar capa</FieldLabel><Input id="sweep-cover-upload" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => { const file = event.target.files?.[0]; if (file) { const url = URL.createObjectURL(file); registerLocalPreviewUrl(url); onChange("coverName", file.name); onChange("coverSrc", url); } }} className="min-h-11 text-sm" /><FieldDescription>A prévia usa fotos locais. Esta POC não envia arquivo; no editor de produção o fluxo continua integrado ao R2.</FieldDescription></Field>
          <FieldControl id="sweep-cover-alt" label="Texto alternativo da capa" value={draft.coverAlt} onChange={(value) => onChange("coverAlt", value)} maxLength={220} hint="Descreva a informação visual relevante." />
          <div className="grid grid-cols-2 gap-3 sm:col-span-2"><Field className="gap-2"><FieldLabel htmlFor="sweep-focus-x">Ponto focal horizontal (%)</FieldLabel><Input id="sweep-focus-x" type="number" min={0} max={100} value={draft.coverFocalX} onChange={(event) => onChange("coverFocalX", Number(event.target.value))} className="min-h-11 text-base" /></Field><Field className="gap-2"><FieldLabel htmlFor="sweep-focus-y">Ponto focal vertical (%)</FieldLabel><Input id="sweep-focus-y" type="number" min={0} max={100} value={draft.coverFocalY} onChange={(event) => onChange("coverFocalY", Number(event.target.value))} className="min-h-11 text-base" /></Field></div>
          <div className="flex min-w-0 flex-col gap-3 sm:col-span-2">
            <Field className="gap-2"><FieldLabel htmlFor="sweep-gallery-upload">Adicionar imagens à galeria</FieldLabel><Input id="sweep-gallery-upload" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" disabled={draft.gallery.length >= 6} onChange={(event) => { const files = Array.from(event.target.files ?? []); const remaining = Math.max(0, 6 - draft.gallery.length); if (files.length && remaining) { const additions = files.slice(0, remaining).map((file) => { const url = URL.createObjectURL(file); registerLocalPreviewUrl(url); return { name: file.name, alt: "", focalX: 50, focalY: 50, src: url }; }); onChange("gallery", [...draft.gallery, ...additions]); } event.target.value = ""; }} className="min-h-11 text-sm" /><FieldDescription>Até seis imagens. {draft.gallery.length} imagem(ns) fictícia(s) nesta edição. Nenhum arquivo é enviado nesta prévia.</FieldDescription></Field>
            {draft.gallery.length === 0 && <div className="grid max-w-sm gap-2"><img src={galleryDemo} alt="Exemplo visual de uma imagem da galeria" className="aspect-video w-full rounded-md border border-dashed border-border object-cover" /><p className="text-xs text-muted-foreground">Imagem ilustrativa da galeria · ainda não anexada</p></div>}
            {draft.gallery.map((image, index) => <div key={`${image.name}-${index}`} className="grid min-w-0 gap-3 border-b border-border py-4 sm:grid-cols-[minmax(160px,240px)_minmax(0,1fr)]">
              <div className="flex min-w-0 flex-col gap-2"><img src={image.src} alt={image.alt || `Prévia da imagem ${index + 1}`} className="aspect-video w-full rounded-md object-cover" style={{ objectPosition: `${image.focalX}% ${image.focalY}%` }} /><span className="break-words text-sm font-medium">{image.name}</span></div>
              <div className="flex min-w-0 flex-col gap-3"><FieldControl id={`sweep-gallery-${index}-alt`} label={`Texto alternativo da imagem ${index + 1}`} value={image.alt} onChange={(value) => onChange("gallery", draft.gallery.map((entry, position) => position === index ? { ...entry, alt: value } : entry))} maxLength={220} hint="Descreva a informação visual relevante." /><div className="grid grid-cols-2 gap-3"><Field className="gap-2"><FieldLabel htmlFor={`sweep-gallery-${index}-x`}>Ponto focal horizontal (%)</FieldLabel><Input id={`sweep-gallery-${index}-x`} type="number" min={0} max={100} value={image.focalX} onChange={(event) => onChange("gallery", draft.gallery.map((entry, position) => position === index ? { ...entry, focalX: Number(event.target.value) } : entry))} /></Field><Field className="gap-2"><FieldLabel htmlFor={`sweep-gallery-${index}-y`}>Ponto focal vertical (%)</FieldLabel><Input id={`sweep-gallery-${index}-y`} type="number" min={0} max={100} value={image.focalY} onChange={(event) => onChange("gallery", draft.gallery.map((entry, position) => position === index ? { ...entry, focalY: Number(event.target.value) } : entry))} /></Field></div><Button type="button" variant="ghost" className="w-fit" onClick={() => onChange("gallery", draft.gallery.filter((_, position) => position !== index))}>Remover imagem {index + 1}</Button></div>
            </div>)}
          </div>
        </FieldSet>
        <FieldSet className="grid min-w-0 gap-4 border-0 border-t border-border p-0 pt-5 sm:grid-cols-2">
          <legend className="text-base font-semibold">Privacidade e termos</legend>
          <FieldControl id="sweep-privacy-version" label="Versão do aviso de privacidade" value={draft.privacyNoticeVersion} onChange={(value) => onChange("privacyNoticeVersion", value)} maxLength={30} required />
          <FieldControl id="sweep-privacy-url" label="URL do aviso de privacidade" value={draft.privacyNoticeUrl} onChange={(value) => onChange("privacyNoticeUrl", value)} maxLength={2048} required />
          <FieldControl id="sweep-terms-url" label="URL dos termos · opcional" value={draft.termsUrl} onChange={(value) => onChange("termsUrl", value)} maxLength={2048} />
          <p className="text-sm leading-relaxed text-muted-foreground sm:col-span-2">Banners institucionais são geridos separadamente e ativados manualmente. Datas do sorteio não ativam nem retiram banners automaticamente.</p>
        </FieldSet>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center"><Button type="submit" className="min-h-11 w-full sm:w-auto">Salvar rascunho</Button><span className="text-sm text-muted-foreground">Não publica a página nem abre inscrições.</span></div>
      </form>
      {previewOpen && <article aria-label="Prévia editorial local" className="flex min-w-0 flex-col gap-4 border-y border-border py-5"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Prévia local · não publicada</p>{draft.coverSrc && <img src={draft.coverSrc} alt={draft.coverAlt || "Imagem ilustrativa do sorteio"} className="aspect-video max-h-96 w-full rounded-md object-cover" style={{ objectPosition: `${draft.coverFocalX}% ${draft.coverFocalY}%` }} />}{draft.gallery.length > 0 && <div className="grid gap-3 sm:grid-cols-3">{draft.gallery.map((image) => <img key={`${image.name}-${image.src}`} src={image.src} alt={image.alt} className="aspect-video w-full rounded-md object-cover" style={{ objectPosition: `${image.focalX}% ${image.focalY}%` }} />)}</div>}<h4 className="break-words text-xl font-semibold">{draft.title || "Título do sorteio"}</h4><p className="max-w-3xl whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{draft.summary || "O resumo editorial aparecerá aqui."}</p>{([['Descrição', draft.description], ['Prêmio', draft.prizeDescription], ['Regulamento', draft.regulation], ['Condições externas', draft.externalRequirements]] as const).map(([label, text]) => <p key={label} className="whitespace-pre-wrap break-words text-sm"><span className="font-medium">{label}:</span> {text || "Não informado"}</p>)}</article>}
    </div>
  );
}
