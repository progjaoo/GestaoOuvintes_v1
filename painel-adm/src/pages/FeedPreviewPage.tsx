import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { PrivateArticlePreview } from "./FeedEditorPage";
import { Button } from "@/components/ui/shadcn/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/shadcn/empty";
import { Eye, Monitor, Smartphone } from "lucide-react";
import { usePageTitle } from "@/hooks/usePageTitle";
import type { FeedPreviewData } from "@/services/feed-preview-channel";

export function FeedPreviewPage() {
  const { token } = useParams();
  const [data, setData] = useState<FeedPreviewData | null>(null);
  const [mobile, setMobile] = useState(false);
  usePageTitle("Prévia privada do Feed");
  useEffect(() => {
    if (!token || !/^[\da-f-]{36}$/i.test(token)) return;
    const channel = new BroadcastChannel(`feed-preview:${token}`);
    channel.onmessage = (event: MessageEvent<FeedPreviewData>) => {
      if (event.data?.revision && Array.isArray(event.data.categories)) setData(event.data);
    };
    channel.postMessage("ready");
    return () => channel.close();
  }, [token]);
  return <main className="min-h-screen bg-muted">
    <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b bg-genesis-surface p-4">
      <div><h1 className="font-bold">Prévia privada do Feed</h1><p className="text-xs text-genesis-muted">Não publica nem salva alterações. Volte ao editor para continuar.</p></div>
      <div className="flex gap-2" role="group" aria-label="Formato da prévia"><Button variant={mobile ? "outline" : "secondary"} aria-pressed={!mobile} onClick={() => setMobile(false)}><Monitor />Desktop</Button><Button variant={mobile ? "secondary" : "outline"} aria-pressed={mobile} onClick={() => setMobile(true)}><Smartphone />Mobile</Button></div>
    </header>
    {data ? <div className={`mx-auto min-h-[calc(100vh-5rem)] bg-background shadow-sm ${mobile ? "max-w-[390px]" : "max-w-[1280px]"}`}><PrivateArticlePreview revision={data.revision} categories={data.categories} /></div> : <Empty className="mx-auto mt-12 max-w-xl border bg-background"><EmptyHeader><EmptyMedia variant="icon"><Eye /></EmptyMedia><EmptyTitle>Aguardando o editor</EmptyTitle><EmptyDescription>Se a prévia expirou ou o editor foi fechado, abra novamente pelo botão Pré-visualizar da matéria.</EmptyDescription></EmptyHeader></Empty>}
  </main>;
}
