import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, ImagePlus, Megaphone, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { api } from "@/services/api";
import type { HeaderAdvertisementDraft, HeaderAdvertisementTextContent } from "@/types/api";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/shadcn/card";
import { Input } from "@/components/ui/shadcn/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/shadcn/dialog";
import { Textarea } from "@/components/ui/shadcn/textarea";
import { usePageTitle } from "@/hooks/usePageTitle";

const COLOR_TOKENS = ["radio-blue", "radio-yellow", "neutral-dark", "neutral-light"] as const;
const TOKEN_COLORS: Record<HeaderAdvertisementTextContent["backgroundToken"], string> = {
  "radio-blue": "#1360E8", "radio-yellow": "#FFC300", "neutral-dark": "#141414", "neutral-light": "#FFFFFF",
};
const TOKEN_LABELS: Record<HeaderAdvertisementTextContent["backgroundToken"], string> = {
  "radio-blue": "Azul da rádio", "radio-yellow": "Amarelo da rádio", "neutral-dark": "Neutro escuro", "neutral-light": "Neutro claro",
};
const SAFE_FOREGROUND_TOKENS: Record<HeaderAdvertisementTextContent["backgroundToken"], HeaderAdvertisementTextContent["foregroundToken"][]> = {
  "radio-blue": ["neutral-light"],
  "radio-yellow": ["neutral-dark"],
  "neutral-dark": ["neutral-light", "radio-yellow"],
  "neutral-light": ["neutral-dark", "radio-blue"],
};

type FormState = {
  title: string;
  contentType: "image" | "text";
  publicationState: HeaderAdvertisementDraft["publicationState"];
  displayOrder: number;
  startsAtLocal: string;
  endsAtLocal: string;
  displayDurationMs: number;
  transitionDurationMs: number;
  desktopText: string;
  mobileText: string;
  backgroundToken: HeaderAdvertisementTextContent["backgroundToken"];
  foregroundToken: HeaderAdvertisementTextContent["foregroundToken"];
  fontToken: HeaderAdvertisementTextContent["fontToken"];
  desktopAssetId: string;
  mobileAssetId: string;
  desktopAlt: string;
  mobileAlt: string;
  desktopBackground: string;
  mobileBackground: string;
};

type PreviewFiles = { desktop?: string; mobile?: string };

