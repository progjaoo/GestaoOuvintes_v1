import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/shadcn/alert-dialog";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/shadcn/card";
import { Input } from "@/components/ui/shadcn/input";
import { Label } from "@/components/ui/shadcn/label";
import { Skeleton } from "@/components/ui/shadcn/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { api, ApiError } from "@/services/api";
import { hasPermission } from "@/services/permissions";
import type { EditorialCategory } from "@/types/feed";

export function FeedCategoriesPage() {
  usePageTitle("Categorias do Feed");
  const { user } = useAuth();
  const canEdit = hasPermission(user, "feed.edit");
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ["feed-categories"], queryFn: api.listFeedCategories, refetchOnWindowFocus: false });
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [pendingToggle, setPendingToggle] = useState<EditorialCategory | null>(null);
  const save = useMutation({
    mutationFn: async () => editingId
      ? api.updateFeedCategory(editingId, { name: name.trim(), slug: slugify(slug), active: true })
      : api.createFeedCategory({ name: name.trim(), slug: slugify(slug) }),
    onSuccess: async () => { toast.success(editingId ? "Categoria atualizada." : "Categoria criada."); reset(); await queryClient.invalidateQueries({ queryKey: ["feed-categories"] }); },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : error.message || "Não foi possível salvar a categoria."),
  });
  const toggle = useMutation({
    mutationFn: (category: EditorialCategory) => api.updateFeedCategory(category.id, { active: !category.active }),
    onSuccess: async () => { toast.success("Status da categoria atualizado."); await queryClient.invalidateQueries({ queryKey: ["feed-categories"] }); },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Não foi possível atualizar a categoria."),
  });
  const reset = () => { setEditingId(""); setName(""); setSlug(""); setSlugTouched(false); };
  const beginEdit = (category: EditorialCategory) => { setEditingId(category.id); setName(category.name); setSlug(category.slug); setSlugTouched(true); window.scrollTo({ top: 0, behavior: "smooth" }); };

  return <AppShell><div className="mx-auto w-full max-w-[1280px] space-y-6">
    <PageHeader eyebrow="Conteúdo editorial · Feed" title="Categorias" description="Categorias inativas permanecem no histórico, mas deixam de aparecer em novas matérias." actions={<Button asChild variant="outline"><Link to="/conteudo/feed"><ArrowLeft />Feed</Link></Button>} />
    {canEdit && <Card><CardHeader><CardTitle className="text-base">{editingId ? "Editar categoria" : "Nova categoria"}</CardTitle></CardHeader><CardContent><form onSubmit={(event) => { event.preventDefault(); save.mutate(); }} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_auto_auto] xl:items-end">
      <div className="space-y-2"><Label htmlFor="feed-category-name">Nome</Label><Input id="feed-category-name" required minLength={2} maxLength={80} value={name} onChange={(event) => { setName(event.target.value); if (!slugTouched) setSlug(slugify(event.target.value)); }} placeholder="Ex.: Festa da Rádio" /></div>
      <div className="space-y-2"><Label htmlFor="feed-category-slug">Slug</Label><Input id="feed-category-slug" required minLength={2} maxLength={90} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(event) => { setSlugTouched(true); setSlug(slugify(event.target.value)); }} className="font-mono" placeholder="festa-da-radio" /><p className="text-xs text-muted-foreground">Endereço público: /categoria/{slug || "slug"}</p></div>
      <Button type="submit" disabled={save.isPending || !name.trim() || !slugify(slug)}>{editingId ? <Check /> : <Plus />}{save.isPending ? "Salvando…" : editingId ? "Salvar alterações" : "Criar categoria"}</Button>
      {editingId && <Button variant="outline" type="button" onClick={reset}><X />Cancelar</Button>}
    </form></CardContent></Card>}
    <Card className="overflow-hidden"><CardHeader className="border-b"><CardTitle className="text-base">Categorias cadastradas</CardTitle><p className="text-sm text-muted-foreground">Organização e disponibilidade editorial</p></CardHeader>
      {categories.isLoading ? <div className="space-y-3 p-5" role="status" aria-label="Carregando categorias">{[0, 1, 2].map((item) => <Skeleton key={item} className="h-14 w-full" />)}</div> : categories.isError ? <Alert variant="destructive" className="m-5"><AlertTitle>Falha ao carregar categorias</AlertTitle><AlertDescription>Tente atualizar a página ou verifique a API editorial.</AlertDescription></Alert> : categories.data?.items.length ? <div className="divide-y">{categories.data.items.map((category) => <article key={category.id} className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:px-6"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{category.name}</h3><Badge variant={category.active ? "default" : "outline"}>{category.active ? "Ativa" : "Inativa"}</Badge></div><p className="mt-1 truncate font-mono text-xs text-muted-foreground">/categoria/{category.slug}</p></div>{canEdit && <div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => beginEdit(category)}><Pencil />Editar</Button><Button variant="outline" size="sm" disabled={toggle.isPending} onClick={() => setPendingToggle(category)}>{category.active ? "Desativar" : "Reativar"}</Button></div>}</article>)}</div> : <div className="p-12 text-center text-sm text-muted-foreground">Nenhuma categoria cadastrada.</div>}
    </Card>
  </div>
  <AlertDialog open={Boolean(pendingToggle)} onOpenChange={(open) => { if (!open) setPendingToggle(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{pendingToggle?.active ? "Desativar categoria?" : "Reativar categoria?"}</AlertDialogTitle><AlertDialogDescription>{pendingToggle ? `${pendingToggle.active ? "Desativar" : "Reativar"} “${pendingToggle.name}”? A ação não remove categorias já associadas ao histórico.` : ""}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction disabled={toggle.isPending} onClick={(event) => { event.preventDefault(); if (pendingToggle) toggle.mutate(pendingToggle); setPendingToggle(null); }}>{pendingToggle?.active ? "Desativar" : "Reativar"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </AppShell>;
}

function slugify(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 90); }
