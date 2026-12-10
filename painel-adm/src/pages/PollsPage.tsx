import { useState } from "react";
import { Link } from "react-router-dom";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/shadcn/button";
import { Input } from "@/components/ui/shadcn/input";
import { Field, FieldGroup, FieldLabel, FieldDescription } from "@/components/ui/shadcn/field";
import { PollAreaNavigation } from "@/components/polls/PollAreaNavigation";
import { PollManagement } from "@/components/polls/PollManagement";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { usePageTitle } from "@/hooks/usePageTitle";
export function PollsPage() {
  const { user } = useAuth();
  return hasPermission(user,"poll.read") ? <PollManagement /> : <PollDirectAccess />;
}
function PollDirectAccess() {
  usePageTitle("Enquetes");
  const [id,setId]=useState("");
  return <AppShell><div className="flex flex-col gap-6"><PageHeader eyebrow="Operação" title="Enquetes" description="Abra os resultados ou mensagens de uma enquete autorizada." /><PollAreaNavigation /><FieldGroup className="max-w-lg"><Field><FieldLabel htmlFor="direct-poll-id">ID da enquete</FieldLabel><Input id="direct-poll-id" name="pollId" autoComplete="off" value={id} onChange={e=>setId(e.target.value)} /><FieldDescription>O catálogo exige poll.read. Seu acesso a resultados e mensagens é independente; informe o ID recebido da equipe.</FieldDescription></Field>{id.trim()?<Button className="min-h-11 self-start" asChild><Link to={`/enquetes/${encodeURIComponent(id.trim())}/resultados`}>Abrir enquete</Link></Button>:<Button disabled className="min-h-11 self-start">Abrir enquete</Button>}</FieldGroup></div></AppShell>;
}
