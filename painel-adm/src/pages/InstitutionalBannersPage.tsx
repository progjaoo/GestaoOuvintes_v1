import { SweepstakeTargetSelector } from "@/components/sweepstakes/SweepstakeTargetSelector";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  ImagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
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
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/shadcn/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/shadcn/dialog";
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
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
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
import { api, ApiError } from "@/services/api";
import type {
  InstitutionalBanner,
  InstitutionalBannerActionType,
} from "@/types/api";
import { usePageTitle } from "@/hooks/usePageTitle";
import { validateInstitutionalBannerFile } from "@/features/institutional-banners/banner-file";
import {
  buildInstitutionalBannerAction,
  institutionalBannerActionLabels,
  resolveInstitutionalBannerActionType,
} from "@/features/institutional-banners/banner-action";

const bannerErrorMessages: Record<string, string> = {
  INVALID_IMAGE_TYPE: "Selecione uma imagem JPEG, PNG, WebP ou AVIF válida.",
  INVALID_IMAGE: "A imagem está corrompida ou não pôde ser processada.",
  IMAGE_TOO_LARGE: "A imagem deve ter no máximo 10 MiB.",
  FILE_REQUIRED: "Selecione uma imagem antes de salvar o banner.",
  MEDIA_PUBLIC_URL_NOT_CONFIGURED: "Configure R2_PUBLIC_BASE_URL para gerar a URL pública do banner.",
  MEDIA_STORAGE_NOT_CONFIGURED: "O armazenamento R2 não está configurado neste ambiente. Revise MEDIA_STORAGE_DRIVER, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY e R2_PUBLIC_BASE_URL no Vercel.",
  R2_UPLOAD_FAILED: "O R2 recusou o upload. Verifique bucket, permissões da Access Key e Account ID no Vercel.",
};

function getR2DiagnosticSuffix(error: ApiError) {
  if (error.code !== "R2_UPLOAD_FAILED" && error.code !== "R2_DELETE_FAILED") {
    return "";
  }

  const details = error.details ?? {};
  const providerCode = typeof details.providerCode === "string" ? details.providerCode : null;
  const errorName = typeof details.errorName === "string" ? details.errorName : null;
  const httpStatusCode = typeof details.httpStatusCode === "number" ? details.httpStatusCode : null;
  const requestId = typeof details.requestId === "string" ? details.requestId : null;
  const diagnostics = [
    providerCode || errorName ? `R2: ${providerCode || errorName}` : null,
    httpStatusCode ? `HTTP ${httpStatusCode}` : null,
    requestId ? `request ${requestId}` : null,
  ].filter(Boolean);

  return diagnostics.length ? ` (${diagnostics.join(" · ")})` : "";
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    return `${bannerErrorMessages[error.code] ?? error.message}${getR2DiagnosticSuffix(error)}`;
  }
  return error instanceof Error ? error.message : "Não foi possível concluir a operação.";
}

