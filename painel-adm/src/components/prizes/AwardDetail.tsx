import { useEffect, useRef, useState, type FormEvent, type CSSProperties } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/services/permissions";
import { Button } from "@/components/ui/shadcn/button";
import { Badge } from "@/components/ui/shadcn/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/shadcn/alert";
import { Select } from "@/components/ui/Select";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/shadcn/input";
import { Textarea } from "@/components/ui/shadcn/textarea";
import { formatDateTime, formatPhone } from "@/lib/formatters";
import type { AwardContactInput, PromotionAward, VerificationStatus } from "@/types/promotion-prizes";
import { awardLabels, canReadPrizes, isConflict, operationError, verificationLabels } from "./prize-utils";

function awardStatusVariant(status: PromotionAward["status"]): "default" | "secondary" | "outline" | "destructive" {
  if (status === "impeded") return "destructive";
  if (status === "ready_for_pickup") return "default";
  if (status === "pending_verification" || status === "delivered") return "secondary";
  return "outline";
}

export function AwardDetail({ campaignId, awardId, actorScope, parentEnabled, receptionMode = false, onBack, onOpenAward, onError }: { campaignId: string; awardId: string; actorScope: string; parentEnabled: boolean; receptionMode?: boolean; onBack: () => void; onOpenAward: (id: string) => void; onError: (error: unknown) => void }) {
  const { user } = useAuth();
  const allowed = canReadPrizes(user);
  const [epoch, setEpoch] = useState(0);
  const query = useQuery({ queryKey: ["promotion-award-detail", actorScope, campaignId, awardId], queryFn: ({ signal }) => api.getPromotionAward(campaignId, awardId, signal), enabled: allowed, gcTime: 0, retry: false });
  const refresh = async () => { await query.refetch(); setEpoch((value) => value + 1); };
  const data = query.data;
  const award = data?.award;
  const enabled = parentEnabled && data?.enabled === true && !query.isFetching && !query.isError;
  const canContact = !receptionMode && hasPermission(user, "promotion.award.contact") && hasPermission(user, "listener.phone.read") && data?.canReadContacts === true;
  return <section aria-label="Operação do contemplado" className="space-y-5">
    <div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-11" onClick={onBack}>Voltar a contemplados e alocações</Button><Button variant="outline" className="min-h-11" disabled={query.isFetching} onClick={() => void refresh()}>Recarregar operação</Button></div>
    {!allowed ? <Alert variant="destructive"><AlertTitle>Acesso não autorizado</AlertTitle><AlertDescription>Não é possível consultar esta operação com as permissões disponíveis.</AlertDescription></Alert> : query.isPending ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">Carregando operação...</p> : query.isError ? <Alert variant="destructive"><AlertTitle>Não foi possível consultar a operação</AlertTitle><AlertDescription>Confira suas permissões e recarregue. Dados anteriores foram ocultados.</AlertDescription></Alert> : data && award && <>
      {!data.enabled && <Alert role="status"><AlertTitle>Operações bloqueadas pelo servidor</AlertTitle><AlertDescription>Conferências, alocações e entregas dependem da disponibilidade da API.</AlertDescription></Alert>}
      <div className="min-w-0 space-y-4 border-b border-border pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 space-y-1"><h3 className="break-words text-xl font-semibold">Inscrição {award.registrationNumber} · {award.prize.title}</h3><p className="break-words text-sm text-muted-foreground"><strong className="font-medium text-foreground">{award.listener.name || "Nome indisponível"}</strong> · {award.listener.neighborhood || "Bairro indisponível"} · {award.listener.city || "Cidade indisponível"}</p></div><Badge variant={awardStatusVariant(award.status)}>{awardLabels[award.status]}</Badge></div>
        {canContact && <dl className="grid gap-3 border-y border-border py-4 text-sm sm:grid-cols-2" aria-label="Contato do contemplado"><div><dt className="text-muted-foreground">Telefone do contemplado</dt><dd className="mt-1">{award.contact?.phone ? formatPhone(award.contact.phone) : "Não informado"}</dd></div><div><dt className="text-muted-foreground">E-mail do contemplado</dt><dd className="mt-1 break-words">{award.contact?.email || "Não informado"}</dd></div></dl>}
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
            <div><dt className="text-muted-foreground">Versão operacional</dt><dd className="mt-1 font-medium tabular-nums">{award.version}</dd></div><div><dt className="text-muted-foreground">Prazo de retirada</dt><dd className="mt-1 font-medium">{formatDateTime(award.prize.pickupDeadline)}</dd></div>
            <div><dt className="text-muted-foreground">Local</dt><dd className="mt-1 font-medium">{award.prize.pickupLocation}</dd></div><div><dt className="text-muted-foreground">Endereço</dt><dd className="mt-1 font-medium">{award.prize.pickupAddress}</dd></div><div className="sm:col-span-2"><dt className="text-muted-foreground">Orientações</dt><dd className="mt-1 font-medium">{award.prize.pickupInstructions || "Não informadas"}</dd></div>
          </dl>
          <Alert role="status"><AlertTitle>Conferência manual</AlertTitle><AlertDescription>Conferências são declarações do operador. Não anexe fotos ou documentos e não registre CPF ou outros dados sensíveis nos motivos e observações.</AlertDescription></Alert>
      </div>
      {hasPermission(user, "promotion.award.verify") && <VerificationForm key={`verify:${award.version}:${epoch}`} campaignId={campaignId} award={award} enabled={enabled && !award.delivery && award.status !== "delivered" && award.status !== "replaced"} onSaved={refresh} onError={onError} />}
      <section aria-label="Histórico de conferências" className="space-y-3 border-t border-genesis-border pt-5"><h4 className="font-semibold">Histórico de conferências</h4>{data.verificationHistory.length ? data.verificationHistory.map((item) => <div key={item.id} className="space-y-1 border-b border-genesis-border pb-3 text-sm"><p>Versão {item.version} · Externa: {verificationLabels[item.externalStatus]} · Documental: {verificationLabels[item.documentStatus]}</p><p className="whitespace-pre-wrap break-words">{item.reason}</p><p className="break-all text-xs text-genesis-muted">{formatDateTime(item.performedAt)} · Operador {item.performedBy} · Registro {item.id}</p></div>) : <p className="text-sm text-genesis-muted">Nenhuma conferência registrada.</p>}</section>
      {canContact ? <section aria-label="Contatos restritos" className="space-y-4 border-t border-genesis-border pt-5"><h4 className="font-semibold">Tentativas de contato</h4><p className="text-sm text-genesis-muted">Registro manual. Nenhuma mensagem, ligação ou e-mail é enviado pelo painel.</p><ContactForm key={`contact:${award.version}:${epoch}`} campaignId={campaignId} award={award} enabled={enabled && !award.delivery && award.status !== "delivered" && award.status !== "replaced"} onSaved={refresh} onError={onError} />{data.contactAttempts?.length ? data.contactAttempts.map((item) => <div key={item.id} className="border-b border-genesis-border pb-3 text-sm"><p>{item.channel} · {item.outcome}</p><p className="whitespace-pre-wrap break-words">{item.note}</p><p className="break-all text-xs text-genesis-muted">{formatDateTime(item.performedAt)} · Operador {item.performedBy} · Registro {item.id}</p></div>) : <p className="text-sm text-genesis-muted">Nenhuma tentativa registrada.</p>}</section> : <p className="text-sm text-genesis-muted">Tentativas de contato restritas a operadores com permissão específica e de contato.</p>}
      <section aria-label="Histórico de substituições" className="space-y-3 border-t border-genesis-border pt-5"><h4 className="font-semibold">Histórico de substituições</h4>{data.replacementHistory.length ? data.replacementHistory.map((item) => <div key={item.id} className="space-y-2 border-b border-genesis-border pb-3 text-sm"><p className="whitespace-pre-wrap break-words">{item.reason}</p><p className="break-all text-xs text-genesis-muted">{formatDateTime(item.performedAt)} · Operador {item.performedBy} · Registro {item.id}</p><p className="break-all text-xs">Anterior: {item.previousAwardId} · Substituta: {item.newAwardId}</p><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => onOpenAward(item.previousAwardId)}>Consultar alocação anterior</Button><Button variant="outline" size="sm" onClick={() => onOpenAward(item.newAwardId)}>Consultar nova alocação</Button></div></div>) : <p className="text-sm text-genesis-muted">Nenhuma convocação de suplente registrada nesta alocação.</p>}</section>
      {award.status === "replaced" && <section aria-label="Alocação substituída" className="space-y-3 border-t border-genesis-border pt-5"><h4 className="font-semibold">Alocação substituída, preservada para auditoria</h4>{award.replacementAwardId && <Button variant="outline" onClick={() => onOpenAward(award.replacementAwardId!)}>Consultar alocação substituta</Button>}</section>}
      {!receptionMode && award.status === "impeded" && !award.delivery && hasPermission(user, "promotion.award.verify") && hasPermission(user, "promotion.award.allocate") && <ReplacementForm key={`replace:${award.version}:${epoch}`} campaignId={campaignId} award={award} enabled={enabled} onSaved={refresh} onError={onError} onOpenAward={onOpenAward} />}
      {award.delivery ? <section aria-label="Entrega registrada" className="space-y-2 border-t border-genesis-border pt-5"><h4 className="font-semibold">Entrega já registrada</h4><p className="text-sm">{formatDateTime(award.delivery.deliveredAt)} · {award.delivery.recipientKind === "third_party" ? "Retirada por terceiro" : "Retirada pelo contemplado"}</p><p className="break-all font-mono text-xs">Referência: {award.delivery.reference} · Operador: {award.delivery.deliveredBy}</p><p className="text-sm">Uma nova entrega não está disponível.</p></section> : award.status !== "replaced" && hasPermission(user, "promotion.award.deliver") && <DeliveryForm key={`delivery:${award.version}:${epoch}`} campaignId={campaignId} award={award} enabled={enabled} onSaved={refresh} onError={onError} />}
      <details className="border-t border-genesis-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Identificadores da alocação</summary><dl className="mt-3 space-y-2 text-xs">{[["Alocação", award.id], ["Apuração", award.drawId], ["Recibo", award.receipt], ["Alocado por", award.allocatedBy], ["Data", formatDateTime(award.allocatedAt)]].map(([label, value]) => <div key={label}><dt className="text-genesis-muted">{label}</dt><dd className="break-all font-mono">{value}</dd></div>)}</dl></details>
    </>}
  </section>;
}

