import { Eye, Inbox, MapPin, MessageCircle, Phone } from "lucide-react";
import { formatDateTime, formatPhone, sourceLabel, whatsappUrl } from "@/lib/formatters";
import type { RegistrationListItem } from "@/types/api";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/shadcn/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";

export function RegistrationList({
  items,
  canReadPhone,
  onView,
}: {
  items: RegistrationListItem[];
  canReadPhone: boolean;
  onView: (id: string) => void;
}) {
  if (items.length === 0) {
    return (
      <Empty><EmptyHeader><Inbox aria-hidden="true" className="size-6 text-muted-foreground" /><EmptyTitle>Nenhum cadastro encontrado</EmptyTitle><EmptyDescription>Ajuste os filtros ou aguarde novos cadastros da campanha. A lista atualiza automaticamente.</EmptyDescription></EmptyHeader></Empty>
    );
  }

  return (
    <>
      <ul aria-label="Submissões em lista móvel" className="divide-y divide-border md:hidden">
        {items.map((item) => {
          const whatsApp = canReadPhone ? whatsappUrl(item.phone) : null;
          return (
            <li key={item.id} className="flex min-w-0 flex-col gap-2 py-4 first:pt-0">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words font-medium text-foreground">{item.name}</h3>
                  <p className="mt-1 break-words text-sm text-muted-foreground">{item.campaignName}</p>
                </div>
                {whatsApp && (
                  <a
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    href={whatsApp}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Abrir WhatsApp de ${item.name}`}
                  >
                    <MessageCircle aria-hidden="true" />
                    WhatsApp
                  </a>
                )}
              </div>
              <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span className="inline-flex min-w-0 items-center gap-1"><MapPin aria-hidden="true" className="size-4 shrink-0" /><span className="break-words">{item.neighborhood}, {item.city}</span></span>
                <span>{sourceLabel(item.source)}</span>
                <span className="text-xs">{formatDateTime(item.createdAt)}</span>
              </p>
              {canReadPhone && <p className="inline-flex items-center gap-1 text-sm text-muted-foreground"><Phone aria-hidden="true" className="size-4" />{formatPhone(item.phone)}</p>}
              <Button variant="outline" className="min-h-11 w-full" onClick={() => onView(item.id)}>
                <Eye data-icon="inline-start" />Ver submissão
              </Button>
            </li>
          );
        })}
      </ul>

      <div className="hidden min-w-0 overflow-x-auto md:block" role="region" aria-label="Tabela de submissões legadas" tabIndex={0}>
        <Table aria-label="Submissões de formulários legados" className="min-w-[850px]">
          <TableHeader><TableRow><TableHead>Ouvinte</TableHead><TableHead>Campanha</TableHead><TableHead>Localidade</TableHead>{canReadPhone && <TableHead>Telefone</TableHead>}<TableHead>Origem</TableHead><TableHead>Data</TableHead><TableHead><span className="sr-only">Ação</span></TableHead></TableRow></TableHeader>
          <TableBody>{items.map((item) => {
            const whatsApp = canReadPhone ? whatsappUrl(item.phone) : null;
            return <TableRow key={item.id}>
              <TableCell><p className="font-semibold">{item.name}</p></TableCell>
              <TableCell className="max-w-[260px] truncate font-medium">{item.campaignName}</TableCell>
              <TableCell><p>{item.city}</p><p className="mt-1 text-xs text-muted-foreground">{item.neighborhood}</p></TableCell>
              {canReadPhone && <TableCell><div className="flex items-center gap-2"><Badge variant={item.phone ? "default" : "outline"}>{formatPhone(item.phone)}</Badge>{whatsApp && <a className="rounded-md p-2 text-green-700 transition-colors hover:bg-green-50 hover:text-green-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={whatsApp} target="_blank" rel="noreferrer" aria-label={`Abrir WhatsApp de ${item.name}`}><MessageCircle aria-hidden="true" /></a>}</div></TableCell>}
              <TableCell>{sourceLabel(item.source)}</TableCell>
              <TableCell className="whitespace-nowrap">{formatDateTime(item.createdAt)}</TableCell>
              <TableCell><Button variant="ghost" size="sm" onClick={() => onView(item.id)}><Eye data-icon="inline-start" />Detalhes</Button></TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>
      </div>
    </>
  );
}