export function InstitutionalBannersPage() {
  usePageTitle("Banners institucionais");
  const { user } = useAuth();
  const canManage = hasPermission(user, "institutional_banner.manage");
  const canUpload = hasPermission(user, "media.upload");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<InstitutionalBanner | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<InstitutionalBanner | null>(null);
  const pendingDeleteId = useRef<string | null>(null);

  const bannersQuery = useQuery({
    queryKey: ["institutional-banners"],
    queryFn: api.listInstitutionalBanners,
  });
  const items = useMemo(() => bannersQuery.data?.items ?? [], [bannersQuery.data]);
  const primaryEnabled = bannersQuery.data?.capabilities?.primaryBanner === true;
  const currentPrimary = items.find((banner) => banner.isPrimary && banner.active);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["institutional-banners"] });

  const reorderMutation = useMutation({
    mutationFn: api.reorderInstitutionalBanners,
    onSuccess: async () => {
      await refresh();
      toast.success("Ordem dos banners atualizada.");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      api.setInstitutionalBannerActive(id, active),
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteInstitutionalBanner,
    onSuccess: async () => {
      await refresh();
      toast.success("Banner removido.");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const move = (index: number, direction: -1 | 1) => {
    if (!canManage || reorderMutation.isPending) return;
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const ids = items.map(({ id }) => id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorderMutation.mutate(ids);
  };

  const dropOn = (targetId: string) => {
    if (!canManage || !draggedId || draggedId === targetId) return;
    const ids = items.map(({ id }) => id);
    const from = ids.indexOf(draggedId);
    const to = ids.indexOf(targetId);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setDraggedId(null);
    reorderMutation.mutate(ids);
  };

  const bannerActions = (banner: InstitutionalBanner, index: number) => canManage ? (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Mover ${banner.title} para cima`}
        title="Mover para cima"
        disabled={index === 0 || reorderMutation.isPending}
        onClick={() => move(index, -1)}
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Mover ${banner.title} para baixo`}
        title="Mover para baixo"
        disabled={index === items.length - 1 || reorderMutation.isPending}
        onClick={() => move(index, 1)}
      >
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => { setEditing(banner); setDialogOpen(true); }}>
        <Pencil aria-hidden="true" />
        Editar
      </Button>
      <Button
        type="button"
        variant={banner.active ? "secondary" : "default"}
        size="sm"
        disabled={toggleMutation.isPending}
        onClick={() => toggleMutation.mutate({ id: banner.id, active: !banner.active })}
      >
        {banner.active ? "Desativar" : "Ativar"}
      </Button>
      <Button
        type="button"
        variant="destructive"
        size="icon"
        aria-label={`Remover banner ${banner.title}`}
        disabled={deleteMutation.isPending}
        onClick={() => {
          pendingDeleteId.current = banner.id;
          setPendingDelete(banner);
        }}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  ) : <span className="text-sm text-muted-foreground">Somente consulta</span>;

  const bannerImage = (banner: InstitutionalBanner) => (
    <div className="aspect-video overflow-hidden rounded-md border bg-muted">
      {banner.imageUrl ? (
        <img src={banner.imageUrl} alt={banner.altText} className="h-full w-full object-contain" loading="lazy" />
      ) : (
        <div className="grid h-full place-items-center px-3 text-center text-xs text-muted-foreground">
          Imagem indisponível
        </div>
      )}
    </div>
  );

  const bannerBadges = (banner: InstitutionalBanner) => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={banner.active ? "default" : "secondary"}>
        {banner.active ? "Ativo" : "Inativo"}
      </Badge>
      {primaryEnabled && banner.isPrimary && <Badge variant="secondary">Principal</Badge>}
      <Badge variant="outline">
        {institutionalBannerActionLabels[
          resolveInstitutionalBannerActionType(banner.actionType, banner.destinationUrl)
        ]}
      </Badge>
    </div>
  );

  return (
    <AppShell>
      <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-5">
        <PageHeader
          eyebrow="Site institucional"
          title="Banners institucionais"
          description="Revise a ordem, os destinos e a publicação manual dos destaques do site."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => void bannersQuery.refetch()}
                disabled={bannersQuery.isFetching}
              >
                <RefreshCw aria-hidden="true" className={bannersQuery.isFetching ? "animate-spin" : ""} />
                Atualizar
              </Button>
              {canManage && canUpload && (
                <Button type="button" onClick={() => { setEditing(null); setDialogOpen(true); }}>
                  <Plus aria-hidden="true" />
                  Novo banner
                </Button>
              )}
            </>
          }
        />

        <Alert className="border-primary/25 bg-primary/5">
          <ImagePlus aria-hidden="true" className="size-4" />
          <AlertTitle>Ativação manual</AlertTitle>
          <AlertDescription>
            Publique ou desative cada banner pelos controles desta tela. Não há agenda automática: datas de campanhas e sorteios não alteram o status dos banners.
            Imagens JPEG, PNG, WebP e AVIF são processadas pela API e armazenadas no Cloudflare R2 (até 10 MiB).
          </AlertDescription>
        </Alert>

        {bannersQuery.isSuccess && (
          <Card role="status" aria-label="Resumo da abertura do site">
            <CardContent className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium">Abertura do site</p>
                <p className="text-sm text-muted-foreground">
                  {primaryEnabled && currentPrimary ? currentPrimary.title : "Banner branco institucional"}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                {primaryEnabled ? "O destaque principal aparece primeiro; os demais seguem a ordem." : "A escolha de banner principal não está habilitada neste ambiente."}
              </p>
            </CardContent>
          </Card>
        )}

        {bannersQuery.isLoading ? (
          <div className="space-y-3" role="status" aria-label="Carregando banners">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : bannersQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Não foi possível carregar os banners</AlertTitle>
            <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span>Os dados e as ações continuam protegidos. Tente carregar a lista novamente.</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void bannersQuery.refetch()} disabled={bannersQuery.isFetching}>
                <RefreshCw aria-hidden="true" className={bannersQuery.isFetching ? "animate-spin" : ""} />
                Tentar novamente
              </Button>
            </AlertDescription>
          </Alert>
        ) : items.length === 0 ? (
          <Empty className="rounded-xl border bg-card px-6 py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ImagePlus aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>Nenhum banner cadastrado</EmptyTitle>
              <EmptyDescription>
                {canManage && canUpload
                  ? "Adicione uma imagem e escolha o destino. A publicação e a ordem continuam sob controle manual."
                  : "Quando houver banners cadastrados, eles aparecerão nesta lista."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-row items-start justify-between gap-4 border-b px-4 py-4 sm:px-5">
              <div>
                <CardTitle className="text-base">Banners cadastrados</CardTitle>
                <CardDescription className="mt-1">
                  {canManage ? "Use as setas para reorganizar sem arrastar; publicação é manual." : "Ações de edição aparecem somente para perfis autorizados."}
                </CardDescription>
              </div>
              <Badge variant="secondary" className="shrink-0">{items.length} {items.length === 1 ? "banner" : "banners"}</Badge>
            </CardHeader>
            <CardContent className="p-0">
              <div className="hidden md:block">
                <div className="w-full overflow-x-auto">
                  <Table aria-label="Banners institucionais">
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col" className="w-36 px-4">Prévia</TableHead>
                        <TableHead scope="col" className="min-w-64 px-4">Banner e destino</TableHead>
                        <TableHead scope="col" className="px-4">Status</TableHead>
                        <TableHead scope="col" className="px-4">Posição</TableHead>
                        <TableHead scope="col" className="px-4 text-right">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map((banner, index) => (
                        <TableRow
                          key={banner.id}
                          draggable={canManage}
                          onDragStart={() => setDraggedId(banner.id)}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={() => dropOn(banner.id)}
                          onDragEnd={() => setDraggedId(null)}
                        >
                          <TableCell className="w-36 px-4">{bannerImage(banner)}</TableCell>
                          <TableCell className="max-w-[30rem] px-4 py-3">
                            <div className="space-y-1.5">
                              {bannerBadges(banner)}
                              <h2 className="font-medium text-foreground">{banner.title}</h2>
                              <p className="line-clamp-2 text-sm text-muted-foreground">{banner.altText}</p>
                              {banner.destinationUrl && (
                                <a href={banner.destinationUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
                                  Ver destino <ExternalLink aria-hidden="true" className="size-3.5" />
                                </a>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="px-4">{banner.active ? "Publicado" : "Não publicado"}</TableCell>
                          <TableCell className="px-4 tabular-nums">{banner.displayOrder}</TableCell>
                          <TableCell className="px-4">
                            <div className="flex justify-end">{bannerActions(banner, index)}</div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
              <div className="divide-y md:hidden" aria-label="Banners em lista compacta">
                {items.map((banner, index) => (
                  <article
                    key={banner.id}
                    draggable={canManage}
                    onDragStart={() => setDraggedId(banner.id)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => dropOn(banner.id)}
                    onDragEnd={() => setDraggedId(null)}
                    className="grid gap-3 p-4"
                  >
                    {bannerImage(banner)}
                    {bannerBadges(banner)}
                    <div>
                      <h2 className="font-medium text-foreground">{banner.title}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">{banner.altText}</p>
                      {banner.destinationUrl && (
                        <a href={banner.destinationUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
                          Ver destino <ExternalLink aria-hidden="true" className="size-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                      <p className="text-sm text-muted-foreground">Posição {banner.displayOrder}</p>
                      {bannerActions(banner, index)}
                    </div>
                  </article>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {dialogOpen && (
        <BannerDialog
          key={editing?.id ?? "new-banner"}
          open
          banner={editing}
          primaryEnabled={primaryEnabled}
          currentPrimary={currentPrimary}
          canUpload={canUpload}
          onOpenChange={(open) => {
            setDialogOpen(open);
            if (!open) setEditing(null);
          }}
          onSaved={async () => {
            await refresh();
            setDialogOpen(false);
            setEditing(null);
          }}
        />
      )}
      <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover banner?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete ? `“${pendingDelete.title}” será removido da configuração institucional. Essa alteração não pode ser desfeita aqui.` : "Confirme a remoção deste banner."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                const bannerId = pendingDeleteId.current;
                if (!bannerId) return;
                pendingDeleteId.current = null;
                deleteMutation.mutate(bannerId, { onSettled: () => setPendingDelete(null) });
              }}
              disabled={deleteMutation.isPending}
            >
              Confirmar remoção
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}

function BannerDialog({
  open,
  banner,
  primaryEnabled,
  currentPrimary,
  canUpload,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  banner: InstitutionalBanner | null;
  primaryEnabled: boolean;
  currentPrimary?: InstitutionalBanner;
  canUpload: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState(banner?.title ?? "");
  const [altText, setAltText] = useState(banner?.altText ?? "");
  const [actionType, setActionType] =
    useState<InstitutionalBannerActionType>(
      resolveInstitutionalBannerActionType(
        banner?.actionType,
        banner?.destinationUrl,
      ),
    );
  const [sweepstakeId, setSweepstakeId] = useState(banner?.sweepstakeId ?? "");
  const [scrollToEntry, setScrollToEntry] = useState(banner?.scrollToEntry ?? false);
  const [destinationUrl, setDestinationUrl] = useState(banner?.destinationUrl ?? "");
  const [openInNewTab, setOpenInNewTab] = useState(banner?.openInNewTab ?? false);
  const [active, setActive] = useState(banner?.active ?? false);
  const [isPrimary, setIsPrimary] = useState(banner?.isPrimary ?? false);
  const [primaryChanged, setPrimaryChanged] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);

  const chooseFile = (nextFile: File | null) => {
    setFile(nextFile);
    setFilePreview(nextFile ? URL.createObjectURL(nextFile) : null);
  };

  useEffect(() => {
    if (!filePreview) return;
    return () => URL.revokeObjectURL(filePreview);
  }, [filePreview]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      let mediaAssetId = banner?.mediaAssetId;
      if (file) {
        if (!canUpload) throw new Error("Seu perfil não pode enviar imagens.");
        mediaAssetId = (await api.uploadInstitutionalBannerAsset(file)).id;
      }

      const action = buildInstitutionalBannerAction(
        actionType,
        destinationUrl,
        openInNewTab,
        sweepstakeId,
        scrollToEntry,
      );
      const baseInput = {
        title,
        altText,
        placementKey: "home_hero",
        ...action,
        active,
        ...(primaryChanged ? { isPrimary: active && isPrimary } : {}),
      };

      if (!mediaAssetId) throw new Error("Selecione uma imagem.");

      const input = {
        ...baseInput,
        mediaAssetId,
      };
      return banner
        ? api.updateInstitutionalBanner(banner.id, input)
        : api.createInstitutionalBanner(input);
    },
    onSuccess: async () => {
      toast.success(banner ? "Banner atualizado." : "Banner criado.");
      await onSaved();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !altText.trim() || (!banner && !file)) {
      toast.error("Preencha título, texto alternativo e imagem.");
      return;
    }
    if (file) {
      const validationError = validateInstitutionalBannerFile(file);
      if (validationError) {
        toast.error(validationError);
        return;
      }
    }
    saveMutation.mutate();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogContent className="max-h-[90svh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{banner ? "Editar banner" : "Novo banner"}</DialogTitle>
          <DialogDescription>
            Defina a imagem e o destino. A publicação é manual e não segue datas de sorteios ou campanhas.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-5" onSubmit={submit}>
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="banner-title">Título</FieldLabel>
              <FieldContent>
                <Input id="banner-title" autoComplete="off" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required />
              </FieldContent>
            </Field>
            <Field>
              <FieldLabel htmlFor="banner-alt-text">Texto alternativo</FieldLabel>
              <FieldContent>
                <Input id="banner-alt-text" autoComplete="off" value={altText} onChange={(event) => setAltText(event.target.value)} maxLength={220} required />
                <FieldDescription>Descreva objetivamente a imagem para leitores de tela.</FieldDescription>
              </FieldContent>
            </Field>
            <Field>
              <FieldLabel htmlFor="banner-action">Ação ao clicar</FieldLabel>
              <Select
                value={actionType}
                onValueChange={(value) => {
                  const nextAction = value as InstitutionalBannerActionType;
                  setActionType(nextAction);
                  if (nextAction !== "external_url") {
                    setDestinationUrl("");
                    setOpenInNewTab(false);
                  }
                }}
              >
                <SelectTrigger id="banner-action" aria-label="Ação ao clicar">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="sweepstake_page">Abrir página de sorteio</SelectItem>
                    <SelectItem value="none">Sem ação</SelectItem>
                    <SelectItem value="listener_registration_modal">Abrir modal de cadastro/sorteio</SelectItem>
                    <SelectItem value="external_url">Abrir link externo</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            {actionType === "sweepstake_page" && (
              <FieldGroup className="gap-3">
                <SweepstakeTargetSelector value={sweepstakeId} onChange={setSweepstakeId} />
                <label className="flex min-h-11 items-center gap-3 rounded-md border bg-card px-3 text-sm">
                  <input type="checkbox" className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" checked={scrollToEntry} onChange={(event) => setScrollToEntry(event.target.checked)} />
                  Ir à seção de inscrição
                </label>
              </FieldGroup>
            )}
            {actionType === "external_url" && (
              <Field>
                <FieldLabel htmlFor="banner-destination">Link de destino</FieldLabel>
                <FieldContent>
                  <Input id="banner-destination" type="url" placeholder="https://..." value={destinationUrl} onChange={(event) => setDestinationUrl(event.target.value)} required />
                </FieldContent>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="banner-file">{banner ? "Substituir imagem (opcional)" : "Imagem"}</FieldLabel>
              <FieldContent>
                <Input
                  id="banner-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  disabled={!canUpload || saveMutation.isPending}
                  onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                />
                <FieldDescription>
                  {canUpload
                    ? "JPEG, PNG, WebP ou AVIF, até 10 MiB. O envio ao R2 ocorre somente ao salvar."
                    : "Seu perfil pode editar os dados do banner, mas não tem permissão para enviar imagens."}
                </FieldDescription>
              </FieldContent>
            </Field>
          </FieldGroup>

          {(filePreview || banner?.imageUrl) && (
            <figure className="max-w-md space-y-2 rounded-lg border bg-muted/30 p-3">
              <div className="aspect-video overflow-hidden rounded-md bg-muted">
                <img src={filePreview ?? banner?.imageUrl ?? ""} alt={altText || "Prévia do banner"} className="h-full w-full object-contain" />
              </div>
              <figcaption className="text-xs text-muted-foreground">
                {filePreview ? "Prévia local; ainda não enviada." : "Imagem atual"}
              </figcaption>
            </figure>
          )}

          <FieldGroup className="gap-3 sm:grid sm:grid-cols-2">
            {actionType === "external_url" && (
              <label className="flex min-h-11 items-center gap-3 rounded-md border bg-card px-3 text-sm">
                <input type="checkbox" className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" checked={openInNewTab} onChange={(event) => setOpenInNewTab(event.target.checked)} />
                Abrir link em nova aba
              </label>
            )}
            <label className="flex min-h-11 items-center gap-3 rounded-md border bg-card px-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                checked={active}
                onChange={(event) => {
                  setActive(event.target.checked);
                  if (!event.target.checked) {
                    setIsPrimary(false);
                    if (banner?.isPrimary || isPrimary) setPrimaryChanged(true);
                  }
                }}
              />
              Publicar banner
            </label>
          </FieldGroup>

          <section className="space-y-2 rounded-lg border bg-card p-3" aria-labelledby="primary-banner-heading">
            <h3 id="primary-banner-heading" className="text-sm font-medium">Destaque de abertura</h3>
            <label className="flex min-h-10 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                checked={isPrimary}
                disabled={!active || !primaryEnabled || saveMutation.isPending}
                aria-describedby="primary-banner-help"
                onChange={(event) => {
                  setIsPrimary(event.target.checked);
                  setPrimaryChanged(true);
                }}
              />
              Usar como banner principal
            </label>
            <p id="primary-banner-help" className="text-xs text-muted-foreground">
              {primaryEnabled
                ? "Substitui temporariamente o banner branco de abertura. Ao desmarcar, o branco volta a aparecer primeiro."
                : "A seleção de banner principal ainda não está habilitada neste ambiente."}
            </p>
            {primaryEnabled && !active && <p className="text-xs text-muted-foreground">Publique o banner para usá-lo como principal.</p>}
            {primaryChanged && isPrimary && currentPrimary && currentPrimary.id !== banner?.id && (
              <p className="text-xs text-muted-foreground">Ao salvar, este banner substituirá {currentPrimary.title} como principal. O anterior continuará publicado.</p>
            )}
            {banner?.isPrimary && (!active || !isPrimary) && (
              <p className="text-xs text-muted-foreground">Ao salvar, o banner branco será restaurado como abertura.</p>
            )}
          </section>

          <DialogFooter className="sticky bottom-0 z-10 -mx-6 mt-5 border-t bg-background px-6 py-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={saveMutation.isPending || (!banner && !canUpload)}>
              {saveMutation.isPending ? "Salvando..." : "Salvar banner"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
