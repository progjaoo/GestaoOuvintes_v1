import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useInfiniteQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/services/permissions';
import { api, ApiError } from '@/services/api';
import { Button } from '@/components/ui/shadcn/button';
import { Field, FieldDescription, FieldLabel, FieldSet } from '@/components/ui/shadcn/field';
import { Input } from '@/components/ui/shadcn/input';
import { Textarea } from '@/components/ui/shadcn/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/shadcn/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/shadcn/dialog';
import type { Sweepstake, SweepstakeDraft, SweepstakeAsset, SweepstakeMediaRef } from '@/types/sweepstakes';
import { brasiliaInput, brasiliaIso, editorError, emptyDraft, isAccessError } from './sweepstake-utils';

const galleryLimit = 6;
const maxAssetBytes = 10 * 1024 * 1024;
const acceptedImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

function EditorField({ id, label, hint, className, children }: { id: string; label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

function AssetPreview({ asset, altText, focalX, focalY }: { asset: SweepstakeAsset; altText: string; focalX: number; focalY: number }) {
  const objectPosition = `${focalX * 100}% ${focalY * 100}%`;
  return (
    <div className="flex flex-col gap-2">
      <img src={asset.url} alt={altText || 'Imagem em edição'} className="aspect-video w-full rounded-md border border-border object-cover" style={{ objectPosition }} />
      <Dialog>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" className="w-fit">Ampliar imagem</Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{altText || 'Prévia da imagem'}</DialogTitle>
            <DialogDescription>Prévia local do arquivo já enviado para a biblioteca de mídia do sorteio.</DialogDescription>
          </DialogHeader>
          <img src={asset.url} alt={altText || 'Imagem em edição'} className="max-h-[70vh] w-full rounded-md object-contain" style={{ objectPosition }} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SweepstakeEditor({ item, onSaved, onDirty }: { item?: Sweepstake; onSaved: (item: Sweepstake) => void; onDirty?: (dirty: boolean) => void }) {
  const { user } = useAuth();
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [baseVersion] = useState(item?.version);
  const actorScope = JSON.stringify([user?.id, [...(user?.permissions ?? [])].sort()]);
  const canEdit = hasPermission(user, 'sweepstake.page.edit') && item?.state !== 'archived';
  const canUpload = canEdit && hasPermission(user, 'sweepstake.media.upload');
  const [draft, setDraft] = useState<SweepstakeDraft>(() => structuredClone(item?.draft ?? emptyDraft));
  const [assets, setAssets] = useState<Record<string, SweepstakeAsset>>(() => Object.fromEntries([...(item?.cover ? [item.cover] : []), ...(item?.gallery ?? [])].map(asset => [asset.id, asset])));
  const [preview, setPreview] = useState(false);
  const [denied, setDenied] = useState(false);
  const [validation, setValidation] = useState('');
  const [dirty, setDirty] = useState(false);
  const token = useRef(crypto.randomUUID());
  const programs = useInfiniteQuery({ queryKey: ['sweepstake-programs', actorScope], initialPageParam: '', queryFn: ({ pageParam }) => api.listPrograms(pageParam || undefined), getNextPageParam: last => last.nextCursor || undefined, enabled: hasPermission(user, 'program.read'), gcTime: 0, retry: false });
  const programItems = programs.data?.pages.flatMap(page => page.items) ?? [];

  function update<K extends keyof SweepstakeDraft>(key: K, value: SweepstakeDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setDirty(true);
    onDirty?.(true);
    token.current = crypto.randomUUID();
  }

  const save = useMutation({
    gcTime: 0,
    mutationFn: () => api.saveSweepstake(item?.id ?? null, draft, baseVersion, token.current),
    onSuccess: ({ item: saved }) => {
      if (!active.current) return;
      setDirty(false);
      onDirty?.(false);
      onSaved(saved);
    },
    onError: error => { if (isAccessError(error)) setDenied(true); },
  });

  const upload = useMutation({
    gcTime: 0,
    mutationFn: async ({ file, gallery }: { file: File; gallery: boolean }) => {
      if (!canUpload || denied || file.size <= 0 || file.size > maxAssetBytes || !acceptedImageTypes.includes(file.type) || (gallery && draft.gallery.length >= galleryLimit)) {
        throw new Error('invalid file');
      }
      return { asset: await api.uploadSweepstakeAsset(file), gallery };
    },
    onSuccess: ({ asset, gallery }) => {
      setAssets(current => ({ ...current, [asset.id]: asset }));
      const ref: SweepstakeMediaRef = { assetId: asset.id, altText: '', focalX: .5, focalY: .5 };
      if (gallery) update('gallery', [...draft.gallery, ref]);
      else update('cover', ref);
    },
    onError: error => { if (isAccessError(error)) setDenied(true); },
  });

  const busy = save.isPending || upload.isPending;
  const locked = !canEdit || denied || busy || (save.error instanceof ApiError && save.error.status === 409);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    if (locked || !event.currentTarget.checkValidity()) return;
    if (Object.values(draft).some(value => typeof value === 'string' && /<\/?[a-z][^>]*>/i.test(value))) {
      setValidation('Use texto simples, sem HTML.');
      return;
    }
    if (draft.startsAt && draft.endsAt && Date.parse(draft.endsAt) <= Date.parse(draft.startsAt)) {
      setValidation('O fim das inscrições deve ser posterior ao início.');
      return;
    }
    save.mutate();
  }

  function media(ref: SweepstakeMediaRef, index?: number) {
    const asset = assets[ref.assetId];
    const id = index === undefined ? 'cover' : `gallery-${index}`;
    function change(next: SweepstakeMediaRef) {
      if (index === undefined) update('cover', next);
      else update('gallery', draft.gallery.map((entry, position) => position === index ? next : entry));
    }
    return (
      <article key={`${ref.assetId}-${id}`} className="grid min-w-0 gap-4 border-b border-border py-4 last:border-0 sm:grid-cols-[minmax(180px,260px)_minmax(0,1fr)]">
        {asset ? <AssetPreview asset={asset} altText={ref.altText} focalX={ref.focalX} focalY={ref.focalY} /> : <div className="flex aspect-video items-center justify-center rounded-md border border-dashed border-border bg-muted/40 text-sm text-muted-foreground">Prévia indisponível</div>}
        <div className="flex min-w-0 flex-col gap-3">
          <EditorField id={`${id}-alt`} label={index === undefined ? 'Texto alternativo da capa' : `Texto alternativo da imagem ${index + 1}`} hint="Descreva a informação visual relevante; a imagem será exibida com este texto." >
            <Input id={`${id}-alt`} minLength={2} maxLength={220} required value={ref.altText} onChange={event => change({ ...ref, altText: event.target.value })} />
          </EditorField>
          <div className="grid min-w-0 grid-cols-2 gap-3">
            {(['focalX', 'focalY'] as const).map((axis, axisIndex) => (
              <EditorField key={axis} id={`${id}-${axis}`} label={`Ponto focal ${axisIndex ? 'vertical' : 'horizontal'} (%)`}>
                <Input id={`${id}-${axis}`} type="number" min={0} max={100} value={Math.round(ref[axis] * 100)} onChange={event => change({ ...ref, [axis]: Number(event.target.value) / 100 })} />
              </EditorField>
            ))}
          </div>
          <Button type="button" variant="ghost" className="w-fit" onClick={() => index === undefined ? update('cover', null) : update('gallery', draft.gallery.filter((_, position) => position !== index))}>
            Remover {index === undefined ? 'capa' : `imagem ${index + 1}`}
          </Button>
        </div>
      </article>
    );
  }

  if (denied) return <p role="alert">{editorError(save.error ?? upload.error)}</p>;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Conteúdo editorial</h2>
        <Button type="button" variant="outline" onClick={() => setPreview(!preview)}>{preview ? 'Voltar ao editor' : 'Prévia local'}</Button>
      </div>
      <p className="text-sm text-muted-foreground">Texto estruturado, sem HTML. Salvar rascunho não publica nem abre inscrições. Horários em Brasília.</p>
      {item && item.version !== baseVersion && <p role="status">Há uma versão mais recente no servidor. O rascunho e sua versão-base foram preservados; use Recarregar dados para revisar a nova versão explicitamente.</p>}
      {item?.state === 'archived' && <p role="status">Sorteio arquivado: página preservada somente para consulta.</p>}
      {item?.frozen && item.state !== 'archived' && <p role="status">Há inscrições: conteúdo, regulamento, período e quantidades estão congelados. Capa, galeria, texto alternativo e ponto focal continuam editáveis.</p>}

      <form onSubmit={submit} className="flex min-w-0 flex-col gap-6" aria-label="Editor de sorteio" hidden={preview}>
        <FieldSet disabled={locked || item?.frozen} className="grid min-w-0 gap-4 border-0 p-0 sm:grid-cols-2">
          <legend className="mb-1 text-base font-semibold">Identificação e conteúdo</legend>
          <EditorField id="sweep-name" label="Nome interno"><Input id="sweep-name" required minLength={2} maxLength={160} value={draft.internalName} onChange={event => update('internalName', event.target.value)} /></EditorField>
          <EditorField id="sweep-slug" label="Endereço (slug)" hint="Letras minúsculas, números e hífens. Validado pelo servidor."><Input id="sweep-slug" required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={draft.slug} onChange={event => update('slug', event.target.value)} /></EditorField>
          <EditorField id="sweep-title" label="Título público" className="sm:col-span-2"><Input id="sweep-title" required minLength={2} maxLength={160} value={draft.title} onChange={event => update('title', event.target.value)} /></EditorField>
          {([['summary', 'Resumo', 500, 2], ['description', 'Descrição', 12000, 6], ['prizeDescription', 'Apresentação do prêmio', 4000, 4], ['regulation', 'Regulamento', 12000, 7], ['externalRequirements', 'Condições externas de participação', 2000, 3]] as const).map(([key, label, max, rows]) => (
            <EditorField key={key} id={`sweep-${key}`} label={label} className="sm:col-span-2">
              <Textarea id={`sweep-${key}`} rows={rows} maxLength={max} value={draft[key]} onChange={event => update(key, event.target.value)} />
            </EditorField>
          ))}
          <EditorField id="sweep-program" label="Programa vinculado (opcional)" hint={programs.isError ? 'Não foi possível listar os programas.' : undefined}>
            <Select value={draft.programId ?? 'none'} disabled={locked || item?.frozen} onValueChange={value => update('programId', value === 'none' ? null : value)}>
              <SelectTrigger id="sweep-program"><SelectValue placeholder="Selecione um programa" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem programa</SelectItem>
                {draft.programId && !programItems.some(program => program.id === draft.programId) && <SelectItem value={draft.programId}>Programa vinculado</SelectItem>}
                {programItems.map(program => <SelectItem key={program.id} value={program.id}>{program.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {programs.hasNextPage && <Button type="button" variant="outline" className="w-fit" disabled={programs.isFetchingNextPage} onClick={() => void programs.fetchNextPage()}>Mais programas</Button>}
            {programs.isError && <p role="alert" className="text-sm text-destructive">Não foi possível listar os programas.</p>}
          </EditorField>
          <div className="grid min-w-0 grid-cols-2 gap-3">
            {(['winnerCount', 'alternateCount'] as const).map(key => (
              <EditorField key={key} id={`sweep-${key}`} label={key === 'winnerCount' ? 'Contemplados' : 'Suplentes (total)'}>
                <Input id={`sweep-${key}`} type="number" required min={key === 'winnerCount' ? 1 : 0} max={100} value={draft[key]} onChange={event => update(key, Number(event.target.value))} />
              </EditorField>
            ))}
          </div>
          {(['startsAt', 'endsAt'] as const).map(key => (
            <EditorField key={key} id={`sweep-${key}`} label={`${key === 'startsAt' ? 'Início' : 'Fim'} das inscrições (Brasília)`}>
              <Input id={`sweep-${key}`} type="datetime-local" value={brasiliaInput(draft[key])} onChange={event => update(key, brasiliaIso(event.target.value))} />
            </EditorField>
          ))}
          <EditorField id="sweep-privacy-version" label="Versão do aviso de privacidade"><Input id="sweep-privacy-version" required maxLength={30} value={draft.privacyNoticeVersion} onChange={event => update('privacyNoticeVersion', event.target.value)} /></EditorField>
          <EditorField id="sweep-privacy-url" label="URL do aviso de privacidade"><Input id="sweep-privacy-url" required maxLength={2048} value={draft.privacyNoticeUrl} onChange={event => update('privacyNoticeUrl', event.target.value)} /></EditorField>
          <EditorField id="sweep-terms" label="URL dos termos (opcional)"><Input id="sweep-terms" maxLength={2048} value={draft.termsUrl ?? ''} onChange={event => update('termsUrl', event.target.value || null)} /></EditorField>
        </FieldSet>

        <FieldSet disabled={locked} className="flex min-w-0 flex-col gap-3 border-0 border-t border-border p-0 pt-5">
          <legend className="text-base font-semibold">Capa e galeria</legend>
          <FieldDescription>JPEG, PNG, WebP ou AVIF, até 10 MiB por imagem. Galeria de até seis imagens; processamento feito no servidor.</FieldDescription>
          {draft.cover && media(draft.cover)}
          {draft.gallery.map((ref, index) => media(ref, index))}
          {canUpload && <div className="grid min-w-0 gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <EditorField id="sweep-cover-upload" label="Enviar capa" hint="O arquivo é enviado à biblioteca de mídia do sorteio e fica sujeito à permissão sweepstake.media.upload.">
              <Input id="sweep-cover-upload" type="file" accept={acceptedImageTypes.join(',')} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload.mutate({ file, gallery: false }); }} />
            </EditorField>
            <EditorField id="sweep-gallery-upload" label="Adicionar à galeria" hint={`${draft.gallery.length} de ${galleryLimit} imagens adicionadas.`}>
              <Input id="sweep-gallery-upload" type="file" accept={acceptedImageTypes.join(',')} disabled={draft.gallery.length >= galleryLimit} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload.mutate({ file, gallery: true }); }} />
            </EditorField>
          </div>}
          {upload.isPending && <p role="status">Processando imagem...</p>}
          {upload.isError && <p role="alert" className="text-sm text-destructive">Não foi possível enviar a imagem. Use um JPEG, PNG, WebP ou AVIF válido de até 10 MiB e confira sua permissão e o limite da galeria.</p>}
        </FieldSet>

        {validation && <p role="alert" className="text-sm text-destructive">{validation}</p>}
        {save.isError && <p role="alert" className="text-sm text-destructive">{editorError(save.error)}</p>}
        {canEdit && <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button type="submit" disabled={locked || !dirty}>Salvar rascunho</Button>
          <p className="text-sm text-muted-foreground">{dirty ? 'Alterações ainda não salvas' : item ? `Versão-base ${baseVersion} salva` : 'Preencha os dados para criar'}</p>
        </div>}
      </form>

      {preview && <article aria-label="Prévia local do sorteio" className="flex min-w-0 flex-col gap-5">
        <p className="text-sm font-semibold">Prévia local, não publicada</p>
        {draft.cover && assets[draft.cover.assetId] && <img src={assets[draft.cover.assetId].url} alt={draft.cover.altText} className="aspect-video max-h-96 w-full rounded-md object-cover" style={{ objectPosition: `${draft.cover.focalX * 100}% ${draft.cover.focalY * 100}%` }} />}
        {draft.gallery.length > 0 && <div className="grid min-w-0 gap-3 sm:grid-cols-3">{draft.gallery.map(ref => assets[ref.assetId] && <img key={ref.assetId} src={assets[ref.assetId].url} alt={ref.altText} className="aspect-video w-full rounded-md object-cover" style={{ objectPosition: `${ref.focalX * 100}% ${ref.focalY * 100}%` }} />)}</div>}
        <h3 className="break-words font-display text-3xl font-semibold">{draft.title || 'Título do sorteio'}</h3>
        <p className="whitespace-pre-wrap break-words">{draft.summary}</p>
        {([['Descrição', draft.description], ['Prêmio', draft.prizeDescription], ['Regulamento', draft.regulation], ['Condições externas', draft.externalRequirements]] as const).map(([label, text]) => <section key={label}><h4 className="font-semibold">{label}</h4><p className="whitespace-pre-wrap break-words">{text || 'Não informado'}</p></section>)}
      </article>}
    </div>
  );
}
