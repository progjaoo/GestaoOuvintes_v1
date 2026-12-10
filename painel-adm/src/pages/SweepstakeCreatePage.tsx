import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AppShell, PageHeader } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/shadcn/button';
import { SweepstakeEditor } from '@/components/sweepstakes/SweepstakeEditor';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/services/permissions';
import { usePageTitle } from '@/hooks/usePageTitle';

export function SweepstakeCreatePage() {
  const { user } = useAuth();
  const scope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  return <CreateContent key={scope} />;
}

function CreateContent() {
  usePageTitle('Novo sorteio');
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [created, setCreated] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  return <AppShell><div className="mx-auto flex w-full max-w-[88rem] min-w-0 flex-col gap-5 sm:gap-6 [&_button]:min-h-11 [&_select]:min-h-11">
    <Button asChild variant="ghost" className="w-fit px-0"><Link to="/sorteios"><ArrowLeft aria-hidden="true" />Voltar aos sorteios</Link></Button>
    <PageHeader eyebrow="Sorteios" title="Novo sorteio" description="Crie uma página em rascunho. Nenhuma inscrição ou apuração será iniciada automaticamente." />
    {created ? <p role="status">Rascunho criado. A consulta da página exige a permissão sweepstake.page.read. Nada foi publicado ou aberto.</p> : hasPermission(user, 'sweepstake.page.edit') ? <SweepstakeEditor onSaved={item => {
      if (!active.current) return;
      if (hasPermission(user, 'sweepstake.page.read')) navigate(`/sorteios/${item.id}`, { replace: true });
      else setCreated(true);
    }} /> : <p role="alert">Acesso não autorizado para criar sorteios.</p>}
  </div></AppShell>;
}
