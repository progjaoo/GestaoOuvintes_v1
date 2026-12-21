export interface ProviderBudgetOptions {
  maxConcurrent: number;
  timeoutMs: number;
  errorMessage: string;
}

export function createProviderBudget(options: ProviderBudgetOptions) {
  if (!Number.isInteger(options.maxConcurrent) || options.maxConcurrent < 1 ||
      !Number.isFinite(options.timeoutMs) || options.timeoutMs < 1 || !options.errorMessage.trim()) {
    throw new Error('Invalid provider request budget configuration.');
  }

  let inFlight = 0;
  return function run<T>(operation: () => Promise<T>): Promise<T> {
    if (inFlight >= options.maxConcurrent) return Promise.reject(new Error(options.errorMessage));
    inFlight += 1;

    const work = Promise.resolve().then(operation)
      .catch(() => { throw new Error(options.errorMessage); })
      .finally(() => { inFlight -= 1; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(options.errorMessage)), options.timeoutMs);
    });

    return Promise.race([work, timeout]).finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    });
  };
}
