import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Film, ImagePlus, RefreshCw } from "lucide-react";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { FeedMediaGuidance } from "@/components/feed/FeedMediaGuidance";
import { FeedMediaPickerDialog, type FeedMediaType } from "@/components/feed/FeedMediaPickerDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/shadcn/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/shadcn/empty";
import { Skeleton } from "@/components/ui/shadcn/skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { api } from "@/services/api";

const mediaFilters = ["all", "image", "gif", "video"] as const;
type MediaFilter = typeof mediaFilters[number];

export function FeedMediaLibraryPage() {
  usePageTitle("Biblioteca do Feed");
  const [filter, setFilter] = useState<MediaFilter>("all");
  const [pickerOpen, setPickerOpen] = useState(false);
  const media = useQuery({ queryKey: ["feed-assets", "library"], queryFn: () => api.listFeedAssets({ page: 1, pageSize: 50 }), refetchOnWindowFocus: false });
  const items = (media.data?.items ?? []).filter((asset) => filter === "all" || asset.mediaType === filter);
  return <AppShell><div className="mx-auto w-full max-w-[1440px] space-y-6">
    <PageHeader eyebrow="Conteúdo editorial · Feed" title="Biblioteca de mídia" description="Arquivos enviados ao Preview permanecem privados até a confirmação da publicação do conteúdo." actions={<div className="flex gap-2"><Button asChild variant="outline"><Link to="/conteudo/feed"><ArrowLeft />Feed</Link></Button><Button onClick={() => setPickerOpen(true)}><ImagePlus />Enviar mídia</Button></div>} />
    <Card><CardContent className="p-4 sm:p-5"><FeedMediaGuidance /></CardContent></Card>
    <Card className="overflow-hidden"><CardHeader className="flex flex-col gap-4 border-b sm:flex-row sm:items-center sm:justify-between"><div><CardTitle className="text-base">Arquivos enviados</CardTitle><p className="mt-1 text-sm text-muted-foreground">{media.data ? `${items.length} arquivo(s) visíveis` : "Imagens, GIFs e vídeos disponíveis ao editor"}</p></div><div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar biblioteca por tipo">{mediaFilters.map((type) => <Button key={type} type="button" size="sm" variant={filter === type ? "secondary" : "outline"} aria-pressed={filter === type} onClick={() => setFilter(type)}>{mediaFilterLabel(type)}</Button>)}<Button variant="outline" size="sm" disabled={media.isFetching} onClick={() => void media.refetch()}><RefreshCw className={media.isFetching ? "animate-spin" : ""} />Atualizar</Button></div></CardHeader>
      <CardContent className="p-4 sm:p-6">{media.isLoading ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" role="status" aria-label="Carregando arquivos">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="aspect-[4/3] w-full" />)}</div> : media.isError ? <Alert variant="destructive"><AlertTitle>Falha ao carregar a biblioteca</AlertTitle><AlertDescription>Atualize a lista ou verifique o acesso à mídia do Feed.</AlertDescription></Alert> : items.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{items.map((asset) => <article key={asset.id} className="overflow-hidden rounded-lg border bg-card"><div className="relative aspect-[4/3] bg-muted">{asset.mediaType === "video" ? asset.previewUrl ? <video controls preload="metadata" src={asset.previewUrl} className="h-full w-full object-contain" aria-label={`Vídeo ${asset.originalName ?? "do acervo"}`} /> : <Film className="absolute inset-0 m-auto text-muted-foreground" /> : asset.previewUrl ? <img src={asset.previewUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImagePlus className="absolute inset-0 m-auto text-muted-foreground" />}<Badge variant="secondary" className="absolute bottom-2 left-2 bg-background/90">{mediaTypeLabel(asset.mediaType)}</Badge></div><div className="space-y-1 p-3"><p className="truncate text-sm font-medium">{asset.originalName}</p><p className="text-xs text-muted-foreground">{asset.status} · {formatBytes(asset.byteSize)}</p><p className="text-xs text-muted-foreground">{asset.width && asset.height ? `${asset.width} × ${asset.height}` : "Metadados pendentes"}{asset.durationMs ? ` · ${(asset.durationMs / 1000).toFixed(1)} s` : ""}</p></div></article>)}</div> : <Empty className="min-h-64 border-0"><EmptyHeader><EmptyMedia variant="icon"><ImagePlus /></EmptyMedia><EmptyTitle>Nenhum arquivo neste filtro</EmptyTitle><EmptyDescription>Envie imagens, GIFs ou vídeos para montar as matérias.</EmptyDescription></EmptyHeader></Empty>}
      {media.data && media.data.items.length === 50 && <p className="mt-5 border-t pt-4 text-xs text-muted-foreground">Exibindo até 50 arquivos mais recentes. A paginação completa depende do contrato atual da API.</p>}</CardContent>
    </Card>
    <FeedMediaPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} allowedTypes={["image", "gif", "video"]} selectable={false} onSelect={() => setPickerOpen(false)} />
  </div></AppShell>;
}

function mediaFilterLabel(type: MediaFilter) { return type === "all" ? "Todas" : type === "image" ? "Imagens" : type === "gif" ? "GIFs" : "Vídeos"; }
function mediaTypeLabel(type: FeedMediaType) { return type === "image" ? "Imagem" : type === "gif" ? "GIF" : "MP4"; }
function formatBytes(value: number) { return value < 1024 * 1024 ? `${Math.ceil(value / 1024)} KB` : `${(value / 1024 / 1024).toFixed(1)} MB`; }