function VerificationForm({ campaignId, award, enabled, onSaved, onError }: OperationProps) {
  const [external, setExternal] = useState(award.externalStatus);
  const [document, setDocument] = useState(award.documentStatus);
  const [reason, setReason] = useState("");
  const token = useRef(crypto.randomUUID());
  const mutation = useMutation({ gcTime: 0, mutationFn: () => api.verifyPromotionAward(campaignId, award.id, { expectedVersion: award.version, externalStatus: external, documentStatus: document, reason: reason.trim() }, token.current), onSuccess: onSaved, onError });
  const disabled = !enabled || mutation.isPending || isConflict(mutation.error);
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!disabled && reason.trim().length >= 10 && event.currentTarget.checkValidity()) mutation.mutate(); }
  return <form aria-label="Conferência manual" onSubmit={submit} onChange={() => { token.current = crypto.randomUUID(); }} className="space-y-4 border-t border-border pt-5"><h4 className="font-semibold">Conferência manual</h4>{mutation.isError && <p role="alert">{operationError(mutation.error)}</p>}<fieldset disabled={disabled} className="space-y-3"><div className="grid gap-3 sm:grid-cols-2">{[{ id: "external-check", label: "Condições externas", value: external, change: setExternal }, { id: "document-check", label: "Titularidade documental", value: document, change: setDocument }].map((field) => <Field key={field.id} label={field.label} htmlFor={field.id}><Select id={field.id} value={field.value} onChange={(e) => field.change(e.target.value as VerificationStatus)}>{Object.entries(verificationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>)}</div><label className="block text-sm font-medium">Motivo da conferência<Textarea required minLength={10} maxLength={1000} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-2" /></label><Button type="submit" disabled={reason.trim().length < 10}>Registrar conferência</Button></fieldset></form>;
}
interface OperationProps { campaignId: string; award: PromotionAward; enabled: boolean; onSaved: () => Promise<unknown>; onError: (error: unknown) => void }
function ContactForm({ campaignId, award, enabled, onSaved, onError }: OperationProps) {
  const [channel, setChannel] = useState<AwardContactInput["channel"]>("phone");
  const [outcome, setOutcome] = useState<AwardContactInput["outcome"]>("no_answer");
  const [note, setNote] = useState("");
  const token = useRef(crypto.randomUUID());
  const mutation = useMutation({ gcTime: 0, mutationFn: () => api.contactPromotionAward(campaignId, award.id, { expectedVersion: award.version, channel, outcome, note: note.trim() }, token.current), onSuccess: onSaved, onError });
  return <form aria-label="Registrar contato" onSubmit={(e) => { e.preventDefault(); if (enabled && !mutation.isPending && !isConflict(mutation.error) && e.currentTarget.checkValidity()) mutation.mutate(); }} onChange={() => { token.current = crypto.randomUUID(); }} className="space-y-3">{mutation.isError && <p role="alert">{operationError(mutation.error)}</p>}<fieldset disabled={!enabled || mutation.isPending || isConflict(mutation.error)} className="grid gap-3 sm:grid-cols-2"><Field label="Canal de contato" htmlFor="contact-channel"><Select id="contact-channel" value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)}><option value="phone">Telefone</option><option value="whatsapp">WhatsApp</option><option value="email">E-mail</option></Select></Field><Field label="Resultado do contato" htmlFor="contact-outcome"><Select id="contact-outcome" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}><option value="no_answer">Sem resposta</option><option value="reached">Contato realizado</option><option value="invalid_contact">Contato inválido</option></Select></Field><Field label="Observação do contato (sem dados sensíveis)" htmlFor="contact-note"><Input id="contact-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field><div className="self-end"><Button type="submit">Registrar tentativa</Button></div></fieldset></form>;
}

