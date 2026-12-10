import { NavLink } from "react-router-dom";
import { CalendarDays, Link2, ListChecks, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/shadcn/button";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";

const calendarPermissions = [
  "calendar_integration.read",
  "calendar_integration.manage",
  "calendar_integration.sync",
] as const;

function sectionLink(isActive: boolean) {
  return `inline-flex min-h-9 min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-sm px-3 py-1 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${isActive ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`;
}

function LockedSection({ label, icon: Icon }: { label: string; icon: typeof CalendarDays }) {
  return (
    <Button
      type="button"
      variant="ghost"
      disabled
      aria-label={`${label} (sem permissão)`}
      className="h-9 min-w-0 flex-1 gap-2 rounded-sm px-3 py-1 text-sm font-medium"
    >
      <Icon aria-hidden="true" data-icon="inline-start" />
      {label}
      <LockKeyhole aria-hidden="true" data-icon="inline-end" />
    </Button>
  );
}

export function PollAreaNavigation() {
  const { user } = useAuth();
  const canReadCalendar = calendarPermissions.some((permission) => hasPermission(user, permission));
  const canReadManagement = ["poll.read", "poll.results.read", "participation.read"]
    .some((permission) => hasPermission(user, permission));

  return (
    <nav aria-label="Seções de enquetes" className="-mt-2 inline-flex h-11 w-full max-w-lg min-w-0 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground">
      {canReadCalendar
        ? <NavLink to="/enquetes/calendario" className={({ isActive }) => sectionLink(isActive)}><CalendarDays aria-hidden="true" data-icon="inline-start" />Calendário</NavLink>
        : <LockedSection label="Calendário" icon={CalendarDays} />}
      {canReadManagement
        ? <NavLink to="/enquetes/gestao" className={({ isActive }) => sectionLink(isActive)}><ListChecks aria-hidden="true" data-icon="inline-start" />Gestão</NavLink>
        : <LockedSection label="Gestão" icon={ListChecks} />}
      {canReadCalendar
        ? <NavLink to="/enquetes/integracao" className={({ isActive }) => sectionLink(isActive)}><Link2 aria-hidden="true" data-icon="inline-start" />Integração Google</NavLink>
        : <LockedSection label="Integração Google" icon={Link2} />}
    </nav>
  );
}
