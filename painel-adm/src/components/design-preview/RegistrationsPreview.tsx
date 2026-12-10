import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import {
  Field,
  FieldLabel,
} from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/shadcn/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/shadcn/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/shadcn/table";

type AccountStatus = "Verificada" | "Perfil legado sem conta";
type ListenerOrigin = "Site" | "Aplicativo" | "Base legada";
type ListenerRecord = {
  id: string;
  name: string;
  city: string;
  neighborhood: string;
  origin: ListenerOrigin;
  account: AccountStatus;
  created: string;
};
type LegacySubmission = {
  id: string;
  campaignId: string;
  campaign: string;
  nameAnswer: string;
  cityAnswer: string;
  receivedAt: string;
  status: "Recebida" | "Em conferência" | "Encerrada";
  answers: Array<[string, string]>;
  linkage: "Sem vínculo confirmado" | "Registro histórico sem conta";
};

const listenerRecords: ListenerRecord[] = [
  { id: "OUV-031", name: "Marina Azevedo", city: "Cachoeirinha", neighborhood: "Vila Nova", origin: "Site", account: "Verificada", created: "08 dez 2026" },
  { id: "OUV-028", name: "Paulo Siqueira", city: "Canoas", neighborhood: "Centro", origin: "Aplicativo", account: "Verificada", created: "06 dez 2026" },
  { id: "OUV-014", name: "Marina Azevedo", city: "Gravataí", neighborhood: "Parque dos Anjos", origin: "Base legada", account: "Perfil legado sem conta", created: "14 ago 2023" },
];

const legacySubmissions: LegacySubmission[] = [
  {
    id: "SUB-104",
    campaignId: "campanha-musica-2026",
    campaign: "Semana da Música · formulário legado",
    nameAnswer: "Marina Azevedo",
    cityAnswer: "Novo Hamburgo",
    receivedAt: "08 dez 2026 · 09:18",
    status: "Recebida",
    answers: [["Nome informado", "Marina Azevedo"], ["Cidade informada", "Novo Hamburgo"], ["Canção escolhida", "Exemplo de resposta fictícia"]],
    linkage: "Sem vínculo confirmado",
  },
  {
    id: "SUB-103",
    campaignId: "campanha-inverno-2026",
    campaign: "Inverno na 88 · formulário legado",
    nameAnswer: "Rafaela Nunes",
    cityAnswer: "Alvorada",
    receivedAt: "07 dez 2026 · 16:42",
    status: "Em conferência",
    answers: [["Nome informado", "Rafaela Nunes"], ["Cidade informada", "Alvorada"], ["História enviada", "Resposta fictícia para a prévia."]],
    linkage: "Registro histórico sem conta",
  },
  {
    id: "SUB-096",
    campaignId: "campanha-verao-2026",
    campaign: "Verão na cidade · formulário legado",
    nameAnswer: "Inscrição sem perfil vinculado",
    cityAnswer: "Esteio",
    receivedAt: "26 jan 2026 · 11:20",
    status: "Encerrada",
    answers: [["Identificação pública", "Inscrição de demonstração"], ["Cidade informada", "Esteio"]],
    linkage: "Sem vínculo confirmado",
  },
];

function accountVariant(status: AccountStatus): "default" | "secondary" {
  return status === "Verificada" ? "default" : "secondary";
}

function submissionVariant(status: LegacySubmission["status"]): "default" | "secondary" | "outline" {
  if (status === "Recebida") return "default";
  if (status === "Em conferência") return "secondary";
  return "outline";
}

