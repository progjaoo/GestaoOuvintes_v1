import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CalendarRange,
  Check,
  Edit3,
  FileText,
  Filter,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trophy,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  canCreateCampaign,
  canDrawSweepstake,
  canPublishCampaign,
  canUpdateCampaign,
  hasPermission,
} from "@/services/permissions";
import { api, ApiError } from "@/services/api";
import { dateInputToIso, formatDateTime } from "@/lib/formatters";
import type {
  Campaign,
  CampaignFilters,
  CampaignInput,
  CampaignSortBy,
  CampaignStatus,
  SortDirection,
} from "@/types/api";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { CampaignFormDialog } from "@/components/campaigns/CampaignFormDialog";
import { PromotionDrawDialog } from "@/components/campaigns/PromotionDrawDialog";
import { PromotionEntriesDialog } from "@/components/campaigns/PromotionEntriesDialog";
import { PromotionRulesDialog } from "@/components/campaigns/PromotionRulesDialog";
import { PromotionPrizesDialog } from "@/components/prizes/PromotionPrizesDialog";
import { canReadPrizes } from "@/components/prizes/prize-utils";
import { usePageTitle } from "@/hooks/usePageTitle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/shadcn/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/shadcn/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/shadcn/empty";
import {
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/shadcn/input-group";
import { Skeleton } from "@/components/ui/shadcn/skeleton";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/shadcn/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/shadcn/table";
import { Toggle } from "@/components/ui/shadcn/toggle";

const statusPresentation: Record<
  CampaignStatus,
  { label: string; variant: "default" | "secondary" | "outline" }
> = {
  draft: { label: "Rascunho", variant: "secondary" },
  active: { label: "Ativa", variant: "default" },
  paused: { label: "Pausada", variant: "outline" },
  closed: { label: "Encerrada", variant: "secondary" },
};

const INSTITUTIONAL_MODAL_PLACEMENT = "institutional_modal";

interface CampaignFilterForm {
  q: string;
  status: "" | CampaignStatus;
  startDate: string;
  endDate: string;
  activeToday: boolean;
  sortBy: CampaignSortBy;
  sortDirection: SortDirection;
}
const emptyCampaignFilters: CampaignFilterForm = {
  q: "",
  status: "",
  startDate: "",
  endDate: "",
  activeToday: false,
  sortBy: "createdAt",
  sortDirection: "desc",
};

function toCampaignApiFilters(filters: CampaignFilterForm): CampaignFilters {
  return {
    q: filters.q.trim() || undefined,
    status: filters.status || undefined,
    startDate: dateInputToIso(filters.startDate),
    endDate: dateInputToIso(filters.endDate, true),
    activeToday: filters.activeToday || undefined,
    sortBy: filters.sortBy,
    sortDirection: filters.sortDirection,
  };
}

function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const presentation = statusPresentation[status];
  return <Badge variant={presentation.variant}>{presentation.label}</Badge>;
}

function campaignTypeLabel(type: Campaign["type"]) {
  if (type === "sweepstake") return "Sorteio legado";
  if (type === "engagement") return "Engajamento";
  return "Cadastro de ouvintes";
}

interface CampaignActionsProps {
  campaign: Campaign;
  published: boolean;
  canReadAwards: boolean;
  canReadApuration: boolean;
  canReadEntries: boolean;
  canUpdate: boolean;
  canPublish: boolean;
  canDraw: boolean;
  publishing: boolean;
  onEntries: () => void;
  onPrizes: () => void;
  onApuration: () => void;
  onRules: () => void;
  onEdit: () => void;
  onPublish: () => void;
  onDraw: () => void;
}

