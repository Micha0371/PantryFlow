import type { ChildProcess, SpawnOptions } from 'node:child_process';
export const HOLD_BUDGET_MS: 4000;
export type Blocked = { pid: number; query: string };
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
export function openHolder(statements: string, options?: { label?: string; run?: SpawnLike; verbosity?: 'sqlstate' | 'verbose' }): Promise<Holder>;
export function blockedBehind(holderPid: number, query?: (sql: string) => string): Blocked[];
export function awaitBlocked(input: {
  holderPid: number; rpc: string; settled: () => boolean; ms?: number;
  query?: (sql: string) => string; sleep?: (ms: number) => Promise<void>;
}): Promise<number>;
export function gate(): { wait: Promise<void>; open(): void };
export function cancelBackend(pid: number, query?: (sql: string) => string): void;
export function terminateLabelled(labels: string[], query?: (sql: string) => string): void;
