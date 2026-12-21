import { describe,it,expect } from 'vitest';
import { validCpf,normalizeCpf,passwordSchema } from '../../src/lib/listener-security.js';
describe('listener validation',()=>{
 it('normalizes and validates CPF check digits, not identity',()=>{
  expect(normalizeCpf('529.982.247-25')).toBe('52998224725');expect(validCpf('529.982.247-25')).toBe(true);
  for(const cpf of ['11111111111','00000000000','52998224724','abc','5299822472x'])expect(validCpf(cpf)).toBe(false);
 });
 it('allows password managers and long passphrases without silent trimming',()=>{
  expect(passwordSchema.parse('  sufficiently long phrase  ')).toBe('  sufficiently long phrase  ');
  expect(passwordSchema.safeParse('tiny').success).toBe(false);expect(passwordSchema.safeParse('a'.repeat(129)).success).toBe(false);
 });
});
