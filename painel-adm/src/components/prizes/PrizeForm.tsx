import { useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Button } from "@/components/ui/shadcn/button";
import { Input } from "@/components/ui/shadcn/input";
import { Field } from "@/components/ui/Field";
import type { PromotionPrize } from "@/types/promotion-prizes";
import { isConflict, operationError } from "./prize-utils";

export function PrizeForm({ campaignId, prize, enabled, onSaved, onError, onCancel }: { campaignId: string; prize?: PromotionPrize; enabled: boolean; onSaved: () => Promise<unknown>; onError: (error: unknown) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(prize?.title ?? "");
  const [description, setDescription] = useState(prize?.description ?? "");
  const [quantity, setQuantity] = useState(String(prize?.quantity ?? 1));
  const [location, setLocation] = useState(prize?.pickupLocation ?? "");
  const [address, setAddress] = useState(prize?.pickupAddress ?? "");
  const [instructions, setInstructions] = useState(prize?.pickupInstructions ?? "");
  const [deadline, setDeadline] = useState(prize ? new Date(new Date(prize.pickupDeadline).getTime() - 3 * 3600000).toISOString().slice(0, 16) : "");
  const [allowThirdParty, setAllowThirdParty] = useState(prize?.allowThirdParty ?? false);
  const token = useRef(crypto.randomUUID());
  const mutation = useMutation({ gcTime: 0, mutationFn: () => api.savePromotionPrize(campaignId, prize?.id ?? null, { title: title.trim(), description: description.trim(), quantity: Number(quantity), pickupLocation: location.trim(), pickupAddress: address.trim(), pickupInstructions: instructions.trim(), pickupDeadline: new Date(`${deadline}:00-03:00`).toISOString(), allowThirdParty, ...(prize ? { expectedVersion: prize.version } : {}) }, token.current), onSuccess: async () => { await onSaved(); onCancel(); }, onError });
  const disabled = !enabled || prize?.frozen || mutation.isPending || isConflict(mutation.error);
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!disabled && event.currentTarget.checkValidity()) mutation.mutate(); }
  return <form onSubmit={submit} onChange={() => { token.current = crypto.randomUUID(); }} aria-label={prize ? "Editar prêmio" : "Configurar prêmio"} className="space-y-4 border-t border-border pt-5">
    <h3 className="text-lg font-semibold">{prize ? "Editar prêmio" : "Configurar prêmio"}</h3>
    {mutation.isError && <p role="alert">{operationError(mutation.error)}</p>}
    {prize?.frozen && <p role="status">Prêmio congelado após alocação. Endereço, prazo e quantidades não podem ser alterados.</p>}
    <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
      <Field label="Título do prêmio" htmlFor="prize-title"><Input id="prize-title" required minLength={2} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Quantidade disponível no catálogo" htmlFor="prize-quantity"><Input id="prize-quantity" required type="number" min={1} max={100} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
      <Field label="Descrição do prêmio" htmlFor="prize-description"><Input id="prize-description" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="Local de retirada" htmlFor="prize-location"><Input id="prize-location" required minLength={2} maxLength={160} value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
      <Field label="Endereço de retirada" htmlFor="prize-address" hint="Endereço do ponto comercial de retirada, não residencial."><Input id="prize-address" required minLength={5} maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
      <Field label="Prazo de retirada (Brasília)" htmlFor="prize-deadline"><Input id="prize-deadline" required type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
      <Field label="Orientações de retirada" htmlFor="prize-instructions"><Input id="prize-instructions" maxLength={500} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Field>
      <label className="flex gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={allowThirdParty} onChange={(e) => setAllowThirdParty(e.target.checked)} />Permitir retirada por terceiro com nome e CPF do contemplado. Conhecer o CPF não comprova autorização.</label>
      <div className="sm:col-span-2"><Button type="submit">Salvar prêmio</Button></div>
    </fieldset>
    <Button variant="ghost" onClick={onCancel}>Cancelar edição</Button>
  </form>;
}
