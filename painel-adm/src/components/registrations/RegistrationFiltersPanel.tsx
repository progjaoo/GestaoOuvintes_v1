import { useState } from "react";
import { ChevronDown, Filter, RotateCcw, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";
import type { Campaign, RegistrationSortBy, SortDirection } from "@/types/api";

export interface RegistrationFilterForm {
  campaignId: string;
  q: string;
  city: string;
  neighborhood: string;
  startDate: string;
  endDate: string;
  hasPhone: "" | "true" | "false";
  sortBy: RegistrationSortBy;
  sortDirection: SortDirection;
}

export const emptyRegistrationFilters: RegistrationFilterForm = {
  campaignId: "",
  q: "",
  city: "",
  neighborhood: "",
  startDate: "",
  endDate: "",
  hasPhone: "",
  sortBy: "createdAt",
  sortDirection: "desc",
};

function getActiveFilterLabels(value: RegistrationFilterForm, campaigns: Campaign[]) {
  const labels: Array<{ key: keyof RegistrationFilterForm; label: string }> = [];
  const campaign = campaigns.find((item) => item.id === value.campaignId);

  if (campaign) labels.push({ key: "campaignId", label: `Campanha: ${campaign.name}` });
  if (value.q.trim()) labels.push({ key: "q", label: `Busca: ${value.q.trim()}` });
  if (value.city.trim()) labels.push({ key: "city", label: `Cidade: ${value.city.trim()}` });
  if (value.neighborhood.trim()) labels.push({ key: "neighborhood", label: `Bairro: ${value.neighborhood.trim()}` });
  if (value.startDate) labels.push({ key: "startDate", label: `Desde: ${value.startDate}` });
  if (value.endDate) labels.push({ key: "endDate", label: `Até: ${value.endDate}` });
  if (value.hasPhone) {
    labels.push({ key: "hasPhone", label: value.hasPhone === "true" ? "Com telefone" : "Sem telefone" });
  }

  return labels;
}

export function RegistrationFiltersPanel({
  value,
  campaigns,
  activeCount,
  canReadPhone,
  onChange,
  onClear,
}: {
  value: RegistrationFilterForm;
  campaigns: Campaign[];
  activeCount: number;
  canReadPhone: boolean;
  onChange: (value: RegistrationFilterForm) => void;
  onClear: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const activeLabels = getActiveFilterLabels(value, campaigns);
  const secondaryFilterCount = [
    value.city,
    value.neighborhood,
    value.startDate,
    value.endDate,
    ...(canReadPhone ? [value.hasPhone] : []),
  ].filter(Boolean).length;

  const update = (field: keyof RegistrationFilterForm, fieldValue: string) => {
    onChange({ ...value, [field]: fieldValue });
  };

  const removeFilter = (field: keyof RegistrationFilterForm) => {
    onChange({
      ...value,
      [field]: emptyRegistrationFilters[field],
    });
  };

  return (
    <section aria-label="Filtros de formulários legados" className="flex min-w-0 flex-col gap-3 border-y border-border py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <FieldGroup className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(12rem,1fr)]">
          <Field className="min-w-0">
            <FieldLabel htmlFor="filter-q">Busca geral</FieldLabel>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="filter-q"
                value={value.q}
                onChange={(event) => update("q", event.target.value)}
                placeholder={canReadPhone ? "Nome, localidade, telefone ou campanha" : "Nome, localidade ou campanha"}
                className="pl-9"
              />
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="campaign">Campanha</FieldLabel>
            <Select value={value.campaignId || "all"} onValueChange={(next) => update("campaignId", next === "all" ? "" : next)}><SelectTrigger id="campaign"><SelectValue placeholder="Todas" /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todas</SelectItem>{campaigns.map((campaign) => <SelectItem key={campaign.id} value={campaign.id}>{campaign.name}</SelectItem>)}</SelectGroup></SelectContent></Select>
          </Field>
        </FieldGroup>
        <div className="flex flex-wrap gap-2 sm:shrink-0">
          <Button type="button" variant="outline" className="min-h-11 flex-1 sm:flex-none" aria-expanded={expanded} aria-controls="registration-advanced-filters" onClick={() => setExpanded((current) => !current)}>
            <Filter data-icon="inline-start" />
            Mais filtros{secondaryFilterCount > 0 ? ` (${secondaryFilterCount})` : ""}
            <ChevronDown aria-hidden="true" className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
          </Button>
          <Button variant="ghost" className="min-h-11" aria-label="Limpar filtros" onClick={onClear} disabled={activeCount === 0}><RotateCcw data-icon="inline-start" />Limpar</Button>
        </div>
      </div>

      {expanded && (
        <div id="registration-advanced-filters" className="border-t border-border pt-4">
          <FieldGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="filter-city">Cidade</FieldLabel>
              <Input id="filter-city" value={value.city} onChange={(event) => update("city", event.target.value)} placeholder="Cidade" />
            </Field>
            <Field>
              <FieldLabel htmlFor="filter-neighborhood">Bairro</FieldLabel>
              <Input id="filter-neighborhood" value={value.neighborhood} onChange={(event) => update("neighborhood", event.target.value)} placeholder="Bairro" />
            </Field>
            {canReadPhone && (
              <Field>
                <FieldLabel htmlFor="filter-phone">Telefone</FieldLabel>
                <Select value={value.hasPhone || "all"} onValueChange={(next) => update("hasPhone", next === "all" ? "" : next)}><SelectTrigger id="filter-phone"><SelectValue placeholder="Todos" /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Todos</SelectItem><SelectItem value="true">Com telefone</SelectItem><SelectItem value="false">Sem telefone</SelectItem></SelectGroup></SelectContent></Select>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="filter-start">Data inicial</FieldLabel>
              <Input id="filter-start" type="date" value={value.startDate} onChange={(event) => update("startDate", event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="filter-end">Data final</FieldLabel>
              <Input id="filter-end" type="date" value={value.endDate} onChange={(event) => update("endDate", event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="filter-sort-by">Ordenar por</FieldLabel>
              <Select value={value.sortBy} onValueChange={(next) => update("sortBy", next)}><SelectTrigger id="filter-sort-by"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="createdAt">Data do cadastro</SelectItem><SelectItem value="name">Nome</SelectItem><SelectItem value="city">Cidade</SelectItem></SelectGroup></SelectContent></Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="filter-sort-direction">Direção</FieldLabel>
              <Select value={value.sortDirection} onValueChange={(next) => update("sortDirection", next)}><SelectTrigger id="filter-sort-direction"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="desc">Mais recente / Z-A</SelectItem><SelectItem value="asc">Mais antigo / A-Z</SelectItem></SelectGroup></SelectContent></Select>
            </Field>
          </FieldGroup>
        </div>
      )}

      <p className="text-xs text-muted-foreground">{activeCount > 0 ? `${activeCount} filtro(s) ativo(s).` : "A lista mostra submissões históricas; nome igual não cria vínculo com perfil de ouvinte."} Atualização automática.</p>

      {activeLabels.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {activeLabels.map((filter) => (
              <Badge key={filter.key} variant="outline" className="gap-1 rounded-full py-1.5 font-medium"><span>{filter.label}</span><Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Remover filtro: ${filter.label}`} onClick={() => removeFilter(filter.key)}><X aria-hidden="true" /></Button></Badge>
            ))}
          </div>
        )}
    </section>
  );
}
