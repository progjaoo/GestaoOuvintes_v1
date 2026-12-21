import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/services/permissions';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { PaginationControls } from '@/components/registrations/PaginationControls';
export function SweepstakeTargetSelector({ value, onChange }: { value: string; onChange: (value:string)=>void }) {
  const {user}=useAuth();const scope=JSON.stringify([user?.id,[...(user?.permissions??[])].sort()]);
  return <Selector key={scope} scope={scope} value={value} onChange={onChange} allowed={hasPermission(user,'sweepstake.page.read')} />;
}
function Selector({scope,value,onChange,allowed}:{scope:string;value:string;onChange:(value:string)=>void;allowed:boolean}) {
  const [page,setPage]=useState(1);
  const query=useQuery({queryKey:['sweepstake-banner-targets',scope,page],queryFn:({signal})=>api.listSweepstakes({page,pageSize:20,state:'published'},signal),enabled:allowed,gcTime:0,retry:false});
  return <div className="flex flex-col gap-3"><Field label="Sorteio publicado de destino" htmlFor="banner-sweepstake"><Select id="banner-sweepstake" required value={value} onChange={e=>onChange(e.target.value)} disabled={!allowed||query.isError||query.isPending}><option value="">Selecione um sorteio</option>{value&&!query.data?.items.some(item=>item.id===value)&&<option value={value}>Destino selecionado (validação pelo servidor)</option>}{!query.isError&&query.data?.items.map(item=><option key={item.id} value={item.id}>{item.draft.title}</option>)}</Select></Field>{!allowed&&<p>Permissão sweepstake.page.read necessária para consultar destinos.</p>}{query.isPending&&allowed&&<p role="status">Carregando destinos...</p>}{query.isError&&<div role="alert">Não foi possível consultar destinos.<Button variant="outline" onClick={()=>void query.refetch()}>Tentar novamente</Button></div>}{query.data&&!query.isError&&<PaginationControls pagination={query.data.pagination} onPageChange={setPage} />}<p className="text-xs text-genesis-muted">O link acompanha o endereço canônico do sorteio. Fora do ar ou arquivado, o banner não será exibido publicamente.</p></div>;
}
