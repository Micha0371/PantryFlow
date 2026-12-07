export const sinkPort: number;
export const issuer: string;
export function sinkHost(): string;
export function setAdmission(paused: boolean, run?: (args: string[], options: { input: string }) => { status: number | null }): void;
export function repauseAdmission(): void;
export function startEdge(): { stop: () => void; sinkPort: number; diagnostics: () => void };
export function admissionSql(paused: boolean): string;
export function readAdmission(run?: (args: string[], options: { input: string }) => { status: number | null; stdout?: string }): boolean;
export function runSession(options: {
  paused?: boolean;
  lock: { acquire: () => number; release: () => void };
  startSink: () => Promise<{ close: () => Promise<void> | void }>;
  startEdge: () => { stop: () => void };
  setAdmission: (paused: boolean) => void;
  readAdmission: () => boolean;
  wait: () => Promise<unknown>;
  guard?: (onRepeat: () => void) => () => void;
  log?: (line: string) => void;
}): Promise<number>;
