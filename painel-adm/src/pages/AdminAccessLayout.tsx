import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs";

const accessTabs = [
  { label: "Usuários", path: "/administracao/acessos/usuarios", permissions: ["user.read"] },
  { label: "Papéis", path: "/administracao/acessos/papeis", permissions: ["role.read", "permission.read"] },
  { label: "Acesso por tela", path: "/administracao/acessos/telas", permissions: ["user.read", "user.permissions.read"] },
];

export function AdminAccessLayout() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  usePageTitle("Administração de acessos");
  const visibleTabs = accessTabs.filter((tab) => tab.permissions.every((permission) => hasPermission(user, permission)));

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Equipe e segurança"
          title="Administração"
          description="Gerencie usuários, papéis e permissões de acesso do sistema em um só lugar."
        />
        {visibleTabs.length > 0 && <Tabs value={visibleTabs.find((tab) => location.pathname === tab.path || location.pathname.startsWith(`${tab.path}/`))?.path ?? visibleTabs[0].path} onValueChange={navigate}>
          <TabsList aria-label="Seções de acessos" className="h-auto w-full justify-start overflow-x-auto sm:w-fit">
            {visibleTabs.map((tab) => <TabsTrigger key={tab.path} value={tab.path}>{tab.label}</TabsTrigger>)}
          </TabsList>
        </Tabs>}
        <Outlet />
      </div>
    </AppShell>
  );
}
