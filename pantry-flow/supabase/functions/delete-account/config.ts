// Pure configuration checks for the Edge entry point: no Deno globals, no imports.
export type ServiceKeyProblem = 'missing' | 'not_secret_key';

// The service client must run on a new-format secret key, never on the legacy JWT.
export function serviceKeyProblem(value: string): ServiceKeyProblem | null {
  if (value === '') return 'missing';
  return value.startsWith('sb_secret_') ? null : 'not_secret_key';
}
