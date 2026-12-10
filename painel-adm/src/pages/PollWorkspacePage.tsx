import { Link, useParams } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/shadcn/button";
import { PollWorkspace } from "@/components/polls/PollWorkspace";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { usePageTitle } from "@/hooks/usePageTitle";
export function PollWorkspacePage() {
  const { id="" }=useParams(); const { user }=useAuth();
  usePageTitle("Resultados e participações");
  if(!user||(!hasPermission(user,"poll.results.read")&&!hasPermission(user,"participation.read")))return <main><h1>Acesso não autorizado</h1><p>Seu perfil não possui acesso a resultados ou mensagens.</p></main>;
  return <AppShell><div className="flex min-w-0 flex-col gap-5"><h1 className="font-display text-3xl font-semibold">Resultados e participações</h1><Button variant="outline" className="min-h-11 self-start" asChild><Link to={`/enquetes/gestao?pollId=${encodeURIComponent(id)}`}>Voltar às enquetes</Link></Button><div className="border-y border-border bg-background"><PollWorkspace id={id} /></div></div></AppShell>;
}
