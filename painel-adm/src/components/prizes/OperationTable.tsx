import { Link } from "react-router-dom";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/shadcn/table";
import { formatDateTime } from "@/lib/formatters";
import type { PromotionOperation } from "@/types/promotion-operations";
import { awardLabels } from "./prize-utils";
import { operationAwardLink } from "./operation-links";
export function OperationTable({ rows, base, label = "Operação de promoções" }: { rows: PromotionOperation[]; base?: URLSearchParams; label?: string }) {
  return <Table aria-label={label} className="min-w-[960px] [&_td]:px-4 [&_td]:py-4 [&_th]:px-4">
    <TableHeader><TableRow>{["Promoção / prêmio", "Contemplado", "Inscrição", "Situação", "Alocação (Brasília)", "Prazo de retirada", "Operação"].map((title) => <TableHead scope="col" key={title}>{title}</TableHead>)}</TableRow></TableHeader>
    <TableBody>{rows.map((row) => <TableRow key={row.id}>
      <TableCell className="max-w-64 break-words"><p className="font-semibold">{row.campaign.title}</p><p className="mt-1 text-xs text-genesis-muted">{row.prize.title}</p></TableCell>
      <TableCell className="max-w-52 break-words"><p>{row.listener.name || "Nome indisponível"}</p><p className="mt-1 text-xs text-genesis-muted">{[row.listener.neighborhood, row.listener.city].filter(Boolean).join(" · ") || "Localidade indisponível"}</p></TableCell>
      <TableCell className="break-all tabular-nums">{row.registrationNumber}</TableCell><TableCell>{awardLabels[row.status]}</TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(row.allocatedAt)}</TableCell><TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(row.prize.pickupDeadline)}</TableCell>
      <TableCell><Link className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-semibold text-genesis-primary underline underline-offset-4 hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-genesis-primary" to={operationAwardLink(row.campaign.id, row.id, base)} aria-label={`Abrir operação da inscrição ${row.registrationNumber}`}>Abrir operação</Link></TableCell>
    </TableRow>)}</TableBody>
  </Table>;
}
