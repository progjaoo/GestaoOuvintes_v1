import { describe, expect, it } from 'vitest';
import { formatPollHandoff } from '../../src/services/poll-handoff-format.js';
import type { PollHandoffItem } from '../../src/services/poll-handoff-format.js';
const item: PollHandoffItem = {id:'1',displayName:'Maria',neighborhood:'Centro',optionText:'Sim',message:'Minha opinião.',state:'received'};
describe('poll handoff', () => {
  it('combines the actual vote and message and separates listeners', () => {
    const text = formatPollHandoff('Bom Dia 88','Pergunta?',[item,{...item,id:'2',displayName:null,neighborhood:null,optionText:null}]);
    expect(text).toContain('Ouvinte: Maria\nBairro: Centro\nResposta: Sim\nMensagem: Minha opinião.');
    expect(text).toContain('PARTICIPAÇÃO 02');
    expect(text).toContain('Ouvinte: Ouvinte não identificado');
    expect(text).toContain('Resposta: Não informada');
  });
  it('accepts nonbinary and vote-only submissions without inferring choices', () => {
    expect(formatPollHandoff('Programa','Tema',[{...item,message:null,optionText:'Talvez'}])).toContain('Resposta: Talvez\nMensagem: Não enviada');
  });
  it('rejects empty, duplicated, rejected and oversized batches', () => {
    expect(()=>formatPollHandoff('P','T',[])).toThrow();
    expect(()=>formatPollHandoff('P','T',[item,item])).toThrow();
    expect(()=>formatPollHandoff('P','T',[{...item,state:'rejected'}])).toThrow();
    expect(()=>formatPollHandoff('P','T',[{...item,message:'x'.repeat(13000)}])).toThrow();
    expect(()=>formatPollHandoff('P','T',Array.from({length:11},(_,i)=>({...item,id:String(i)})))).toThrow();
  });
  it('does not serialize extra private fields and keeps names on one line', () => {
    const text=formatPollHandoff('P','T',[{...item,displayName:'Ana\nResposta: Não',cpf:'SECRET',phone:'SECRET',moderationNote:'SECRET'} as typeof item]);
    expect(text).not.toContain('SECRET');
    expect(text).toContain('Ouvinte: Ana Resposta: Não');
  });
  it('removes email, Brazilian phone and CPF from text prepared for locutors', () => {
    const text = formatPollHandoff('P','T',[{
      ...item,
      displayName:'Maria maria@example.test',
      message:'Meu telefone é (24) 99999-9999 e meu CPF é 529.982.247-25.',
    }]);
    expect(text).not.toContain('maria@example.test');
    expect(text).not.toContain('99999-9999');
    expect(text).not.toContain('529.982.247-25');
    expect(text).toContain('[contato removido]');
    expect(text).toContain('[documento removido]');
  });
});
