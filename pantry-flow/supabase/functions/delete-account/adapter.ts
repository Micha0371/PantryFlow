// Deno-only wiring: supabase-js service client, RPC envelopes and the jose JWT verifier.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.2.16';
import type { Claims, GetUserResult } from './auth.ts';
import type { Lookup, RpcEnvelope } from './protocol.ts';

// supabase-js repeats the key as "Authorization: Bearer <key>". The documented use of a secret key is the
// apikey header alone, so that exact copy is dropped. A user token (getUser) keeps its own Authorization.
export function apikeyOnlyFetch(key: string, base: typeof fetch): typeof fetch {
  if (!key.startsWith('sb_secret_')) return base;
  return (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.get('Authorization') !== `Bearer ${key}`) return base(input, init);
    headers.delete('Authorization');
    return base(input, { ...init, headers });
  };
}

export function createAdapter(env: { url: string; serviceKey: string; issuer: string }, baseFetch: typeof fetch = fetch) {
  const client = createClient(env.url, env.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: apikeyOnlyFetch(env.serviceKey, baseFetch) },
  });
  const jwks = createRemoteJWKSet(new URL(`${env.url}/auth/v1/.well-known/jwks.json`));
  return {
    // Asymmetric algorithms only: a shared-secret token must not verify against public keys.
    async verifyToken(token: string): Promise<Claims | null> {
      try {
        const { payload } = await jwtVerify(token, jwks, {
          issuer: env.issuer, audience: 'authenticated', clockTolerance: 60, algorithms: ['ES256', 'RS256', 'EdDSA'],
        });
        return payload as Claims;
      } catch { return null; }
    },
    async getUser(token: string): Promise<GetUserResult> {
      try {
        const { data, error } = await client.auth.getUser(token);
        if (error) return (error as { code?: string }).code === 'user_not_found' ? 'user_not_found' : null;
        return data.user ? { id: data.user.id } : null;
      } catch { return null; }
    },
    // Envelope is passed through unchanged; protocol.ts decides what it proves.
    async rpc(name: string, args: Record<string, unknown>): Promise<RpcEnvelope> {
      try {
        const { data, error } = await client.rpc(name, args);
        return { data, error: error ? { code: error.code, message: error.message, details: error.details } : null };
      } catch { return { data: null, error: { code: 'transport' } }; }
    },
    async getUserById(id: string): Promise<Lookup> {
      try {
        const { data, error } = await client.auth.admin.getUserById(id);
        if (error) return error.status === 404 || (error as { code?: string }).code === 'user_not_found' ? 'gone' : 'error';
        return data.user ? 'exists' : 'error';
      } catch { return 'error'; }
    },
  };
}
