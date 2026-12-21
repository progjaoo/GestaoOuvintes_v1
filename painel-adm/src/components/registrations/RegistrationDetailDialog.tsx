import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, MapPin, Megaphone, Phone } from "lucide-react";
import { api } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { formatDateTime, formatPhone, sourceLabel } from "@/lib/formatters";
import { Badge } from "@/components/ui/shadcn/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/shadcn/sheet";
import { LoadingBlock } from "@/components/ui/LoadingBlock";

function DetailItem({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="min-w-0 border-b border-border py-3">
      <p className="text-xs font-medium text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 break-words text-sm font-medium text-foreground">
        {value || "Não informado"}
      </p>
    </div>
  );
}

export function RegistrationDetailDialog({
  registrationId,
  onClose,
}: {
  registrationId: string | null;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const canReadPhone = hasPermission(user, "listener.phone.read");
  const query = useQuery({
    queryKey: ["registration", registrationId],
    queryFn: () => api.getRegistration(registrationId!),
    enabled: Boolean(registrationId),
  });

  return (
    <Sheet open={Boolean(registrationId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader><SheetTitle>Detalhe da submissão</SheetTitle><SheetDescription>Registro histórico da campanha; coincidência de nome não vincula esta submissão a um perfil de ouvinte.</SheetDescription></SheetHeader>
        <div className="mt-6 flex flex-col gap-5">
      {query.isLoading && <LoadingBlock />}
      {query.isError && (
        <p role="alert" className="border-y border-destructive/30 py-4 text-sm font-medium text-destructive">
          Não foi possível carregar este cadastro.
        </p>
      )}
      {query.data && (
        <div className="space-y-5">
          <div className="flex min-w-0 flex-col gap-2 border-b border-border pb-4">
              <h3 className="break-words text-xl font-semibold text-foreground">
                {query.data.name}
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge variant="secondary">{query.data.campaignName}</Badge>
                {canReadPhone && <Badge variant={query.data.phone ? "default" : "outline"}>
                  {query.data.phone ? "Com telefone" : "Sem telefone"}
                </Badge>}
              </div>
          </div>

          <dl aria-label="Dados da submissão" className="grid gap-x-6 sm:grid-cols-2">
            {canReadPhone && <DetailItem label="Telefone" value={formatPhone(query.data.phone)} />}
            <DetailItem label="Origem" value={sourceLabel(query.data.source)} />
            <DetailItem label="Bairro" value={query.data.neighborhood} />
            <DetailItem label="Cidade" value={query.data.city} />
            <DetailItem
              label="Cadastrado em"
              value={formatDateTime(query.data.createdAt)}
            />
            <DetailItem
              label="Aviso de privacidade"
              value={query.data.privacyNoticeVersion}
            />
          </dl>

          <section aria-label="Consentimentos" className="flex flex-col divide-y divide-border border-y border-border">
              <div className="flex gap-3 py-4">
              <CheckCircle2 className="size-5 shrink-0 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-foreground">Privacidade reconhecida</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDateTime(query.data.privacyAcknowledgedAt)}
                </p>
              </div>
            </div>
            <div className="flex gap-3 py-4">
              <Megaphone className="size-5 shrink-0 text-primary" />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Comunicação: {query.data.marketingOptIn ? "aceita" : "não aceita"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {query.data.marketingOptInAt
                    ? formatDateTime(query.data.marketingOptInAt)
                    : "Sem aceite adicional"}
                </p>
              </div>
            </div>
          </section>

          <div>
            <h4 className="mb-2 text-sm font-semibold text-foreground">Rastreamento</h4>
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <DetailItem label="UTM source" value={query.data.utmSource} />
              <DetailItem label="UTM medium" value={query.data.utmMedium} />
              <DetailItem label="UTM campaign" value={query.data.utmCampaign} />
              <DetailItem label="UTM content" value={query.data.utmContent} />
            </dl>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-border pt-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              {query.data.city}
            </span>
            {canReadPhone && query.data.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3.5 w-3.5" />
                Telefone informado
              </span>
            )}
          </div>
        </div>
      )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