function CampaignActions({
  campaign,
  published,
  canReadAwards,
  canReadApuration,
  canReadEntries,
  canUpdate,
  canPublish,
  canDraw,
  publishing,
  onEntries,
  onPrizes,
  onApuration,
  onRules,
  onEdit,
  onPublish,
  onDraw,
}: CampaignActionsProps) {
  const hasMenuActions =
    (canReadAwards && campaign.type === "sweepstake")
    || (canReadApuration && campaign.type === "sweepstake")
    || canUpdate
    || canPublish
    || (campaign.type === "sweepstake" && canDraw);

  if (!canReadEntries && !hasMenuActions) {
    return <span className="text-sm text-muted-foreground">Sem ações disponíveis</span>;
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      {canReadEntries && (
        <Button variant="outline" size="sm" onClick={onEntries}>
          <Users aria-hidden="true" />
          Inscritos
        </Button>
      )}
      {hasMenuActions && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              aria-label={"Ações da campanha " + campaign.name}
            >
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuLabel className="max-w-64 truncate">{campaign.name}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {canUpdate && (
                <DropdownMenuItem onSelect={onEdit}>
                  <Edit3 aria-hidden="true" />
                  Editar campanha
                </DropdownMenuItem>
              )}
              {canUpdate && (
                <DropdownMenuItem onSelect={onRules}>
                  <FileText aria-hidden="true" />
                  Regulamento
                </DropdownMenuItem>
              )}
              {canReadAwards && campaign.type === "sweepstake" && (
                <DropdownMenuItem onSelect={onPrizes}>
                  <Trophy aria-hidden="true" />
                  Prêmios e entregas
                </DropdownMenuItem>
              )}
              {canReadApuration && campaign.type === "sweepstake" && (
                <DropdownMenuItem onSelect={onApuration}>
                  <CalendarRange aria-hidden="true" />
                  Apuração
                </DropdownMenuItem>
              )}
              {canDraw && campaign.type === "sweepstake" && (
                <DropdownMenuItem
                  disabled={campaign.status !== "closed"}
                  onSelect={onDraw}
                >
                  <Trophy aria-hidden="true" />
                  Sorteio legado
                </DropdownMenuItem>
              )}
              {canPublish && !published && (
                <DropdownMenuItem
                  disabled={campaign.status !== "active" || publishing}
                  onSelect={onPublish}
                >
                  <Send aria-hidden="true" />
                  Publicar no institucional
                </DropdownMenuItem>
              )}
              {canPublish && published && (
                <DropdownMenuItem disabled>
                  <Check aria-hidden="true" />
                  Publicada no institucional
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function CampaignRows({
  campaigns,
  placementCampaignId,
  actionsFor,
}: {
  campaigns: Campaign[];
  placementCampaignId: string | null;
  actionsFor: (campaign: Campaign) => CampaignActionsProps;
}) {
  return (
    <>
      <div className="hidden md:block">
        <Table aria-label="Campanhas" className="min-w-[850px]">
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="px-4">Campanha</TableHead>
              <TableHead scope="col" className="px-4">Período</TableHead>
              <TableHead scope="col" className="px-4">Situação</TableHead>
              <TableHead scope="col" className="px-4">Presença no institucional</TableHead>
              <TableHead scope="col" className="px-4 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaigns.map((campaign) => {
              const published = placementCampaignId === campaign.id;
              return (
                <TableRow key={campaign.id}>
                  <TableCell className="max-w-[28rem] px-4 py-3">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-foreground">{campaign.name}</p>
                      <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{campaign.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <code className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground" translate="no">
                          {campaign.slug}
                        </code>
                        <span className="text-xs text-muted-foreground">{campaignTypeLabel(campaign.type)}</span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="min-w-48 px-4 py-3">
                    <div className="flex items-start gap-2">
                      <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="tabular-nums text-sm text-foreground">{formatDateTime(campaign.startsAt)}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          até {campaign.endsAt ? formatDateTime(campaign.endsAt) : "sem data final"}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3"><CampaignStatusBadge status={campaign.status} /></TableCell>
                  <TableCell className="px-4 py-3">
                    {published
                      ? <Badge variant="secondary">Publicada</Badge>
                      : <span className="text-sm text-muted-foreground">Não publicada</span>}
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    <div className="flex justify-end">
                      <CampaignActions {...actionsFor(campaign)} published={published} />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="divide-y md:hidden" aria-label="Campanhas em lista compacta">
        {campaigns.map((campaign) => {
          const published = placementCampaignId === campaign.id;
          return (
            <article key={campaign.id} className="grid min-w-0 gap-4 p-4">
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words text-base font-semibold text-foreground">{campaign.name}</h3>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{campaign.title}</p>
                  <code className="mt-2 block max-w-full truncate text-xs text-muted-foreground" translate="no">
                    {campaign.slug}
                  </code>
                </div>
                <CampaignStatusBadge status={campaign.status} />
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Início</dt>
                  <dd className="break-words tabular-nums font-medium text-foreground">{formatDateTime(campaign.startsAt)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Fim</dt>
                  <dd className="break-words tabular-nums font-medium text-foreground">
                    {campaign.endsAt ? formatDateTime(campaign.endsAt) : "Sem data final"}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{campaignTypeLabel(campaign.type)}</Badge>
                  {published && <Badge variant="secondary">Publicada</Badge>}
                </div>
                <CampaignActions {...actionsFor(campaign)} published={published} />
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

function CampaignsLoading() {
  return (
    <div className="flex flex-col gap-3 p-4" role="status" aria-label="Carregando campanhas">
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
    </div>
  );
}

export function CampaignsPage() {
  usePageTitle("Campanhas");
  const { user } = useAuth();
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  const canReadAwards = canReadPrizes(user);
  const canReadApuration = ["campaign.read", "listener.read", "sweepstake.read"].every((permission) => hasPermission(user, permission));
  const canReadEntries = hasPermission(user, "campaign.read") && hasPermission(user, "listener.read");
  const queryClient = useQueryClient();
  const [prizesCampaign, setPrizesCampaign] = useState<{ campaign: Campaign; actorScope: string } | null>(null);
  const [apurationCampaign, setApurationCampaign] = useState<{ campaign: Campaign; actorScope: string } | null>(null);
  const [entriesCampaign, setEntriesCampaign] = useState<{ campaign: Campaign; actorScope: string } | null>(null);
  const [rulesCampaign, setRulesCampaign] = useState<{ campaign: Campaign; actorScope: string } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [sweepstakeCampaign, setSweepstakeCampaign] = useState<{ campaign: Campaign; actorScope: string } | null>(null);
  const [filters, setFilters] = useState(emptyCampaignFilters);

  const canDraw = canDrawSweepstake(user);
  const canCreate = canCreateCampaign(user);
  const canUpdate = canUpdateCampaign(user);
  const canPublish = canPublishCampaign(user);

  const apiFilters = useMemo(() => toCampaignApiFilters(filters), [filters]);
  const activeFilterCount = [
    filters.q,
    filters.status,
    filters.startDate,
    filters.endDate,
    filters.activeToday ? "activeToday" : "",
  ].filter(Boolean).length;

  const campaignsQuery = useQuery({
    queryKey: ["campaigns", actorScope, apiFilters],
    enabled: hasPermission(user, "campaign.read"),
    gcTime: 0,
    queryFn: () => api.listCampaigns(apiFilters),
    refetchOnWindowFocus: true,
  });

  const placementsQuery = useQuery({
    queryKey: ["campaign-placements", actorScope],
    enabled: hasPermission(user, "campaign.read"),
    gcTime: 0,
    queryFn: api.listCampaignPlacements,
    refetchOnWindowFocus: true,
  });

  const institutionalPlacement = placementsQuery.data?.items.find(
    (placement) => placement.placementKey === INSTITUTIONAL_MODAL_PLACEMENT,
  );

  const refreshCampaigns = async () => {
    await Promise.all([campaignsQuery.refetch(), placementsQuery.refetch()]);
  };

  const saveMutation = useMutation({
    mutationFn: async ({
      input,
      publishInInstitutionalModal,
    }: {
      input: CampaignInput;
      publishInInstitutionalModal: boolean;
    }) => {
      const campaign = selectedCampaign
        ? await api.updateCampaign(selectedCampaign.id, input)
        : await api.createCampaign(input);

      if (publishInInstitutionalModal && campaign.status === "active") {
        await api.publishCampaign(campaign.id, INSTITUTIONAL_MODAL_PLACEMENT);
      }

      return { campaign, published: publishInInstitutionalModal && campaign.status === "active" };
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
        queryClient.invalidateQueries({ queryKey: ["campaign-placements"] }),
        queryClient.invalidateQueries({ queryKey: ["registrations"] }),
      ]);
      if (result.published) {
        toast.success("Campanha salva e publicada no modal do institucional.");
      } else {
        toast.success(selectedCampaign ? "Campanha atualizada." : "Campanha criada.");
      }
      setDialogOpen(false);
      setSelectedCampaign(null);
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : "Não foi possível salvar a campanha.",
      );
    },
  });

  const publishMutation = useMutation({
    mutationFn: (campaignId: string) => api.publishCampaign(campaignId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
        queryClient.invalidateQueries({ queryKey: ["campaign-placements"] }),
        queryClient.invalidateQueries({ queryKey: ["registrations"] }),
      ]);
      toast.success("Campanha publicada no modal do institucional.");
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError
          ? error.message
          : "Não foi possível publicar a campanha.",
      );
    },
  });

  const openCreate = () => {
    setSelectedCampaign(null);
    setDialogOpen(true);
  };

  const openEdit = (campaign: Campaign) => {
    setSelectedCampaign(campaign);
    setDialogOpen(true);
  };

  const updateFilter = <K extends keyof CampaignFilterForm>(field: K, value: CampaignFilterForm[K]) => {
    setFilters((current) => ({ ...current, [field]: value }));
  };

  const actionsFor = (campaign: Campaign): CampaignActionsProps => ({
    campaign,
    published: institutionalPlacement?.campaignId === campaign.id,
    canReadAwards,
    canReadApuration,
    canReadEntries,
    canUpdate,
    canPublish,
    canDraw,
    publishing: publishMutation.isPending,
    onEntries: () => setEntriesCampaign({ campaign, actorScope }),
    onPrizes: () => setPrizesCampaign({ campaign, actorScope }),
    onApuration: () => setApurationCampaign({ campaign, actorScope }),
    onRules: () => setRulesCampaign({ campaign, actorScope }),
    onEdit: () => openEdit(campaign),
    onPublish: () => publishMutation.mutate(campaign.id),
    onDraw: () => setSweepstakeCampaign({ campaign, actorScope }),
  });

  const campaigns = campaignsQuery.data?.items ?? [];

  return (
    <AppShell>
      <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-5">
        <PageHeader
          eyebrow="Formulários e histórico"
          title="Campanhas"
          description="Gerencie cadastros e campanhas legadas da Rádio 88 FM."
          actions={
            <>
              {canReadAwards && (
                <Button variant="outline" asChild>
                  <Link to="/campanhas/operacao">Fila operacional</Link>
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => void refreshCampaigns()}
                disabled={campaignsQuery.isFetching || placementsQuery.isFetching}
              >
                <RefreshCw
                  aria-hidden="true"
                  className={campaignsQuery.isFetching || placementsQuery.isFetching ? "animate-spin" : ""}
                />
                Atualizar
              </Button>
              {canCreate && (
                <Button onClick={openCreate}>
                  <Plus aria-hidden="true" />
                  Nova campanha
                </Button>
              )}
            </>
          }
        />

        <Alert className="border-primary/20 bg-primary/5">
          <ShieldCheck aria-hidden="true" className="size-4" />
          <AlertTitle>Campanhas preservam cadastros e histórico legados</AlertTitle>
          <AlertDescription>
            O status da API controla novos cadastros. Sorteios autenticados continuam no módulo Sorteios, com inscrições e apuração próprias.
          </AlertDescription>
        </Alert>

        <Card>
          <CardHeader className="border-b px-4 py-3 sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                  <Filter aria-hidden="true" className="size-4" />
                </div>
                <div className="min-w-0">
                  <CardTitle className="text-base">Filtros</CardTitle>
                  <CardDescription className="mt-1">
                    {activeFilterCount > 0
                      ? activeFilterCount + (activeFilterCount === 1 ? " filtro ativo" : " filtros ativos")
                      : "Busque por nome, status ou período."}
                  </CardDescription>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setFilters(emptyCampaignFilters)}
                disabled={activeFilterCount === 0}
              >
                <RotateCcw aria-hidden="true" />
                Limpar
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
            <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
              <Field className="xl:col-span-2">
                <FieldLabel htmlFor="campaign-q">Buscar</FieldLabel>
                <FieldContent>
                  <InputGroup>
                    <InputGroupInput
                      id="campaign-q"
                      name="q"
                      autoComplete="off"
                      value={filters.q}
                      onChange={(event) => updateFilter("q", event.target.value)}
                      placeholder="Nome, título ou slug…"
                    />
                    <InputGroupAddon>
                      <Search aria-hidden="true" />
                    </InputGroupAddon>
                  </InputGroup>
                </FieldContent>
              </Field>

              <Field>
                <FieldLabel htmlFor="campaign-status">Status</FieldLabel>
                <Select
                  value={filters.status}
                  onValueChange={(value) => updateFilter("status", value === "all" ? "" : value as CampaignStatus)}
                >
                  <SelectTrigger id="campaign-status" aria-label="Status">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="all">Todos</SelectItem>
                      <SelectItem value="draft">Rascunho</SelectItem>
                      <SelectItem value="active">Ativa</SelectItem>
                      <SelectItem value="paused">Pausada</SelectItem>
                      <SelectItem value="closed">Encerrada</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="campaign-start">Início de</FieldLabel>
                <FieldContent>
                  <Input
                    id="campaign-start"
                    name="startDate"
                    type="date"
                    value={filters.startDate}
                    onChange={(event) => updateFilter("startDate", event.target.value)}
                  />
                </FieldContent>
              </Field>

              <Field>
                <FieldLabel htmlFor="campaign-end">Início até</FieldLabel>
                <FieldContent>
                  <Input
                    id="campaign-end"
                    name="endDate"
                    type="date"
                    value={filters.endDate}
                    onChange={(event) => updateFilter("endDate", event.target.value)}
                  />
                </FieldContent>
              </Field>
            </FieldGroup>

            <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
              <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:max-w-xl">
                <Field>
                  <FieldLabel htmlFor="campaign-sort">Ordenar por</FieldLabel>
                  <Select value={filters.sortBy} onValueChange={(value) => updateFilter("sortBy", value as CampaignSortBy)}>
                    <SelectTrigger id="campaign-sort" aria-label="Ordenar por">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="createdAt">Criação</SelectItem>
                        <SelectItem value="startsAt">Início</SelectItem>
                        <SelectItem value="endsAt">Encerramento</SelectItem>
                        <SelectItem value="name">Nome</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel htmlFor="campaign-direction">Direção</FieldLabel>
                  <Select value={filters.sortDirection} onValueChange={(value) => updateFilter("sortDirection", value as SortDirection)}>
                    <SelectTrigger id="campaign-direction" aria-label="Direção">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="desc">Mais recentes</SelectItem>
                        <SelectItem value="asc">Mais antigas</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </FieldGroup>

              <Toggle
                variant="outline"
                size="default"
                pressed={filters.activeToday}
                onPressedChange={(pressed) => updateFilter("activeToday", pressed)}
                className="w-fit"
              >
                <CalendarRange aria-hidden="true" />
                Vigentes hoje
              </Toggle>
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="border-b px-4 py-3 sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Campanhas cadastradas</CardTitle>
                <CardDescription className="mt-1">Ações disponíveis conforme suas permissões.</CardDescription>
              </div>
              <Badge variant="secondary">
                {campaigns.length} {campaigns.length === 1 ? "campanha" : "campanhas"} exibidas
              </Badge>
            </div>
          </CardHeader>

          {campaignsQuery.isLoading ? (
            <CampaignsLoading />
          ) : campaignsQuery.isError ? (
            <div className="p-4 sm:p-5">
              <Alert variant="destructive">
                <AlertTitle>Não foi possível carregar as campanhas</AlertTitle>
                <AlertDescription>Verifique o acesso à API e atualize a listagem para tentar novamente.</AlertDescription>
              </Alert>
              <Button
                variant="outline"
                className="mt-4"
                onClick={() => void campaignsQuery.refetch()}
              >
                <RefreshCw aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : campaigns.length === 0 ? (
            <Empty className="min-h-64">
              <EmptyHeader>
                <EmptyMedia variant="icon"><CalendarRange aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>Nenhuma campanha encontrada</EmptyTitle>
                <EmptyDescription>
                  {activeFilterCount > 0
                    ? "Ajuste os filtros ou limpe a busca para ver outras campanhas."
                    : "Ainda não há campanhas neste recorte."}
                </EmptyDescription>
              </EmptyHeader>
              {activeFilterCount > 0 && (
                <Button variant="outline" onClick={() => setFilters(emptyCampaignFilters)}>
                  <RotateCcw aria-hidden="true" />
                  Limpar filtros
                </Button>
              )}
            </Empty>
          ) : (
            <CampaignRows
              campaigns={campaigns}
              placementCampaignId={institutionalPlacement?.campaignId ?? null}
              actionsFor={actionsFor}
            />
          )}
        </Card>
      </div>

      {dialogOpen && (
        <CampaignFormDialog
          open={dialogOpen}
          campaign={selectedCampaign}
          canPublish={canPublish}
          publishedInInstitutionalModal={selectedCampaign ? institutionalPlacement?.campaignId === selectedCampaign.id : true}
          submitting={saveMutation.isPending}
          onOpenChange={(open) => {
            setDialogOpen(open);
            if (!open) setSelectedCampaign(null);
          }}
          onSubmit={async (input, options) => {
            await saveMutation.mutateAsync({ input, ...options });
          }}
        />
      )}

      {prizesCampaign?.actorScope === actorScope && (
        <PromotionPrizesDialog
          key={actorScope + ":" + prizesCampaign.campaign.id}
          campaign={prizesCampaign.campaign}
          onClose={() => setPrizesCampaign(null)}
        />
      )}
      {apurationCampaign?.actorScope === actorScope && (
        <PromotionDrawDialog
          key={actorScope + ":" + apurationCampaign.campaign.id}
          campaign={apurationCampaign.campaign}
          onClose={() => setApurationCampaign(null)}
        />
      )}
      {entriesCampaign?.actorScope === actorScope && (
        <PromotionEntriesDialog
          key={actorScope + ":" + entriesCampaign.campaign.id}
          campaign={entriesCampaign.campaign}
          onClose={() => setEntriesCampaign(null)}
        />
      )}
      {rulesCampaign?.actorScope === actorScope && (
        <PromotionRulesDialog
          campaign={rulesCampaign.campaign}
          onClose={() => setRulesCampaign(null)}
        />
      )}
      {sweepstakeCampaign?.actorScope === actorScope && (
        <PromotionDrawDialog
          key={actorScope + ":legacy:" + sweepstakeCampaign.campaign.id}
          campaign={sweepstakeCampaign.campaign}
          onClose={() => {
            setSweepstakeCampaign(null);
            void queryClient.invalidateQueries({ queryKey: ["campaigns"] });
          }}
        />
      )}
    </AppShell>
  );
}