export function RegistrationsPreview() {
  const [section, setSection] = useState<"listeners" | "forms">("listeners");
  const [listenerQuery, setListenerQuery] = useState("");
  const [listenerOrigin, setListenerOrigin] = useState("all");
  const [accountStatus, setAccountStatus] = useState("all");
  const [formQuery, setFormQuery] = useState("");
  const [campaign, setCampaign] = useState("all");
  const [selectedListener, setSelectedListener] = useState<ListenerRecord | null>(null);
  const [selectedSubmission, setSelectedSubmission] = useState<LegacySubmission | null>(null);

  const visibleListeners = useMemo(() => {
    const term = listenerQuery.trim().toLocaleLowerCase("pt-BR");
    return listenerRecords.filter((item) =>
      (listenerOrigin === "all" || item.origin === listenerOrigin)
      && (accountStatus === "all" || item.account === accountStatus)
      && (!term || `${item.name} ${item.city} ${item.neighborhood} ${item.id}`.toLocaleLowerCase("pt-BR").includes(term)),
    );
  }, [accountStatus, listenerOrigin, listenerQuery]);

  const visibleSubmissions = useMemo(() => {
    const term = formQuery.trim().toLocaleLowerCase("pt-BR");
    return legacySubmissions.filter((item) =>
      (campaign === "all" || item.campaignId === campaign)
      && (!term || `${item.id} ${item.campaign} ${item.nameAnswer} ${item.cityAnswer}`.toLocaleLowerCase("pt-BR").includes(term)),
    );
  }, [campaign, formQuery]);

  function closeSheet(open: boolean) {
    if (open) return;
    setSelectedListener(null);
    setSelectedSubmission(null);
  }

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[88rem] flex-col gap-5 sm:gap-6">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0"><p className="text-sm font-medium text-primary">Relacionamento / Cadastros</p><h1 className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl">Cadastros</h1><p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">Perfis de ouvintes e submissões de formulários legados ficam em consultas próprias.</p></div>
        <Badge variant="outline" className="w-fit shrink-0 border-primary/40 text-primary">Demonstração · dados fictícios</Badge>
      </div>

      <Tabs value={section} onValueChange={(value) => setSection(value as "listeners" | "forms")}>
        <TabsList aria-label="Áreas de cadastros" className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0">
          <TabsTrigger value="listeners" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Ouvintes</TabsTrigger>
          <TabsTrigger value="forms" className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Formulários legados</TabsTrigger>
        </TabsList>

        <TabsContent value="listeners" className="mt-5 flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div><h2 className="text-lg font-semibold">Perfis de ouvintes</h2><p className="mt-1 text-sm text-muted-foreground">Contas verificadas e perfis antigos sem conta mantêm seus próprios registros.</p></div>
            <p className="text-sm text-muted-foreground">{visibleListeners.length} {visibleListeners.length === 1 ? "perfil neste exemplo" : "perfis neste exemplo"}</p>
          </div>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field className="gap-2"><FieldLabel htmlFor="listener-search-demo">Buscar ouvinte</FieldLabel><Input id="listener-search-demo" type="search" value={listenerQuery} onChange={(event) => setListenerQuery(event.target.value)} placeholder="Nome, cidade ou código" className="min-h-11 text-base" /></Field>
            <Field className="gap-2"><FieldLabel htmlFor="listener-origin-demo">Origem do perfil</FieldLabel><Select value={listenerOrigin} onValueChange={setListenerOrigin}><SelectTrigger id="listener-origin-demo" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todas as origens</SelectItem><SelectItem value="Site">Site</SelectItem><SelectItem value="Aplicativo">Aplicativo</SelectItem><SelectItem value="Base legada">Base legada</SelectItem></SelectContent></Select></Field>
            <Field className="gap-2"><FieldLabel htmlFor="listener-account-demo">Tipo de registro</FieldLabel><Select value={accountStatus} onValueChange={setAccountStatus}><SelectTrigger id="listener-account-demo" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos os perfis</SelectItem><SelectItem value="Verificada">Conta verificada</SelectItem><SelectItem value="Perfil legado sem conta">Perfil legado sem conta</SelectItem></SelectContent></Select></Field>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">Submissões de campanhas e participações anônimas não são convertidas em perfis. A permissão de leitura de contato é independente e fica fora desta prévia.</p>
          {visibleListeners.length ? <>
            <div className="hidden min-w-0 md:block"><Table aria-label="Perfis de ouvintes fictícios" className="min-w-[720px]"><TableHeader><TableRow><TableHead>Ouvinte</TableHead><TableHead>Localidade</TableHead><TableHead>Origem</TableHead><TableHead>Conta</TableHead><TableHead>Cadastro</TableHead><TableHead><span className="sr-only">Detalhes</span></TableHead></TableRow></TableHeader><TableBody>{visibleListeners.map((item) => <TableRow key={item.id}><TableCell><p className="font-medium">{item.name}</p><p className="mt-1 font-mono text-xs text-muted-foreground">{item.id}</p></TableCell><TableCell className="max-w-48 break-words">{item.city} · {item.neighborhood}</TableCell><TableCell>{item.origin}</TableCell><TableCell><Badge variant={accountVariant(item.account)}>{item.account}</Badge></TableCell><TableCell className="whitespace-nowrap">{item.created}</TableCell><TableCell><Button variant="outline" className="min-h-10" size="sm" onClick={() => setSelectedListener(item)}>Ver perfil</Button></TableCell></TableRow>)}</TableBody></Table></div>
            <ul aria-label="Perfis de ouvintes em lista móvel" className="divide-y divide-border md:hidden">{visibleListeners.map((item) => <li key={item.id} className="flex min-w-0 flex-col gap-2 py-4 first:pt-0"><div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-medium">{item.name}</h3><p className="mt-1 font-mono text-xs text-muted-foreground">{item.id}</p></div><Badge variant={accountVariant(item.account)} className="shrink-0">{item.account}</Badge></div><p className="break-words text-sm text-muted-foreground">{item.city} · {item.neighborhood} · {item.origin}</p><p className="text-xs text-muted-foreground">Cadastro: {item.created}</p><Button variant="outline" className="min-h-11 w-full" onClick={() => setSelectedListener(item)}>Ver perfil</Button></li>)}</ul>
          </> : <p className="border-y border-border py-8 text-center text-sm text-muted-foreground">Nenhum perfil encontrado. Ajuste ou limpe os filtros.</p>}
        </TabsContent>

        <TabsContent value="forms" className="mt-5 flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div><h2 className="text-lg font-semibold">Submissões de formulários legados</h2><p className="mt-1 max-w-3xl text-sm text-muted-foreground">Histórico de campanhas consultado pelo registro da submissão, sem deduplicação por nome.</p></div>
            <p className="text-sm text-muted-foreground">{visibleSubmissions.length} {visibleSubmissions.length === 1 ? "submissão neste exemplo" : "submissões neste exemplo"}</p>
          </div>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field className="gap-2"><FieldLabel htmlFor="legacy-search-demo">Buscar submissão</FieldLabel><Input id="legacy-search-demo" type="search" value={formQuery} onChange={(event) => setFormQuery(event.target.value)} placeholder="Nome informado, campanha ou código" className="min-h-11 text-base" /></Field>
            <Field className="gap-2"><FieldLabel htmlFor="legacy-campaign-demo">Campanha histórica</FieldLabel><Select value={campaign} onValueChange={setCampaign}><SelectTrigger id="legacy-campaign-demo" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todas as campanhas</SelectItem><SelectItem value="campanha-musica-2026">Semana da Música</SelectItem><SelectItem value="campanha-inverno-2026">Inverno na 88</SelectItem><SelectItem value="campanha-verao-2026">Verão na cidade</SelectItem></SelectContent></Select></Field>
          </div>
          <div className="flex flex-col gap-2 border-y border-border py-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-muted-foreground">Exportações reais seguem a permissão específica da tela.</p><div className="flex flex-col gap-2 min-[360px]:flex-row"><Button variant="outline" className="min-h-11" disabled title="Disponível somente na tela operacional autorizada">Exportar CSV</Button><Button variant="outline" className="min-h-11" disabled title="Disponível somente na tela operacional autorizada">Exportar XLSX</Button></div></div>
          {visibleSubmissions.length ? <>
            <div className="hidden min-w-0 md:block"><Table aria-label="Formulários legados fictícios" className="min-w-[720px]"><TableHeader><TableRow><TableHead>Submissão</TableHead><TableHead>Campanha</TableHead><TableHead>Data recebida</TableHead><TableHead>Situação</TableHead><TableHead>Relação com perfil</TableHead><TableHead><span className="sr-only">Detalhes</span></TableHead></TableRow></TableHeader><TableBody>{visibleSubmissions.map((item) => <TableRow key={item.id}><TableCell><p className="font-medium">{item.nameAnswer}</p><p className="mt-1 font-mono text-xs text-muted-foreground">{item.id}</p></TableCell><TableCell className="max-w-56 break-words">{item.campaign}</TableCell><TableCell className="whitespace-nowrap">{item.receivedAt}</TableCell><TableCell><Badge variant={submissionVariant(item.status)}>{item.status}</Badge></TableCell><TableCell className="max-w-48 break-words text-sm text-muted-foreground">{item.linkage}</TableCell><TableCell><Button variant="outline" className="min-h-10" size="sm" onClick={() => setSelectedSubmission(item)}>Ver submissão</Button></TableCell></TableRow>)}</TableBody></Table></div>
            <ul aria-label="Formulários legados em lista móvel" className="divide-y divide-border md:hidden">{visibleSubmissions.map((item) => <li key={item.id} className="flex min-w-0 flex-col gap-2 py-4 first:pt-0"><div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-medium">{item.nameAnswer}</h3><p className="mt-1 font-mono text-xs text-muted-foreground">{item.id}</p></div><Badge variant={submissionVariant(item.status)} className="shrink-0">{item.status}</Badge></div><p className="break-words text-sm text-muted-foreground">{item.campaign}</p><p className="text-xs text-muted-foreground">{item.receivedAt} · {item.linkage}</p><Button variant="outline" className="min-h-11 w-full" onClick={() => setSelectedSubmission(item)}>Ver submissão</Button></li>)}</ul>
          </> : <p className="border-y border-border py-8 text-center text-sm text-muted-foreground">Nenhuma submissão encontrada. Ajuste os filtros.</p>}
          <p className="max-w-4xl text-xs leading-relaxed text-muted-foreground">Uma submissão é um registro da campanha. Mesmo que o nome coincida com um ouvinte, não há vínculo sem uma relação persistida pela aplicação.</p>
        </TabsContent>
      </Tabs>

      <Sheet open={selectedListener !== null || selectedSubmission !== null} onOpenChange={closeSheet}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          {selectedListener && <>
            <SheetHeader><SheetTitle>Perfil de ouvinte</SheetTitle><SheetDescription>Registro fictício {selectedListener.id}. O perfil não absorve submissões de campanhas.</SheetDescription></SheetHeader>
            <div className="mt-6 flex flex-col gap-5">
              <div><p className="text-xs text-muted-foreground">Nome do perfil</p><p className="mt-1 break-words text-lg font-semibold">{selectedListener.name}</p></div>
              <dl className="grid gap-4 border-y border-border py-4 sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Conta</dt><dd className="mt-1"><Badge variant={accountVariant(selectedListener.account)}>{selectedListener.account}</Badge></dd></div><div><dt className="text-xs text-muted-foreground">Origem</dt><dd className="mt-1 font-medium">{selectedListener.origin}</dd></div><div><dt className="text-xs text-muted-foreground">Localidade</dt><dd className="mt-1 break-words font-medium">{selectedListener.city} · {selectedListener.neighborhood}</dd></div><div><dt className="text-xs text-muted-foreground">Cadastro</dt><dd className="mt-1 font-medium">{selectedListener.created}</dd></div></dl>
              <section><h3 className="font-semibold">Histórico e identidade</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Votos e mensagens permanecem no contexto de enquetes e não identificam contribuições anônimas. Inscrições em campanhas só aparecem quando houver vínculo persistido.</p></section>
            </div>
          </>}
          {selectedSubmission && <>
            <SheetHeader><SheetTitle>Detalhe da submissão</SheetTitle><SheetDescription>Registro histórico fictício {selectedSubmission.id}; identidade independente de perfis de ouvintes.</SheetDescription></SheetHeader>
            <div className="mt-6 flex flex-col gap-5">
              <div><p className="text-xs text-muted-foreground">Campanha de origem</p><p className="mt-1 break-words font-semibold">{selectedSubmission.campaign}</p><p className="mt-1 font-mono text-xs text-muted-foreground">{selectedSubmission.id}</p></div>
              <dl className="grid gap-4 border-y border-border py-4 sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Situação</dt><dd className="mt-1"><Badge variant={submissionVariant(selectedSubmission.status)}>{selectedSubmission.status}</Badge></dd></div><div><dt className="text-xs text-muted-foreground">Recebida</dt><dd className="mt-1 font-medium">{selectedSubmission.receivedAt}</dd></div><div><dt className="text-xs text-muted-foreground">Cidade informada</dt><dd className="mt-1 font-medium">{selectedSubmission.cityAnswer}</dd></div><div><dt className="text-xs text-muted-foreground">Relação com perfil</dt><dd className="mt-1 break-words font-medium">{selectedSubmission.linkage}</dd></div></dl>
              <section className="flex flex-col gap-3"><h3 className="font-semibold">Respostas do formulário</h3><dl className="flex flex-col divide-y divide-border">{selectedSubmission.answers.map(([label, value]) => <div key={label} className="py-3 first:pt-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-sm">{value}</dd></div>)}</dl></section>
              <p className="rounded-md border border-border bg-muted/40 p-3 text-sm leading-relaxed">Nome igual ao de um perfil não cria vínculo. Este formulário continua consultado pelo ID da submissão.</p>
            </div>
          </>}
        </SheetContent>
      </Sheet>
    </div>
  );
}
