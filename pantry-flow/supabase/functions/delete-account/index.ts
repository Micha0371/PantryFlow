// Deno entry: routing and environment only. All behavior lives in handler.ts.
import { createAdapter } from './adapter.ts';
import { handle } from './handler.ts';
import { createLedger } from './ledger.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const adapter = createAdapter({ url: env('SUPABASE_URL'), serviceKey: env('SUPABASE_SERVICE_ROLE_KEY'), issuer: env('PF_PUBLIC_AUTH_ISSUER') });
const ledger = createLedger({
  fetch, url: env('PF_LEDGER_URL'), apiKey: env('PF_LEDGER_API_KEY'), from: env('PF_LEDGER_FROM'), to: env('PF_LEDGER_TO'),
});
const deps = {
  issuer: env('PF_PUBLIC_AUTH_ISSUER'), ...adapter, ledger, now: () => Date.now(),
  log: (fields: Record<string, unknown>) => console.log(JSON.stringify(fields)),
  // Post-decision ledger sends outlive the response where the runtime allows it; otherwise they are awaited.
  background: (promise: Promise<unknown>) => {
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil?(p: Promise<unknown>): void } }).EdgeRuntime;
    if (runtime?.waitUntil) { runtime.waitUntil(promise); return; }
    return promise.then(() => undefined);
  },
};

Deno.serve((request: Request) => handle(request, deps));