function saoPauloNow() {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

function blankForm(displayOrder: number): FormState {
  return {
    title: "", contentType: "text", publicationState: "draft", displayOrder,
    startsAtLocal: saoPauloNow(), endsAtLocal: "", displayDurationMs: 6000, transitionDurationMs: 300, desktopText: "", mobileText: "",
    backgroundToken: "radio-blue", foregroundToken: "neutral-light", fontToken: "body",
    desktopAssetId: "", mobileAssetId: "", desktopAlt: "", mobileAlt: "",
    desktopBackground: "#1360E8", mobileBackground: "#1360E8",
  };
}

function toForm(item: HeaderAdvertisementDraft): FormState {
  const form = { ...blankForm(item.displayOrder), displayDurationMs: item.displayDurationMs ?? 6000, transitionDurationMs: item.transitionDurationMs ?? 300 };
  if (item.contentType === "text") return {
    ...form, title: item.title, contentType: "text", publicationState: item.publicationState, displayOrder: item.displayOrder,
    startsAtLocal: item.startsAtLocal, endsAtLocal: item.endsAtLocal ?? "", desktopText: item.desktopText,
    mobileText: item.mobileText ?? "", backgroundToken: item.backgroundToken, foregroundToken: item.foregroundToken, fontToken: item.fontToken,
  };
  return {
    ...form, title: item.title, contentType: "image", publicationState: item.publicationState, displayOrder: item.displayOrder,
    startsAtLocal: item.startsAtLocal, endsAtLocal: item.endsAtLocal ?? "", desktopAssetId: item.desktop.assetId,
    mobileAssetId: item.mobile.assetId, desktopAlt: item.desktop.altText, mobileAlt: item.mobile.altText,
    desktopBackground: item.desktop.backgroundColor, mobileBackground: item.mobile.backgroundColor,
  };
}

function saoPauloNowString() { return saoPauloNow(); }

function itemStatus(item: HeaderAdvertisementDraft, published: Set<string>, now: string, releaseIsCurrent: boolean) {
  if (item.publicationState === "draft") return "Rascunho";
  if (item.publicationState === "paused") return "Pausado";
  if (item.publicationState === "archived") return "Arquivado";
  if (!published.has(item.id)) return "Ativo · não publicado";
  if (now < item.startsAtLocal) return releaseIsCurrent ? "Agendado" : "Agendado · release anterior";
  if (item.endsAtLocal && now >= item.endsAtLocal) return "Expirado";
  return releaseIsCurrent ? "Publicado" : "Publicado · release anterior";
}

export function HeaderAdvertisementsPage() {
  usePageTitle("Faixa superior — Controle de Anúncios");
  const { user } = useAuth();
  const canEdit = hasPermission(user, "header_advertisement.edit");
  const canUpload = hasPermission(user, "header_advertisement.upload");
  const canPublish = hasPermission(user, "header_advertisement.publish");
  const queryClient = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const editorTrigger = useRef<HTMLElement | null>(null);
  const deleteTrigger = useRef<HTMLElement | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const [deleteItem, setDeleteItem] = useState<HeaderAdvertisementDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => blankForm(1));
  const [previewSize, setPreviewSize] = useState<"desktop" | "mobile">("desktop");
  const previewElement = useRef<HTMLDivElement>(null);
  const replayTransition = () => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || !form.transitionDurationMs) return;
    previewElement.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: form.transitionDurationMs, easing: "ease" });
  };
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [previewFiles, setPreviewFiles] = useState<PreviewFiles>({});
  const previewFilesRef = useRef<PreviewFiles>({});
  const [serverPreview, setServerPreview] = useState<PreviewFiles>({});
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const listQuery = useQuery({ queryKey: ["header-advertisements"], queryFn: ({ signal }) => api.listHeaderAdvertisements(signal) });
  const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data]);
  const publishedIds = useMemo(() => new Set(listQuery.data?.publishedItemIds ?? []), [listQuery.data]);
  const selectedItem = items.find(item => item.id === previewItemId) ?? items[0] ?? null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["header-advertisements"] });
  const saveMutation = useMutation({
    mutationFn: async () => {
      const common = { title: form.title.trim(), startsAtLocal: form.startsAtLocal, endsAtLocal: form.endsAtLocal || null, displayDurationMs: form.displayDurationMs, transitionDurationMs: form.transitionDurationMs };
      if (form.contentType === "text") {
        const content: HeaderAdvertisementTextContent = {
          contentType: "text", desktopText: form.desktopText.trim(), mobileText: form.mobileText.trim() || null,
          backgroundToken: form.backgroundToken, foregroundToken: form.foregroundToken, fontToken: form.fontToken,
        };
        if (editingId) return api.updateHeaderAdvertisement(editingId, { ...common, ...content, publicationState: form.publicationState, displayOrder: form.displayOrder });
        return api.createHeaderAdvertisement({ ...common, ...content });
      }
      if (!form.desktopAssetId || !form.mobileAssetId) throw new Error("Envie as artes desktop e mobile antes de salvar.");
      const content = {
        contentType: "image" as const,
        desktop: { assetId: form.desktopAssetId, width: 2400 as const, height: 96 as const, altText: form.desktopAlt.trim(), backgroundColor: form.desktopBackground },
        mobile: { assetId: form.mobileAssetId, width: 780 as const, height: 96 as const, altText: form.mobileAlt.trim(), backgroundColor: form.mobileBackground },
      };
      if (editingId) return api.updateHeaderAdvertisement(editingId, { ...common, ...content, publicationState: form.publicationState, displayOrder: form.displayOrder });
      return api.createHeaderAdvertisement({ ...common, ...content });
    },
    onSuccess: async () => {
      await refresh(); setEditorOpen(false); setEditingId(null); setForm(blankForm(items.length + 1));
      toast.success("Rascunho salvo. A faixa pública permanece na versão publicada.");
    },
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível salvar o rascunho."),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteHeaderAdvertisement(id),
    onSuccess: async (_result, id) => {
      if (previewItemId === id) setPreviewItemId(null);
      await refresh();
      setDeleteItem(null);
      toast.success("Peça excluída. Publique as alterações para atualizar a faixa no site.");
    },
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível excluir a peça."),
  });
  const uploadMutation = useMutation({
    mutationFn: ({ file, variant }: { file: File; variant: "desktop" | "mobile" }) => api.uploadHeaderAdvertisementAsset(file, variant),
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível enviar a arte."),
  });
  const publishMutation = useMutation({
    mutationFn: () => api.publishHeaderAdvertisements(listQuery.data?.draftRevision ?? 0),
    onSuccess: async result => {
      setSyncMessage(result.syncStatus === "pending" ? "Release salvo; a atualização do snapshot público está pendente." : result.syncStatus === "disabled" ? "Release preparado; a sincronização pública está desativada neste ambiente." : `Release ${result.revision} publicado com ${result.itemCount} peça(s).`);
      await refresh();
    },
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível publicar a faixa."),
  });
  const confirmPublish = () => {
    const revision = listQuery.data?.draftRevision;
    if (revision === undefined) return;
    const confirmed = window.confirm(`Publicar a revisão ${revision} da faixa de anúncios? A faixa pública será atualizada com as peças ativas.`);
    if (confirmed) publishMutation.mutate();
  };
  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) => api.reorderHeaderAdvertisements(ids), onSuccess: refresh,
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível atualizar a ordem."),
  });

  useEffect(() => {
    if (!editingId || form.contentType !== "image") return;
    let cancelled = false;
    const values: PreviewFiles = {};
    const load = async (variant: "desktop" | "mobile", assetId: string) => {
      if (!assetId) return;
      try {
        const blob = await api.getHeaderAdvertisementPreview(editingId, variant);
        const url = URL.createObjectURL(blob);
        values[variant] = url;
        if (!cancelled) setServerPreview(current => ({ ...current, [variant]: url }));
        else URL.revokeObjectURL(url);
      } catch { /* An unsaved replacement still uses the selected local file preview. */ }
    };
    void Promise.all([load("desktop", form.desktopAssetId), load("mobile", form.mobileAssetId)]);
    return () => { cancelled = true; Object.values(values).forEach(url => url && URL.revokeObjectURL(url)); };
  }, [editingId, form.contentType, form.desktopAssetId, form.mobileAssetId]);

  const selectedImageId = selectedItem?.contentType === "image" ? selectedItem.id : null;
  useEffect(() => {
    if (editorOpen || !selectedImageId) return;
    let cancelled = false;
    const urls: PreviewFiles = {};
    void Promise.all((["desktop", "mobile"] as const).map(async variant => {
      try {
        const blob = await api.getHeaderAdvertisementPreview(selectedImageId, variant);
        const url = URL.createObjectURL(blob);
        if (cancelled) { URL.revokeObjectURL(url); return; }
        urls[variant] = url;
        setServerPreview(current => ({ ...current, [variant]: url }));
      } catch { /* A missing preview does not block the catalog. */ }
    }));
    return () => { cancelled = true; Object.values(urls).forEach(url => url && URL.revokeObjectURL(url)); };
  }, [editorOpen, selectedImageId]);

  useEffect(() => () => { Object.values(previewFilesRef.current).forEach(url => url && URL.revokeObjectURL(url)); }, []);
  const clearLocalPreviews = () => {
    Object.values(previewFilesRef.current).forEach(url => url && URL.revokeObjectURL(url));
    previewFilesRef.current = {};
    setPreviewFiles({});
  };

  const beginCreate = () => { editorTrigger.current = document.activeElement as HTMLElement; setEditingId(null); setForm(blankForm(items.length + 1)); clearLocalPreviews(); setServerPreview({}); setEditorOpen(true); setPreviewSize("desktop"); };
  const beginEdit = (item: HeaderAdvertisementDraft) => { editorTrigger.current = document.activeElement as HTMLElement; setEditingId(item.id); setPreviewItemId(item.id); setForm(toForm(item)); clearLocalPreviews(); setServerPreview({}); setEditorOpen(true); setPreviewSize("desktop"); };
  const selectFile = (variant: "desktop" | "mobile", file?: File) => {
    if (!file || !canUpload) return;
    const url = URL.createObjectURL(file);
    if (previewFilesRef.current[variant]) URL.revokeObjectURL(previewFilesRef.current[variant]!);
    previewFilesRef.current = { ...previewFilesRef.current, [variant]: url };
    setPreviewFiles(previewFilesRef.current);
    uploadMutation.mutate({ file, variant }, { onSuccess: asset => setForm(previous => ({ ...previous, [variant === "desktop" ? "desktopAssetId" : "mobileAssetId"]: asset.assetId })) });
  };
  const onSave = (event: FormEvent) => { event.preventDefault(); saveMutation.mutate(); };
  const move = (index: number, direction: -1 | 1) => {
    const ordered = items.filter(item => item.publicationState !== "archived");
    const target = index + direction;
    if (target < 0 || target >= ordered.length) return;
    const ids = ordered.map(item => item.id); [ids[index], ids[target]] = [ids[target], ids[index]];
    reorderMutation.mutate(ids);
  };

  const previewText = editorOpen && !editingId ? form.contentType === "text" ? (previewSize === "mobile" && form.mobileText ? form.mobileText : form.desktopText) : "Prévia da arte selecionada" :
    editorOpen && editingId ? form.contentType === "text" ? (previewSize === "mobile" && form.mobileText ? form.mobileText : form.desktopText) : "Prévia da arte selecionada" :
    selectedItem?.contentType === "text" ? (previewSize === "mobile" && selectedItem.mobileText ? selectedItem.mobileText : selectedItem.desktopText) : "Prévia da arte selecionada";
  const imageItem = !editorOpen && selectedItem?.contentType === "image" ? selectedItem : null;
  const localImage = previewFiles[previewSize];
  const savedImage = serverPreview[previewSize];
  const previewBg = editorOpen ? form.contentType === "image" ? (previewSize === "mobile" ? form.mobileBackground : form.desktopBackground) : TOKEN_COLORS[form.backgroundToken] :
    imageItem ? imageItem[previewSize].backgroundColor : selectedItem?.contentType === "text" ? TOKEN_COLORS[selectedItem.backgroundToken] : "#f1f5f9";
  const previewFg = editorOpen && form.contentType === "text" ? TOKEN_COLORS[form.foregroundToken] : selectedItem?.contentType === "text" ? TOKEN_COLORS[selectedItem.foregroundToken] : "#FFFFFF";
  const previewFont = (editorOpen ? form.fontToken : selectedItem?.contentType === "text" ? selectedItem.fontToken : "body") === "display" ? "Montserrat, sans-serif" : "Archivo, sans-serif";
  const previewAlt = imageItem ? imageItem[previewSize].altText : editorOpen && form.contentType === "image" ? (previewSize === "mobile" ? form.mobileAlt : form.desktopAlt) : "";
  const now = saoPauloNowString();

  return <AppShell>
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <Button asChild variant="ghost" className="w-fit -mb-4">
        <Link to="/anuncios"><ArrowLeft aria-hidden="true" />Controle de Anúncios</Link>
      </Button>
      <PageHeader eyebrow="Controle de Anúncios" title="Faixa superior" description="Gerencie imagens e mensagens exibidas acima do cabeçalho do site. As alterações entram no site após a publicação." actions={canEdit ? <Button ref={createButton} onClick={beginCreate}><Plus aria-hidden="true" />Nova peça</Button> : undefined} />

      <Card>
        <CardHeader className="gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div><CardTitle>Peças da faixa</CardTitle><CardDescription>Horários locais de Brasília são convertidos para UTC pela API.</CardDescription></div>
          <p className="text-xs text-muted-foreground">Fuso: <strong>America/Sao_Paulo</strong>{listQuery.data ? ` · rascunho ${listQuery.data.draftRevision} · release ${listQuery.data.publishedRevision ?? "nenhum"}` : ""}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {listQuery.isPending ? <p role="status">Carregando peças…</p> : listQuery.isError ? <div role="alert" className="text-sm text-destructive">Não foi possível carregar as peças. Atualize a página e tente novamente.</div> : items.length === 0 ? <div className="rounded-lg border border-dashed p-6 text-center"><Megaphone className="mx-auto mb-2 size-6 text-muted-foreground" aria-hidden="true"/><p className="font-medium">Nenhuma peça cadastrada</p><p className="text-sm text-muted-foreground">Uma faixa vazia não é exibida no site.</p></div> : items.map(item => {
            const movableItems = items.filter(candidate => candidate.publicationState !== "archived");
            const movableIndex = movableItems.findIndex(candidate => candidate.id === item.id);
            const releaseIsCurrent = listQuery.data?.publishedDraftRevision === listQuery.data?.draftRevision;
            const status = itemStatus(item, publishedIds, now, releaseIsCurrent);
            return <article key={item.id} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{item.title}</h3><Badge variant={status === "Publicado" ? "default" : "outline"}>{status}</Badge><Badge variant="secondary">{item.contentType === "image" ? "Imagem responsiva" : "Texto nativo"}</Badge></div><p className="mt-1 text-sm text-muted-foreground">Ordem {item.displayOrder} · {item.startsAtLocal.replace("T", " ")} a {item.endsAtLocal?.replace("T", " ") ?? "sem término"} · America/Sao_Paulo · {(item.displayDurationMs ?? 6000) / 1000} s em exibição · {item.transitionDurationMs ?? 300} ms de transição</p></div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => { setPreviewItemId(item.id); setEditorOpen(false); }} aria-label={`Pré-visualizar ${item.title}`}>Prévia</Button>
                {canEdit && <><Button type="button" variant="outline" size="icon" aria-label={`Mover ${item.title} para cima`} disabled={movableIndex <= 0 || reorderMutation.isPending || item.publicationState === "archived"} onClick={() => move(movableIndex, -1)}><ArrowUp aria-hidden="true"/></Button><Button type="button" variant="outline" size="icon" aria-label={`Mover ${item.title} para baixo`} disabled={movableIndex === movableItems.length - 1 || reorderMutation.isPending || item.publicationState === "archived"} onClick={() => move(movableIndex, 1)}><ArrowDown aria-hidden="true"/></Button><Button type="button" variant="outline" size="sm" onClick={() => beginEdit(item)}><Pencil aria-hidden="true"/>Editar</Button><Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" aria-label={`Excluir ${item.title}`} onClick={event => { deleteTrigger.current = event.currentTarget; setDeleteItem(item); }}><Trash2 aria-hidden="true"/>Excluir</Button></>}
              </div>
            </article>;
          })}
          {canPublish && <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-muted-foreground">A publicação congela a revisão atual e sincroniza o snapshot público.</p><Button type="button" onClick={confirmPublish} disabled={publishMutation.isPending || !listQuery.data}><Send aria-hidden="true"/>Publicar alterações</Button></div>}
          {syncMessage && <p role="status" className="rounded-md border bg-muted/40 p-3 text-sm">{syncMessage}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Prévia responsiva</CardTitle><CardDescription>Faixa visual de 48 px, sem clique ou destino.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <div role="tablist" aria-label="Tamanho da prévia" className="flex gap-2"><Button type="button" role="tab" aria-selected={previewSize === "desktop"} variant={previewSize === "desktop" ? "default" : "outline"} onClick={() => setPreviewSize("desktop")}>Prévia desktop</Button><Button type="button" role="tab" aria-selected={previewSize === "mobile"} variant={previewSize === "mobile" ? "default" : "outline"} onClick={() => setPreviewSize("mobile")}>Prévia mobile</Button></div>
          <div aria-label={`Prévia ${previewSize}`} className={`mx-auto flex h-12 items-center justify-center overflow-hidden px-3 ${previewSize === "mobile" ? "max-w-[390px]" : "w-full"}`} style={{ backgroundColor: previewBg }}>
            {imageItem || (editorOpen && form.contentType === "image") ? <img className="h-12 w-full object-contain" src={localImage ?? savedImage ?? undefined} alt={previewAlt} /> : <span className="max-w-full truncate text-center text-sm font-semibold" style={{ color: previewFg, fontFamily: previewFont }}>{previewText || "Sua mensagem aparecerá aqui"}</span>}
          </div>
          <p className="text-xs text-muted-foreground">{selectedItem ? `${selectedItem.title} · ${previewSize === "desktop" ? "desktop" : "mobile"}` : "Prévia das alterações não salvas"}</p>
        </CardContent>
      </Card>

      <Dialog open={!!deleteItem} onOpenChange={open => { if (!open && !deleteMutation.isPending) setDeleteItem(null); }}>
        <DialogContent onCloseAutoFocus={event => {
          event.preventDefault();
          if (deleteTrigger.current?.isConnected) deleteTrigger.current.focus();
          else createButton.current?.focus();
        }}>
          <DialogHeader>
            <DialogTitle>Excluir peça</DialogTitle>
            <DialogDescription>
              A peça “{deleteItem?.title}” será excluída do cadastro. Esta ação não pode ser desfeita.
              {deleteItem && publishedIds.has(deleteItem.id) && " Ela continua no site até publicar as alterações."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={deleteMutation.isPending} onClick={() => setDeleteItem(null)}>Cancelar</Button>
            <Button type="button" variant="destructive" disabled={deleteMutation.isPending} onClick={() => { if (deleteItem) deleteMutation.mutate(deleteItem.id); }}>
              {deleteMutation.isPending ? "Excluindo…" : "Excluir peça"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={editorOpen} onOpenChange={open => { setEditorOpen(open); if (!open) setEditingId(null); }}>
        <DialogContent className="max-h-[90svh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-3xl" onCloseAutoFocus={event => { event.preventDefault(); editorTrigger.current?.focus(); }}>
        <DialogHeader><DialogTitle>{editingId ? "Editar peça" : "Nova peça"}</DialogTitle><DialogDescription>Configure e confira a prévia. Salvar mantém a peça em rascunho até a publicação.</DialogDescription></DialogHeader>
        <form className="grid gap-5" onSubmit={onSave}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-title">Título interno<Input id="header-ad-title" value={form.title} maxLength={160} required onChange={event => setForm({ ...form, title: event.target.value })}/></label>
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-format">Formato<select id="header-ad-format" className="h-10 rounded-md border bg-background px-3 text-sm" value={form.contentType} onChange={event => setForm({ ...form, contentType: event.target.value as FormState["contentType"] })}><option value="text">Texto editável</option><option value="image">Imagem responsiva</option></select></label>
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-start">Início da veiculação<input id="header-ad-start" className="h-10 rounded-md border bg-background px-3" type="datetime-local" required value={form.startsAtLocal} onChange={event => setForm({ ...form, startsAtLocal: event.target.value })}/></label>
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-end">Fim da veiculação (opcional)<input id="header-ad-end" className="h-10 rounded-md border bg-background px-3" type="datetime-local" value={form.endsAtLocal} onChange={event => setForm({ ...form, endsAtLocal: event.target.value })}/></label>
            <div className="grid gap-2"><label className="text-sm font-medium" htmlFor="header-ad-duration">Tempo em exibição (s)</label><Input id="header-ad-duration" aria-describedby="header-ad-duration-help" type="number" min={2} max={30} step="any" required value={form.displayDurationMs / 1000} onChange={event => setForm({ ...form, displayDurationMs: Math.round(Number(event.target.value) * 1000) })}/><p id="header-ad-duration-help" className="text-xs text-muted-foreground">De 2 a 30 segundos após a entrada.</p></div>
            <div className="grid gap-2"><label className="text-sm font-medium" htmlFor="header-ad-transition">Transição (ms)</label><Input id="header-ad-transition" aria-describedby="header-ad-transition-help" type="number" min={0} max={1000} step={1} required value={form.transitionDurationMs} onChange={event => setForm({ ...form, transitionDurationMs: Number(event.target.value) })}/><p id="header-ad-transition-help" className="text-xs text-muted-foreground">De 0 a 1000 ms. Zero troca a peça imediatamente.</p></div>
            {editingId && <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-state">Estado do rascunho<select id="header-ad-state" className="h-10 rounded-md border bg-background px-3 text-sm" value={form.publicationState} onChange={event => setForm({ ...form, publicationState: event.target.value as FormState["publicationState"] })}><option value="draft">Rascunho</option><option value="active">Ativo</option><option value="paused">Pausado</option><option value="archived">Arquivado</option></select></label>}
          </div>
          {form.contentType === "text" ? <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium sm:col-span-2" htmlFor="header-ad-desktop-text">Texto desktop (até 120 caracteres)<Textarea id="header-ad-desktop-text" value={form.desktopText} maxLength={120} required onChange={event => setForm({ ...form, desktopText: event.target.value })}/><span className="text-xs font-normal text-muted-foreground">{form.desktopText.length}/120. Acima de 60 caracteres, informe também a versão mobile.</span></label>
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-mobile-text">Texto mobile (até 60 caracteres)<Textarea id="header-ad-mobile-text" value={form.mobileText} maxLength={60} onChange={event => setForm({ ...form, mobileText: event.target.value })}/></label>
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-font">Tipografia<select id="header-ad-font" className="h-10 rounded-md border bg-background px-3 text-sm" value={form.fontToken} onChange={event => setForm({ ...form, fontToken: event.target.value as FormState["fontToken"] })}><option value="body">Archivo · corpo</option><option value="display">Montserrat · destaque</option></select></label>
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-background">Fundo<select id="header-ad-background" className="h-10 rounded-md border bg-background px-3 text-sm" value={form.backgroundToken} onChange={event => { const backgroundToken = event.target.value as HeaderAdvertisementTextContent["backgroundToken"]; const allowed = SAFE_FOREGROUND_TOKENS[backgroundToken]; setForm({ ...form, backgroundToken, ...(allowed.includes(form.foregroundToken) ? {} : { foregroundToken: allowed[0] }) }); }}>{COLOR_TOKENS.map(token => <option key={token} value={token}>{TOKEN_LABELS[token]}</option>)}</select></label>
            <label className="grid gap-2 text-sm font-medium" htmlFor="header-ad-foreground">Texto<select id="header-ad-foreground" className="h-10 rounded-md border bg-background px-3 text-sm" value={form.foregroundToken} onChange={event => setForm({ ...form, foregroundToken: event.target.value as HeaderAdvertisementTextContent["foregroundToken"] })}>{SAFE_FOREGROUND_TOKENS[form.backgroundToken].map(token => <option key={token} value={token}>{TOKEN_LABELS[token]}</option>)}</select><span className="text-xs font-normal text-muted-foreground">Combinações limitadas para manter contraste acessível.</span></label>
          </div> : <div className="grid gap-4 sm:grid-cols-2">
            {(["desktop", "mobile"] as const).map(variant => <div key={variant} className="grid gap-3 rounded-lg border p-4">
              <div className="flex items-center gap-2 font-medium"><ImagePlus aria-hidden="true" className="size-4"/>{variant === "desktop" ? "Arte desktop · 2400 × 96" : "Arte mobile · 780 × 96"}</div>
              <label className="grid gap-2 text-sm" htmlFor={`header-ad-${variant}-file`}>Arquivo JPEG, PNG, WebP ou AVIF<input id={`header-ad-${variant}-file`} type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={!canUpload || uploadMutation.isPending} onChange={event => selectFile(variant, event.target.files?.[0])}/></label>
              <p className="text-xs text-muted-foreground">A API valida as dimensões finais exatas. A prévia permanece privada.</p>
              <label className="grid gap-2 text-sm" htmlFor={`header-ad-${variant}-alt`}>Texto alternativo<Input id={`header-ad-${variant}-alt`} value={variant === "desktop" ? form.desktopAlt : form.mobileAlt} maxLength={220} required onChange={event => setForm({ ...form, [variant === "desktop" ? "desktopAlt" : "mobileAlt"]: event.target.value })}/></label>
              <label className="grid gap-2 text-sm" htmlFor={`header-ad-${variant}-background`}>Cor de fundo<input id={`header-ad-${variant}-background`} type="color" value={variant === "desktop" ? form.desktopBackground : form.mobileBackground} onChange={event => setForm({ ...form, [variant === "desktop" ? "desktopBackground" : "mobileBackground"]: event.target.value })}/></label>
            </div>)}
            {!canUpload && <p className="text-sm text-muted-foreground sm:col-span-2">Seu perfil pode editar texto e metadados, mas não tem permissão para enviar imagens.</p>}
          </div>}
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-sm font-medium">Prévia da peça</p>
            <div role="tablist" aria-label="Tamanho da prévia da peça" className="flex gap-2">
              <Button type="button" role="tab" aria-selected={previewSize === "desktop"} variant={previewSize === "desktop" ? "default" : "outline"} onClick={() => setPreviewSize("desktop")}>Desktop</Button>
              <Button type="button" role="tab" aria-selected={previewSize === "mobile"} variant={previewSize === "mobile" ? "default" : "outline"} onClick={() => setPreviewSize("mobile")}>Mobile</Button>
            </div>
            <div ref={previewElement} aria-label="Prévia da peça" className={"mx-auto flex h-12 items-center justify-center overflow-hidden px-3 " + (previewSize === "mobile" ? "max-w-[390px]" : "w-full")} style={{ backgroundColor: previewBg }}>
              {form.contentType === "image" ? (localImage || savedImage ? <img className="h-12 w-full object-contain" src={localImage ?? savedImage} alt={previewAlt}/> : <span className="text-xs">Selecione uma arte para visualizar</span>) : <span className="max-w-full truncate text-center text-sm font-semibold" style={{ color: previewFg, fontFamily: previewFont }}>{previewText || "Sua mensagem aparecerá aqui"}</span>}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={replayTransition} disabled={!form.transitionDurationMs}>Testar transição</Button>
          </div>
          <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => { setEditorOpen(false); setEditingId(null); }}>Cancelar</Button><Button type="submit" disabled={saveMutation.isPending || (form.contentType === "image" && (!form.desktopAssetId || !form.mobileAssetId))}>{saveMutation.isPending ? "Salvando…" : "Salvar rascunho"}</Button></div>
        </form>
        </DialogContent>
      </Dialog>
    </div>
  </AppShell>;
}
