import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Download,
  FileSpreadsheet,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { dateInputToIso } from "@/lib/formatters";
import type { RegistrationFilters } from "@/types/api";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/shadcn/button";
import { LoadingBlock } from "@/components/ui/LoadingBlock";
import {
  emptyRegistrationFilters,
  RegistrationFiltersPanel,
  type RegistrationFilterForm,
} from "@/components/registrations/RegistrationFiltersPanel";
import { RegistrationList } from "@/components/registrations/RegistrationList";
import { RegistrationDetailDialog } from "@/components/registrations/RegistrationDetailDialog";
import { PaginationControls } from "@/components/registrations/PaginationControls";
import { RegistrationAreaNavigation } from "@/components/registrations/RegistrationAreaNavigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { usePageTitle } from "@/hooks/usePageTitle";

function toApiFilters(
  filters: RegistrationFilterForm,
  page = 1,
): RegistrationFilters {
  return {
    page,
    pageSize: 20,
    campaignId: filters.campaignId || undefined,
    q: filters.q.trim() || undefined,
    city: filters.city.trim() || undefined,
    neighborhood: filters.neighborhood.trim() || undefined,
    startDate: dateInputToIso(filters.startDate),
    endDate: dateInputToIso(filters.endDate, true),
    hasPhone:
      filters.hasPhone === "" ? undefined : filters.hasPhone === "true",
    sortBy: filters.sortBy,
    sortDirection: filters.sortDirection,
  };
}

export function RegistrationsPage() {
  usePageTitle("Cadastros de ouvintes");
  const { user } = useAuth();
  const canReadPhone = hasPermission(user, "listener.phone.read");
  const [filters, setFilters] = useState(emptyRegistrationFilters);
  const [debouncedFilters, setDebouncedFilters] = useState(emptyRegistrationFilters);
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);

  const apiFilters = useMemo(
    () => toApiFilters(debouncedFilters, page),
    [debouncedFilters, page],
  );
  const campaignsQuery = useQuery({
    queryKey: ["campaigns"],
    queryFn: () => api.listCampaigns(),
  });
  const registrationsQuery = useQuery({
    queryKey: ["registrations", apiFilters],
    queryFn: () => api.listRegistrations(apiFilters),
    placeholderData: (previous) => previous,
    refetchOnWindowFocus: true,
  });

  const activeFilterCount = [
    filters.campaignId,
    filters.q,
    filters.city,
    filters.neighborhood,
    filters.startDate,
    filters.endDate,
    ...(canReadPhone ? [filters.hasPhone] : []),
  ].filter(Boolean).length;

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
        return;
      }
      setDebouncedFilters(filters);
    }, 450);

    return () => window.clearTimeout(timeout);
  }, [filters]);

  const updateFilters = (nextFilters: RegistrationFilterForm) => {
    setFilters(nextFilters);
    setPage(1);
  };

  const clearFilters = () => {
    setFilters(emptyRegistrationFilters);
    setDebouncedFilters(emptyRegistrationFilters);
    setPage(1);
  };

  const refreshing = [
    campaignsQuery,
    registrationsQuery,
  ].some((query) => query.isFetching);

  const refreshData = async () => {
    await Promise.all([
      campaignsQuery.refetch(),
      registrationsQuery.refetch(),
    ]);
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    setExporting(format);
    try {
      const apiExportFilters = toApiFilters(debouncedFilters);
      const filters = {
        campaignId: apiExportFilters.campaignId,
        q: apiExportFilters.q,
        sortBy: apiExportFilters.sortBy,
        sortDirection: apiExportFilters.sortDirection,
        city: apiExportFilters.city,
        neighborhood: apiExportFilters.neighborhood,
        startDate: apiExportFilters.startDate,
        endDate: apiExportFilters.endDate,
        hasPhone: apiExportFilters.hasPhone,
      };
      await api.exportRegistrations(format, filters);
      toast.success(`Arquivo ${format.toUpperCase()} gerado com sucesso.`);
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : "Não foi possível exportar.",
      );
    } finally {
      setExporting(null);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1500px] flex-col gap-6">
        <PageHeader
          eyebrow="Relacionamento"
          title="Cadastros"
          description="Perfis de ouvintes e formulários legados, organizados por tipo de registro."
          actions={
            <>
              <Button
                variant="outline"
                onClick={() => void refreshData()}
                disabled={refreshing}
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                />
                Atualizar
              </Button>
              {hasPermission(user, "registration.export") && (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => handleExport("csv")}
                    disabled={Boolean(exporting)}
                  >
                    <Download className="h-4 w-4" />
                    CSV
                  </Button>
                  <Button
                    onClick={() => handleExport("xlsx")}
                    disabled={Boolean(exporting)}
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    Excel
                  </Button>
                </>
              )}
            </>
          }
        />
        <RegistrationAreaNavigation />
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold tracking-tight">Submissões de formulários legados</h2>
          <p className="text-sm text-muted-foreground">Histórico de campanhas consultado pelo registro de cada submissão.</p>
        </div>

        <RegistrationFiltersPanel
          value={filters}
          campaigns={campaignsQuery.data?.items ?? []}
          activeCount={activeFilterCount}
          canReadPhone={canReadPhone}
          onChange={updateFilters}
          onClear={clearFilters}
        />

        {registrationsQuery.data && !registrationsQuery.isError && (
          <p role="status" className="text-sm text-muted-foreground">
            {registrationsQuery.data.pagination.total.toLocaleString("pt-BR")} {registrationsQuery.data.pagination.total === 1 ? "submissão encontrada" : "submissões encontradas"}
          </p>
        )}

        {registrationsQuery.isLoading ? (
          <LoadingBlock />
        ) : registrationsQuery.isError ? (
          <Alert variant="destructive"><AlertTitle>Não foi possível carregar os cadastros</AlertTitle><AlertDescription className="flex flex-wrap items-center justify-between gap-3">Verifique se a API está disponível e tente novamente.<Button variant="outline" onClick={() => void registrationsQuery.refetch()}>Tentar novamente</Button></AlertDescription></Alert>
        ) : (
          <>
            <RegistrationList
              items={registrationsQuery.data?.items ?? []}
              canReadPhone={canReadPhone}
              onView={setDetailId}
            />
            {registrationsQuery.data && (
              <PaginationControls
                pagination={registrationsQuery.data.pagination}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </div>

      <RegistrationDetailDialog
        registrationId={detailId}
        onClose={() => setDetailId(null)}
      />
    </AppShell>
  );
}
