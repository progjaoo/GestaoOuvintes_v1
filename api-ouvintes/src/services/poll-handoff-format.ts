export interface PollHandoffItem {
  id: string;
  displayName: string | null;
  neighborhood: string | null;
  optionText: string | null;
  message: string | null;
  state: 'received' | 'reviewed' | 'selected' | 'rejected' | null;
}

const MAX_ITEMS = 10;
const MAX_MESSAGE_LENGTH = 4000;
const SEPARATOR = '\n\n------------------------------\n\n';
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu;
const CPF_PATTERN = /(?<!\d)\d{3}(?:[.\s-]?\d{3}){2}[.\s-]?\d{2}(?!\d)/gu;
const PHONE_PATTERN = /(?<!\d)(?:\+?55[ .-]?)?(?:\(?\d{2}\)?[ .-]?)?(?:9\d{4}|[2-5]\d{3})[ .-]?\d{4}(?!\d)/gu;

function redactContacts(value: string) {
  return value
    .replace(EMAIL_PATTERN, '[contato removido]')
    .replace(CPF_PATTERN, '[documento removido]')
    .replace(PHONE_PATTERN, '[telefone removido]');
}

export function sanitizeHandoffField(value: string | null) {
  const clean = value?.replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return clean ? redactContacts(clean) : null;
}

export function sanitizeHandoffMessage(value: string | null) {
  const clean = value?.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return clean ? redactContacts(clean) : null;
}

function singleLine(value: string | null, fallback: string) {
  return sanitizeHandoffField(value) ?? fallback;
}

function messageText(value: string | null) {
  return sanitizeHandoffMessage(value) ?? 'Não enviada';
}

export function formatPollHandoff(programName: string, question: string, items: PollHandoffItem[]) {
  if (items.length < 1 || items.length > MAX_ITEMS) throw new Error('Lote de encaminhamento inválido.');
  const ids = new Set(items.map(item => item.id));
  if (ids.size !== items.length || items.some(item => !item.id || item.state === 'rejected')) {
    throw new Error('Participações indisponíveis para encaminhamento.');
  }
  if (items.some(item => (item.message?.length ?? 0) > MAX_MESSAGE_LENGTH)) {
    throw new Error('Texto da participação excede o limite permitido.');
  }

  const blocks = items.map((item, index) => [
    `PARTICIPAÇÃO ${String(index + 1).padStart(2, '0')}`,
    `Ouvinte: ${singleLine(item.displayName, 'Ouvinte não identificado')}`,
    `Bairro: ${singleLine(item.neighborhood, 'Não informado')}`,
    `Resposta: ${singleLine(item.optionText, 'Não informada')}`,
    `Mensagem: ${messageText(item.message)}`,
  ].join('\n'));

  return [
    `ENQUETE | ${singleLine(programName, 'Programa')}`,
    `Tema: ${singleLine(question, 'Enquete')}`,
    '',
    blocks.join(SEPARATOR),
  ].join('\n');
}