function DeliveryForm({ campaignId, award, enabled, onSaved, onError }: OperationProps) {
  const [recipientKind, setRecipientKind] = useState<"self" | "third_party">("self");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const nameRef = useRef<HTMLInputElement>(null);
  const cpfRef = useRef<HTMLInputElement>(null);
  const token = useRef(crypto.randomUUID());
  const [secureTextSupported] = useState(() => typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("-webkit-text-security", "disc"));
  const live = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { live.current = true; const timer = window.setInterval(() => setNow(Date.now()), 1000); const cpf = cpfRef.current; const name = nameRef.current; return () => { live.current = false; clearInterval(timer); if (cpf) cpf.value = ""; if (name) name.value = ""; }; }, []);
  const eligible = enabled && award.externalStatus === "approved" && award.documentStatus === "approved" && award.status === "ready_for_pickup" && !award.delivery && new Date(award.prize.pickupDeadline).getTime() > now && (recipientKind === "self" || award.prize.allowThirdParty === true);
  useEffect(() => { if (!eligible) { if (cpfRef.current) cpfRef.current.value = ""; if (nameRef.current) nameRef.current.value = ""; } }, [eligible]);
  // Credentials never enter React state, query keys, mutation variables or persisted storage.
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eligible || !confirmed || busy || submitting.current || blocked || !event.currentTarget.checkValidity()) return;
    const cpfInput = cpfRef.current;
    const nameInput = nameRef.current;
    if (!cpfInput || !nameInput) return;
    if (cpfInput.value.replace(/\D/g, "").length !== 11 || nameInput.value.trim().length < 2) { cpfInput.value = ""; setError("Informe o nome e o CPF do contemplado para validar a retirada."); return; }
    submitting.current = true;
    setBusy(true); setError(null);
    const request = api.deliverPromotionAward(campaignId, award.id, { expectedVersion: award.version, recipientKind, winnerName: nameInput.value.trim(), winnerCpf: cpfInput.value.replace(/\D/g, "") }, token.current);
    cpfInput.value = ""; nameInput.value = "";
    try { await request; if (live.current) await onSaved(); }
    catch (failure) { if (live.current) { setError(isConflict(failure) ? "Entrega não confirmada. Confira a versão, o prazo, as conferências e os dados do contemplado; recarregue a operação antes de tentar novamente." : "Não foi possível confirmar a entrega. Confira as permissões e os dados do contemplado sem registrar dados sensíveis em observações."); setBlocked(isConflict(failure)); onError(failure); } }
    finally { submitting.current = false; if (cpfRef.current) cpfRef.current.value = ""; if (nameRef.current) nameRef.current.value = ""; if (live.current) { setBusy(false); setConfirmed(false); } }
  }
  return <form aria-label="Confirmar retirada" autoComplete="off" data-form-type="other" onInvalidCapture={() => { if (cpfRef.current) cpfRef.current.value = ""; }} onSubmit={submit} className="space-y-4 border-t border-genesis-border pt-5"><h4 className="font-semibold">Confirmar retirada</h4><p className="text-sm text-genesis-muted">Informe sempre o nome e o CPF do contemplado, mesmo na retirada por terceiro. Conhecer o CPF não comprova autorização do titular; a conferência manual do marketing é distinta. Nenhuma foto ou documento será armazenado.</p>{error && <p role="alert">{error}</p>}{!eligible && <p role="status">Entrega bloqueada: exige conferências aprovadas, prazo vigente, modalidade permitida e nenhuma entrega anterior. O servidor revalida todas as condições.</p>}<fieldset disabled={!eligible || busy || blocked} className="space-y-4"><Field label="Quem retira" htmlFor="delivery-kind"><Select id="delivery-kind" value={recipientKind} onChange={(e) => { setRecipientKind(e.target.value as typeof recipientKind); setConfirmed(false); if (cpfRef.current) cpfRef.current.value = ""; }}><option value="self">Próprio contemplado</option><option value="third_party" disabled={!award.prize.allowThirdParty}>Terceiro (se permitido pelo prêmio)</option></Select></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Nome do contemplado" htmlFor="delivery-name"><Input ref={nameRef} id="delivery-name" name="promotion-winner-name" data-1p-ignore="true" data-lpignore="true" data-form-type="other" autoCapitalize="words" required minLength={2} maxLength={160} autoComplete="off" /></Field><Field label="CPF do contemplado (somente validação)" htmlFor="delivery-cpf"><Input ref={cpfRef} id="delivery-cpf" name="promotion-winner-identity-document" type={secureTextSupported ? "text" : "password"} style={secureTextSupported ? { WebkitTextSecurity: "disc" } as CSSProperties : undefined} inputMode="numeric" autoComplete={secureTextSupported ? "off" : "new-password"} required minLength={11} maxLength={14} data-lpignore="true" data-1p-ignore="true" data-form-type="other" autoCapitalize="off" spellCheck={false} /></Field></div><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />Confirmo registrar a entrega única deste prêmio, após a conferência manual.</label><Button type="submit" disabled={!confirmed}>Confirmar entrega única</Button></fieldset>{busy && <p role="status">Registrando entrega...</p>}</form>;
}

