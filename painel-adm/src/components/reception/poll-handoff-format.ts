import type { PollHandoffSubmission } from '@/types/reception';

const MAX_ITEMS = 10;
const MAX_MESSAGE_LENGTH = 4000;
const SEPARATOR = '\n\n------------------------------\n\n';
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu;
const CPF_PATTERN = /(?<!\d)\d{3}(?:[.\s-]?\d{3}){2}[.\s-]?\d{2}(?!\d)/gu;
const PHONE_PATTERN = /(?<!\d)(?:\+?55[ .-]?)?(?:\(?\d{2}\)?[ .-]?)?(?:9\d{4}|[2-5]\d{3})[ .-]?\d{4}(?!\d)/gu;

function stripControlCharacters(value: string, preserveLineBreaks = false) {
  return Array.from(value).filter(character => {
    const code = character.charCodeAt(0);
    if (preserveLineBreaks && (code === 0x09 || code === 0x0a)) return true;
    return code > 0x1f && code !== 0x7f;
  }).join('');
}

export function sanitizeHandoffField(value: string | null | undefined, fallback: string) {
  const clean = value ? stripControlCharacters(value.replace(/[\r\n\t]+/g, ' ')).trim() : undefined;
  if (!clean) return fallback;
  return clean
    .replace(EMAIL_PATTERN, '[contato removido]')
    .replace(CPF_PATTERN, '[documento removido]')
    .replace(PHONE_PATTERN, '[telefone removido]');
}

export function sanitizeHandoffMessage(value: string | null) {
  const clean = value ? stripControlCharacters(value.replace(/\r\n?/g, '\n'), true).trim() : undefined;
  if (!clean) return 'Não enviada';
  return clean
    .replace(EMAIL_PATTERN, '[contato removido]')
    .replace(CPF_PATTERN, '[documento removido]')
    .replace(PHONE_PATTERN, '[telefone removido]');
}

export function formatPollHandoff(programName: string, question: string, items: PollHandoffSubmission[]) {
  if (items.length < 1 || items.length > MAX_ITEMS) throw new Error('Selecione de uma a dez participações.');
  if (new Set(items.map(item => item.id)).size !== items.length || items.some(item => !item.id || item.state === 'rejected')) {
    throw new Error('Há participações indisponíveis para esta prévia.');
  }
  if (items.some(item => (item.message?.length ?? 0) > MAX_MESSAGE_LENGTH)) throw new Error('Uma mensagem excede o limite permitido.');

  const blocks = items.map((item, index) => [
    `PARTICIPAÇÃO ${String(index + 1).padStart(2, '0')}`,
    `Ouvinte: ${sanitizeHandoffField(item.displayName, 'Ouvinte não identificado')}`,
    `Bairro: ${sanitizeHandoffField(item.neighborhood, 'Não informado')}`,
    `Resposta: ${sanitizeHandoffField(item.optionText, 'Não informada')}`,
    `Mensagem: ${sanitizeHandoffMessage(item.message)}`,
  ].join('\n'));

  return [`ENQUETE | ${sanitizeHandoffField(programName, 'Programa')}`, `Tema: ${sanitizeHandoffField(question, 'Enquete')}`, '', blocks.join(SEPARATOR)].join('\n');
}
