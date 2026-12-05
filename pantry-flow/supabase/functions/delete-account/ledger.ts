// Resend transport for the deletion ledger (spec section 7). Plain fetch, injected, so Node tests
// can drive it; the body is serialized once so every attempt is byte-identical under one key.
import { LEDGER_MAX_ATTEMPTS, type LedgerMessage } from './protocol.ts';

export const DEFAULT_LEDGER_URL = 'https://api.resend.com/emails';
// The intent runs inside the 60 s call-slot lease before the destructive RPC, so one message gets a
// hard total budget (attempts and backoff included), far below the lease.
export const ATTEMPT_TIMEOUT_MS = 5_000;
export const TOTAL_BUDGET_MS = 12_000;
export type LedgerConfig = {
  fetch: typeof fetch; url?: string; apiKey?: string; from?: string; to?: string;
  sleep?: (ms: number) => Promise<void>; now?: () => number; attemptTimeoutMs?: number; totalBudgetMs?: number;
};

export function createLedger(config: LedgerConfig) {
  const sleep = config.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = config.now ?? (() => Date.now());
  return {
    async send(message: LedgerMessage): Promise<'accepted' | 'failed'> {
      // Missing configuration is "not accepted": the caller then never dispatches.
      if (!config.apiKey || !config.from || !config.to) return 'failed';
      const body = JSON.stringify({ from: config.from, to: [config.to], subject: message.key, text: message.body });
      const started = now();
      const budget = config.totalBudgetMs ?? TOTAL_BUDGET_MS;
      for (let attempt = 1; attempt <= LEDGER_MAX_ATTEMPTS; attempt++) {
        const remaining = budget - (now() - started);
        if (remaining <= 0) return 'failed';
        const limit = Math.min(config.attemptTimeoutMs ?? ATTEMPT_TIMEOUT_MS, remaining);
        let status = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          // The race bounds the attempt even if a transport ignores the abort signal.
          const response = await Promise.race([
            config.fetch(config.url || DEFAULT_LEDGER_URL, {
              method: 'POST', redirect: 'manual', body, signal: AbortSignal.timeout(limit),
              headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.key },
            }),
            new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('ledger attempt timed out')), limit); }),
          ]);
          status = response.status;
          // Release the connection; the body is never read.
          try { await response.body?.cancel(); } catch { /* already closed */ }
        } catch { status = 0; } finally { clearTimeout(timer); }
        if (status >= 200 && status < 300) return 'accepted';
        // Network error, 5xx and 409 (key still in flight) may succeed later; any other answer will not.
        const transient = status === 0 || status >= 500 || status === 409;
        const backoff = 250 * attempt;
        if (!transient || attempt === LEDGER_MAX_ATTEMPTS || budget - (now() - started) <= backoff) return 'failed';
        await sleep(backoff);
      }
      return 'failed';
    },
  };
}
