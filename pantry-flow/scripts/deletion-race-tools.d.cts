import type { ChildProcess, SpawnOptions } from 'node:child_process';
export const HOLD_BUDGET_MS: 4000;
export const HOLDER_LOCK_TIMEOUT_MS: 3000;
export const MARKER_WAIT_MS: 10000;
export type Blocked = { pid: number; query: string };
export type Blocker = { pid: number; app: string; state: string; ageMs: number; query: string };
export type SpawnLike = (command: string, args: string[], options: SpawnOptions) => ChildProcess;
export type Holder = {
  pid: number;
  label: string;
  output(): string;
  errors(): string;
  sqlstates(): string[];
  send(sql: string): void;
  commit(): Promise<string>;
  rollback(): Promise<void>;
  kill(): Promise<void>;
};
export function holderSql(label: string, statements: string): string;
export function openHolder(statements: string, options?: {
  label?: string; run?: SpawnLike; verbosity?: 'sqlstate' | 'verbose';
  query?: (sql: string) => string; markerMs?: number; sampleAfterMs?: number; closeMs?: number;
}): Promise<Holder>;
export const ADMISSION_PROBE: string;
export function assertRaceLocksFree(options?: {
  query?: (sql: string) => string; open?: typeof openHolder; ms?: number; sleep?: (ms: number) => Promise<void>;
}): Promise<void>;
export function maskQuery(text: string): string;
export function blockersOf(label: string, query?: (sql: string) => string): Blocker[];
export function blockedBehind(holderPid: number, query?: (sql: string) => string): Blocked[];
export function awaitBlocked(input: {
  holderPid: number; rpc: string; settled: () => boolean; ms?: number;
  query?: (sql: string) => string; sleep?: (ms: number) => Promise<void>;
}): Promise<number>;
export function gate(): { wait: Promise<void>; open(): void };
export function cancelBackend(pid: number, query?: (sql: string) => string): void;
export function terminateLabelled(labels: string[], query?: (sql: string) => string): void;
