import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, BookOpen, CirclePlus, ExternalLink, Image, Pencil, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/shadcn/alert-dialog";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/shadcn/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/shadcn/empty";
import { Input } from "@/components/ui/shadcn/input";
import { Label } from "@/components/ui/shadcn/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import { Skeleton } from "@/components/ui/shadcn/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";
import { useAuth } from "@/contexts/AuthContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { api, ApiError } from "@/services/api";
import { feedPublicPostUrl } from "@/services/feed-public-url";
import { hasPermission } from "@/services/permissions";
import type { EditorialPost } from "@/types/feed";

type FeedFilter = { q: string; status: "all" | "draft" | "published" | "archived"; categoryId: string };
type PendingRelease = { kind: "publish" | "archive"; post: EditorialPost } | null;
const emptyFilter: FeedFilter = { q: "", status: "all", categoryId: "" };

export function FeedManagementPage() {
  usePageTitle("Conteúdo do Feed");
  const { user } = useAuth();
  const canEdit = hasPermission(user, "feed.edit");
  const canPublish = hasPermission(user, "feed.publish");
  const queryClient = useQueryClient();
  const [query, setQuery] = useState<FeedFilter>(emptyFilter);
  const [applied, setApplied] = useState<FeedFilter>(emptyFilter);
  const [page, setPage] = useState(1);
  const [pendingRelease, setPendingRelease] = useState<PendingRelease>(null);
  const categories = useQuery({ queryKey: ["feed-categories"], queryFn: api.listFeedCategories, refetchOnWindowFocus: false });
  const posts = useQuery({
    queryKey: ["feed-posts", applied, page],
    queryFn: () => api.listFeedPosts({ page, pageSize: 20, status: applied.status, q: applied.q || undefined, categoryId: applied.categoryId || undefined }),
    refetchOnWindowFocus: false,
  });
  const publish = useMutation({
    mutationFn: ({ postId, revisionId }: { postId: string; revisionId: string }) => api.publishFeedPost(postId, revisionId),
    onSuccess: async ({ releaseId, status }) => {
      toast.success(`Publicação enviada para o site. Situação da release: ${releaseLabel(status)}.`);
      await queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
      window.dispatchEvent(new CustomEvent("radio88-feed-release", { detail: { releaseId } }));
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Não foi possível iniciar a publicação."),
  });
  const archive = useMutation({
    mutationFn: ({ postId, revisionId }: { postId: string; revisionId: string }) => api.archiveFeedPost(postId, revisionId),
    onSuccess: async ({ releaseId }) => {
      toast.success("Retirada solicitada. A matéria continua no ar até o novo deploy ser confirmado.");
      window.dispatchEvent(new CustomEvent("radio88-feed-release", { detail: { releaseId } }));
      await queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Não foi possível retirar a publicação."),
  });

  const pageCount = Math.max(1, Math.ceil((posts.data?.total ?? 0) / 20));
  const applyFilters = () => { setApplied(query); setPage(1); };
  const clearFilters = () => { setQuery(emptyFilter); setApplied(emptyFilter); setPage(1); };
  const confirmRelease = () => {
    if (!pendingRelease) return;
    const { kind, post } = pendingRelease;
    if (kind === "publish" && post.draftRevision?.id) publish.mutate({ postId: post.id, revisionId: post.draftRevision.id });
    if (kind === "archive" && post.publishedRevision?.id) archive.mutate({ postId: post.id, revisionId: post.publishedRevision.id });
    setPendingRelease(null);
  };

  return <AppShell>
    <div className="mx-auto w-full max-w-[1440px] space-y-6">
      <PageHeader eyebrow="Editorial · Rádio 88 FM" title="Feed" description="Rascunhos ficam privados; a publicação só se conclui depois que o site confirma o deploy." actions={<div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link to="/conteudo/feed/midias"><Image />Biblioteca</Link></Button><Button asChild variant="outline"><Link to="/conteudo/feed/categorias">Categorias</Link></Button>{canEdit && <Button asChild><Link to="/conteudo/feed/novo"><CirclePlus />Nova matéria</Link></Button>}</div>} />

      <Card>
        <CardHeader className="pb-4"><CardTitle className="text-base">Filtrar matérias</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(16rem,1.5fr)_minmax(11rem,0.8fr)_minmax(12rem,1fr)_auto_auto] xl:items-end">
          <div className="space-y-2"><Label htmlFor="feed-search">Buscar matéria</Label><Input id="feed-search" value={query.q} onChange={(event) => setQuery({ ...query, q: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyFilters(); } }} placeholder="Título ou slug" /></div>
          <div className="space-y-2"><Label htmlFor="feed-status">Status</Label><Select value={query.status} onValueChange={(value: FeedFilter["status"]) => setQuery({ ...query, status: value })}><SelectTrigger id="feed-status"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem><SelectItem value="draft">Rascunhos</SelectItem><SelectItem value="published">Publicadas</SelectItem><SelectItem value="archived">Arquivadas</SelectItem></SelectContent></Select></div>
          <div className="space-y-2"><Label htmlFor="feed-category">Categoria</Label><Select value={query.categoryId || "all"} onValueChange={(value) => setQuery({ ...query, categoryId: value === "all" ? "" : value })}><SelectTrigger id="feed-category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todas</SelectItem>{categories.data?.items.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select></div>
          <Button onClick={applyFilters}>Filtrar</Button><Button variant="outline" onClick={clearFilters}><RefreshCw />Limpar</Button>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-4 sm:px-6"><div><CardTitle className="text-base">Matérias</CardTitle><p className="mt-1 text-sm text-muted-foreground">{posts.data ? `${posts.data.total} registro(s)` : "Lista editorial"}</p></div>{posts.data && <Badge variant="secondary">Página {page} de {pageCount}</Badge>}</CardHeader>
        {posts.isLoading ? <div className="space-y-3 p-5" role="status" aria-label="Carregando matérias">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-16 w-full" />)}</div> : posts.isError ? <Alert variant="destructive" className="m-5"><AlertTitle>Falha ao carregar o Feed</AlertTitle><AlertDescription>Verifique se a API editorial está disponível e tente novamente.</AlertDescription></Alert> : posts.data?.items.length ? <>
          <div className="hidden md:block"><Table><TableHeader><TableRow><TableHead>Matéria</TableHead><TableHead>Categoria</TableHead><TableHead>Status</TableHead><TableHead>Atualização</TableHead><TableHead className="text-right">Ações</TableHead></TableRow></TableHeader><TableBody>{posts.data.items.map((post) => <PostTableRow key={post.id} post={post} canEdit={canEdit} canPublish={canPublish} busy={publish.isPending || archive.isPending} onRelease={(kind) => setPendingRelease({ kind, post })} />)}</TableBody></Table></div>
          <div className="divide-y md:hidden">{posts.data.items.map((post) => <PostCard key={post.id} post={post} canEdit={canEdit} canPublish={canPublish} busy={publish.isPending || archive.isPending} onRelease={(kind) => setPendingRelease({ kind, post })} />)}</div>
          <div className="flex flex-col gap-3 border-t px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6"><span>{posts.data.total} matéria(s) · página {page} de {pageCount}</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Anterior</Button><Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Próxima</Button></div></div>
        </> : <Empty className="min-h-64 border-0"><EmptyHeader><EmptyMedia variant="icon"><BookOpen /></EmptyMedia><EmptyTitle>Nenhuma matéria neste filtro</EmptyTitle><EmptyDescription>Altere os filtros ou comece uma nova história da Rádio 88 FM.</EmptyDescription></EmptyHeader>{canEdit && <EmptyContent><Button asChild><Link to="/conteudo/feed/novo"><CirclePlus />Criar matéria</Link></Button></EmptyContent>}</Empty>}
      </Card>
    </div>
    <AlertDialog open={Boolean(pendingRelease)} onOpenChange={(open) => { if (!open) setPendingRelease(null); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{pendingRelease?.kind === "publish" ? "Solicitar publicação?" : "Solicitar retirada?"}</AlertDialogTitle><AlertDialogDescription>{pendingRelease?.kind === "publish" ? `Solicitar publicação de “${postTitle(pendingRelease.post)}”? A matéria só será considerada no ar após confirmação do site.` : `Solicitar retirada de “${pendingRelease ? postTitle(pendingRelease.post) : ""}”? A versão pública atual continuará no ar até o deploy ser confirmado.`}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction disabled={publish.isPending || archive.isPending} onClick={(event) => { event.preventDefault(); confirmRelease(); }}>{pendingRelease?.kind === "publish" ? "Solicitar publicação" : "Solicitar retirada"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </AppShell>;
}

function PostTableRow({ post, canEdit, canPublish, busy, onRelease }: { post: EditorialPost; canEdit: boolean; canPublish: boolean; busy: boolean; onRelease: (kind: "publish" | "archive") => void }) {
  const title = postTitle(post);
  const publicUrl = feedPublicPostUrl(import.meta.env.VITE_FEED_SITE_BASE_URL, post.slug);
  const status = statusFor(post.status);
  return <TableRow>
    <TableCell className="max-w-[28rem]"><p className="truncate font-medium">{title}</p><p className="mt-1 truncate font-mono text-xs text-muted-foreground">/feed/{post.slug}</p></TableCell>
    <TableCell>{post.category?.name ?? "Sem categoria"}</TableCell><TableCell><Badge variant={status.variant}>{status.label}</Badge></TableCell>
    <TableCell className="whitespace-nowrap text-muted-foreground">{new Date(post.updatedAt).toLocaleDateString("pt-BR")}</TableCell>
    <TableCell><div className="flex justify-end gap-2">{canEdit && <Button asChild variant="outline" size="sm"><Link to={`/conteudo/feed/${post.id}/editar`}><Pencil />Editar</Link></Button>}{canPublish && post.status !== "archived" && post.draftRevision?.id && <Button size="sm" disabled={busy} onClick={() => onRelease("publish")}><Send />Publicar</Button>}{canPublish && post.status === "published" && post.publishedRevision?.id && <Button variant="outline" size="sm" disabled={busy} onClick={() => onRelease("archive")}><Archive />Retirar</Button>}{post.status === "published" && publicUrl && <Button asChild variant="ghost" size="sm"><a href={publicUrl} target="_blank" rel="noreferrer"><ExternalLink />Ver</a></Button>}</div></TableCell>
  </TableRow>;
}

function PostCard({ post, canEdit, canPublish, busy, onRelease }: { post: EditorialPost; canEdit: boolean; canPublish: boolean; busy: boolean; onRelease: (kind: "publish" | "archive") => void }) {
  const title = postTitle(post);
  const publicUrl = feedPublicPostUrl(import.meta.env.VITE_FEED_SITE_BASE_URL, post.slug);
  const status = statusFor(post.status);
  return <article className="space-y-3 p-4"><div className="flex flex-wrap items-center gap-2"><Badge variant={status.variant}>{status.label}</Badge><span className="text-xs text-muted-foreground">{post.category?.name ?? "Sem categoria"}</span></div><h2 className="font-semibold">{title}</h2><p className="truncate font-mono text-xs text-muted-foreground">/feed/{post.slug} · atualizado {new Date(post.updatedAt).toLocaleString("pt-BR")}</p><div className="flex flex-wrap gap-2">{canEdit && <Button asChild variant="outline" size="sm"><Link to={`/conteudo/feed/${post.id}/editar`}><Pencil />Editar</Link></Button>}{canPublish && post.status !== "archived" && post.draftRevision?.id && <Button size="sm" disabled={busy} onClick={() => onRelease("publish")}><Send />Publicar</Button>}{canPublish && post.status === "published" && post.publishedRevision?.id && <Button variant="outline" size="sm" disabled={busy} onClick={() => onRelease("archive")}><Archive />Retirar</Button>}{post.status === "published" && publicUrl && <Button asChild variant="ghost" size="sm"><a href={publicUrl} target="_blank" rel="noreferrer"><ExternalLink />Ver</a></Button>}</div></article>;
}

function postTitle(post: EditorialPost) { return post.draftRevision?.title ?? post.publishedRevision?.title ?? post.slug; }
function statusFor(status: EditorialPost["status"]) { return status === "published" ? { label: "Publicada", variant: "default" as const } : status === "archived" ? { label: "Arquivada", variant: "outline" as const } : { label: "Rascunho", variant: "secondary" as const }; }
function releaseLabel(value: string) { return value === "awaiting_confirmation" ? "aguardando confirmação no site" : value === "live" ? "publicada" : value; }
