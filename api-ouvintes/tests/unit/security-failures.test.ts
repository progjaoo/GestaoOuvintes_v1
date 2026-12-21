import { describe, expect, it } from 'vitest';
import { createProviderBudget } from '../../src/services/security/provider-budget.js';

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
};

describe('bounded external identity requests', () => {
  it('rejects saturation without creating an unbounded queue', async () => {
    const budget = createProviderBudget({ maxConcurrent: 1, timeoutMs: 1_000, errorMessage: 'Autenticacao temporariamente indisponivel.' });
    const pending = deferred<string>();
    const first = budget(() => pending.promise);
    await expect(budget(async () => 'should-not-run')).rejects.toThrow('Autenticacao temporariamente indisponivel.');
    pending.resolve('ok');
    await expect(first).resolves.toBe('ok');
    await expect(budget(async () => 'recovered')).resolves.toBe('recovered');
  });

  it('keeps its slot occupied after caller timeout until upstream work actually settles', async () => {
    const budget = createProviderBudget({ maxConcurrent: 1, timeoutMs: 5, errorMessage: 'Autenticacao temporariamente indisponivel.' });
    const pending = deferred<string>();
    await expect(budget(() => pending.promise)).rejects.toThrow('Autenticacao temporariamente indisponivel.');
    await expect(budget(async () => 'must-stay-blocked')).rejects.toThrow('Autenticacao temporariamente indisponivel.');
    pending.resolve('late upstream result');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(budget(async () => 'recovered')).resolves.toBe('recovered');
  });

  it('replaces provider failure details with a generic authentication error', async () => {
    const budget = createProviderBudget({ maxConcurrent: 1, timeoutMs: 1_000, errorMessage: 'Autenticacao temporariamente indisponivel.' });
    const result = budget(async () => { throw new Error('provider diagnostic detail'); });
    await expect(result).rejects.toThrow('Autenticacao temporariamente indisponivel.');
    await expect(result).rejects.not.toThrow('provider diagnostic detail');
  });
});
