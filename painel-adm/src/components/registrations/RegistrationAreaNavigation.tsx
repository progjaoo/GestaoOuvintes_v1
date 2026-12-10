import { NavLink, useLocation } from "react-router-dom";
import { hasPermission } from "@/services/permissions";
import { useAuth } from "@/contexts/AuthContext";

export function RegistrationAreaNavigation() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const canReadListeners = hasPermission(user, "listener.read")
    && import.meta.env.VITE_LISTENER_ACCOUNTS_ENABLED === "true";

  return (
    <nav aria-label="Áreas de cadastros" className="-mt-2 flex min-w-0 gap-1 overflow-x-auto border-b border-border">
      {canReadListeners && <NavLink to="/ouvintes/perfis" className={({ isActive }) => `inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${isActive || pathname.startsWith("/ouvintes/perfis") ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>Ouvintes</NavLink>}
      <NavLink to="/ouvintes/cadastros" className={({ isActive }) => `inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${isActive ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>Formulários legados</NavLink>
    </nav>
  );
}