function ReplacementForm({ campaignId, award, enabled, onSaved, onError, onOpenAward }: OperationProps & { onOpenAward: (id: string) => void }) {
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const token = useRef(crypto.randomUUID());
  const mutation = useMutation({ gcTime: 0, mutationFn: () => api.replacePromotionAward(campaignId, award.id, { expectedVersion: award.version, reason: reason.trim() }, token.current), onSuccess: async ({ award: next }) => { await onSaved(); onOpenAward(next.id); }, onError });
  const disabled = !enabled || mutation.isPending || isConflict(mutation.error);
  return <form aria-label="Convocar próximo suplente" onSubmit={(event) => { event.preventDefault(); if (!disabled && confirmed && reason.trim().length >= 10 && event.currentTarget.checkValidity()) mutation.mutate(); }} onChange={() => { token.current = crypto.randomUUID(); }} className="space-y-3 border-t border-genesis-border pt-5"><h4 className="font-semibold">Convocar próximo suplente</h4><p className="text-sm text-genesis-muted">Somente para alocação impedida e não entregue. O servidor seleciona o próximo suplente elegível na ordem da apuração, sem escolha arbitrária nem novo sorteio. A alocação anterior e seu histórico são preservados; a nova exige conferências próprias.</p>{mutation.isError && <p role="alert">{operationError(mutation.error)}</p>}<fieldset disabled={disabled} className="space-y-3"><label className="block text-sm font-medium">Motivo da convocação<textarea required minLength={10} maxLength={1000} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 w-full rounded border border-genesis-border bg-genesis-bg p-3" /></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />Confirmo substituir a alocação impedida pelo próximo suplente elegível, preservando a auditoria.</label><Button type="submit" disabled={!confirmed || reason.trim().length < 10}>Convocar próximo suplente</Button></fieldset></form>;
}
