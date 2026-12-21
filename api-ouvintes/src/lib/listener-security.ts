import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';

export function normalizeCpf(value: string) { return value.replace(/[.\-\s]/g, ''); }
export function validCpf(value: string): boolean {
  const cpf = normalizeCpf(value);
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = (length: number) => {
    const sum = [...cpf.slice(0, length)].reduce((n, c, i) => n + Number(c) * (length + 1 - i), 0);
    const result = (sum * 10) % 11;
    return result === 10 ? 0 : result;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}
export const passwordSchema = z.string().min(15, 'Use pelo menos 15 caracteres.').max(128, 'Use no maximo 128 caracteres.');
export const emailSchema = z.string().trim().email().max(254).transform(v => v.toLowerCase());
const plainText = (max: number) => z.string().trim().min(2).max(max).regex(/^[\p{L}\p{M}\d .,'’()-]+$/u, 'Use texto simples.');
export const listenerSignupSchema = z.object({
  email: emailSchema, password: passwordSchema,
  name: plainText(160), neighborhood: plainText(120), city: plainText(120),
  phone: z.string().max(30).transform(v => v.replace(/\D/g, '')).refine(v => /^[1-9]\d{9,10}$/.test(v), 'Informe telefone com DDD.'),
  cpf: z.string().max(20).refine(validCpf, 'CPF invalido.').transform(normalizeCpf),
  origin: z.enum(['web','expo_ios','expo_android']).default('web'),
  privacyAccepted: z.literal(true),
}).strict();
export const listenerProfileSchema = listenerSignupSchema.pick({name:true,neighborhood:true,city:true,phone:true}).strict();
export type ListenerSignup = z.infer<typeof listenerSignupSchema>;
export const hashListenerToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const opaqueToken = () => randomBytes(32).toString('base64url');
export const csrfForToken = (token: string) => createHmac('sha256', env.IP_HASH_SECRET).update('listener-csrf:v1:' + token).digest('hex');
export function sameSecret(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export const cpfLookup = (cpf: string) => createHmac('sha256', Buffer.from(env.LISTENER_CPF_HMAC_KEY!, 'hex')).update('radio-88:cpf:v1:' + cpf).digest('hex');
export function protectListenerData(value: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(env.LISTENER_CPF_ENCRYPTION_KEY!, 'hex'), nonce);
  cipher.setAAD(Buffer.from('radio88-listener:v1'));
  const encrypted = Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return ['v1',nonce.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
export function unprotectListenerData(value: string) {
  const [version, nonce, tag, encrypted] = value.split('.');
  if (version !== 'v1' || !nonce || !tag || !encrypted) throw new Error('Invalid protected listener data');
  const cipher = createDecipheriv('aes-256-gcm',Buffer.from(env.LISTENER_CPF_ENCRYPTION_KEY!,'hex'),Buffer.from(nonce,'base64url'));
  cipher.setAAD(Buffer.from('radio88-listener:v1'));
  cipher.setAuthTag(Buffer.from(tag,'base64url'));
  return Buffer.concat([cipher.update(Buffer.from(encrypted,'base64url')),cipher.final()]).toString('utf8');
}
