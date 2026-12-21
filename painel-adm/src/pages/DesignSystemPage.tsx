import { useState } from "react";
import { CalendarDays, ChevronDown, Radio, Trophy, UsersRound, Megaphone, Image, FileText, Shield, Moon, Sun } from "lucide-react";
import { Sidebar, SidebarProvider, SidebarContent, SidebarHeader, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarGroupContent, SidebarMenu, SidebarMenuItem, SidebarMenuButton, SidebarInset, SidebarTrigger, useSidebar } from "@/components/ui/shadcn/sidebar";
import { Avatar, AvatarFallback } from "@/components/ui/shadcn/avatar";
import { Button } from "@/components/ui/shadcn/button";
import { Badge } from "@/components/ui/shadcn/badge";
import { ProgramsPreview } from "@/components/design-preview/ProgramsPreview";
import { PollsPreview } from "@/components/design-preview/PollsPreview";
import { SweepstakesPreview } from "@/components/design-preview/SweepstakesPreview";
import { RegistrationsPreview } from "@/components/design-preview/RegistrationsPreview";
import { cn } from "@/lib/utils";

type View = "programs" | "polls" | "sweepstakes" | "registrations";
const groups = [
  { label: "Operação", items: [{ id: "programs", label: "Programas e grade", icon: Radio }, { id: "polls", label: "Enquetes", icon: CalendarDays }, { id: "sweepstakes", label: "Sorteios", icon: Trophy }, { id: "registrations", label: "Cadastros", icon: UsersRound }, { id: "campaigns", label: "Campanhas", icon: Megaphone }] },
  { label: "Conteúdo", items: [{ id: "banners", label: "Banners institucionais", icon: Image }, { id: "feed", label: "Conteúdo do Feed", icon: FileText }] },
  { label: "Administração", items: [{ id: "access", label: "Acessos e perfil", icon: Shield }] },
];
function PreviewNavigation({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const { setOpenMobile } = useSidebar();
  return <nav aria-label="Navegação demonstrativa">
    {groups.map(group => <SidebarGroup key={group.label}>
      <details open className="group/navgroup">
        <SidebarGroupLabel asChild><summary className="cursor-pointer list-none justify-between focus-visible:ring-2 focus-visible:ring-sidebar-ring"><span>{group.label}</span><ChevronDown aria-hidden="true" className="size-3.5 transition-transform group-open/navgroup:rotate-180" /></summary></SidebarGroupLabel>
        <SidebarGroupContent><SidebarMenu>{group.items.map(item => <SidebarMenuItem key={item.id}>
        <SidebarMenuButton isActive={view === item.id} disabled={!["programs", "polls", "sweepstakes", "registrations"].includes(item.id)} aria-current={view === item.id ? "page" : undefined}
          onClick={() => { onChange(item.id as View); setOpenMobile(false); }}>
          <item.icon aria-hidden="true" /><span>{item.label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>)}</SidebarMenu></SidebarGroupContent>
      </details>
    </SidebarGroup>)}
  </nav>;
}
export function DesignSystemPage() {
  const [view, setView] = useState<View>("polls");
  const [dark, setDark] = useState(false);
  return <div className={cn("plan025-preview min-h-svh bg-background text-foreground", dark && "dark")} data-preview-theme={dark ? "dark" : "light"}>
    <SidebarProvider>
      <a href="#preview-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:p-3 focus:ring-2 focus:ring-ring">Pular para o conteúdo</a>
      <Sidebar collapsible="icon" variant="sidebar">
        <SidebarHeader className="px-4 py-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-1">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Radio aria-hidden="true" /></span>
            <div className="group-data-[collapsible=icon]:hidden"><p className="text-sm font-semibold">Ecossistema Digital 88FM</p><p className="text-xs text-muted-foreground">Rádio 88 FM</p></div>
          </div>
        </SidebarHeader>
        <SidebarContent><PreviewNavigation view={view} onChange={setView} /></SidebarContent>
        <SidebarFooter className="border-t p-3">
          <div className="flex min-w-0 items-center gap-3 rounded-lg border border-sidebar-border bg-sidebar-accent/40 p-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
            <Avatar className="size-9"><AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">88</AvatarFallback></Avatar>
            <div className="min-w-0 group-data-[collapsible=icon]:hidden"><p className="truncate text-sm font-medium">Perfil demonstrativo</p><p className="truncate text-xs text-muted-foreground">Acesso de prévia</p></div>
          </div>
          <p className="px-1 text-[0.7rem] text-muted-foreground group-data-[collapsible=icon]:hidden">Fixtures sintéticas · uso local</p>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0 bg-background">
        <header className="flex min-h-16 items-center justify-between gap-3 border-b px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3"><SidebarTrigger aria-label="Alternar navegação" /><span className="truncate text-sm text-muted-foreground">Painel administrativo</span></div>
          <div className="flex items-center gap-2"><Badge variant="outline">Prévia · revisão 3</Badge><Button variant="ghost" size="icon" aria-label={dark ? "Ativar tema claro" : "Ativar tema escuro"} aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}</Button></div>
        </header>
        <main id="preview-content" tabIndex={-1} className="flex min-w-0 flex-col gap-6 p-3 outline-none sm:p-5 lg:p-6">
          {view === "programs" ? <ProgramsPreview /> : view === "polls" ? <PollsPreview /> : view === "sweepstakes" ? <SweepstakesPreview /> : <RegistrationsPreview />}
        </main>
      </SidebarInset>
    </SidebarProvider>
  </div>;
}
