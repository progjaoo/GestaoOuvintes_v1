import { describe, expect, it } from 'vitest';
import { formatPollHandoff } from './poll-handoff-format';

describe('texto para locutores', () => {
  it('uses each real vote and keeps same-name submissions separate', () => {
    const text = formatPollHandoff('Bom Dia 88', 'Qual opção?', [
      { id: 'a', displayName: 'Ana', neighborhood: 'Centro', optionText: 'Opção real A', message: 'Mensagem 1', state: 'received' },
      { id: 'b', displayName: 'Ana', neighborhood: 'Centro', optionText: 'Opção real B', message: 'Mensagem 2', state: 'received' },
    ]);
    expect(text).toContain('Resposta: Opção real A');
    expect(text).toContain('Resposta: Opção real B');
    expect(text).toContain('PARTICIPAÇÃO 02');
  });
  it('labels missing values without inferring a vote or a message', () => {
    expect(formatPollHandoff('Programa', 'Pergunta?', [{ id: 'a', displayName: null, neighborhood: null, optionText: null, message: null, state: null }]))
      .toContain('Bairro: Não informado\nResposta: Não informada\nMensagem: Não enviada');
  });
  it('removes contact data from every field before display or copy', () => {
    const text = formatPollHandoff('Bom Dia 88', 'Pergunta?', [{ id: 'x', displayName: 'Ana ana@example.test', neighborhood: 'Centro', optionText: 'Sim', message: 'Telefone (24) 99999-9999; CPF 529.982.247-25', state: null }]);
    expect(text).not.toMatch(/ana@example\.test|99999-9999|529\.982\.247-25/);
    expect(text).toContain('[contato removido]');
    expect(text).toContain('[documento removido]');
  });
  it('rejects empty, duplicated, oversized and moderated-rejected batches', () => {
    const item = { id: 'a', displayName: null, neighborhood: null, optionText: null, message: null, state: null } as const;
    expect(() => formatPollHandoff('P', 'T', [])).toThrow();
    expect(() => formatPollHandoff('P', 'T', [item, item])).toThrow();
    expect(() => formatPollHandoff('P', 'T', Array.from({ length: 11 }, (_, index) => ({ ...item, id: String(index) })))).toThrow();
    expect(() => formatPollHandoff('P', 'T', [{ ...item, state: 'rejected' }])).toThrow();
  });
});
