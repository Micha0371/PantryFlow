// Resend transport for the deletion ledger (spec section 7). Plain fetch, injected, so Node tests
// can drive it; the body is serialized once so every attempt is byte-identical under one key.
import { LEDGER_MAX_ATTEMPTS, type LedgerMessage } from './protocol.ts';

export const DEFAULT_LEDGER_URL = 'https://api.resend.com/emails';
export type LedgerConfig = {
  fetch: typeof fetch; url?: string; apiKey?: string; from?: string; to?: string;
  sleep?: (ms: number) => Promise<void>; timeoutMs?: number;
};

export function createLedger(config: LedgerConfig) {
  const sleep = config.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  return {
    async send(message: LedgerMessage): Promise<'accepted' | 'failed'> {
      // Missing configuration is "not accepted": the caller then never dispatches.
      if (!config.apiKey || !config.from || !config.to) return 'failed';
      const body = JSON.stringify({ from: config.from, to: [config.to], subject: message.key, text: message.body });
      for (let attempt = 1; attempt <= LEDGER_MAX_ATTEMPTS; attempt++) {
        let status = 0;
        try {
          const response = await config.fetch(config.url || DEFAULT_LEDGER_URL, {
            method: 'POST', redirect: 'manual', body, signal: AbortSignal.timeout(config.timeoutMs ?? 10_000),
            headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.key },
          });
          status = response.status;
        } catch { status = 0; }
        if (status >= 200 && status < 300) return 'accepted';
        // Network error, 5xx and 409 (key still in flight) may succeed later; any other answer will not.
        const transient = status === 0 || status >= 500 || status === 409;
        if (!transient || attempt === LEDGER_MAX_ATTEMPTS) return 'failed';
        await sleep(250 * attempt);
      }
      return 'failed';
    },
  };
}
