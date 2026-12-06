export type LedgerRecord = { at: number; key: string; kind: string; user: string; request: string | null };
export const ledgerFile: string;
export function recordOf(rawBody: string, now?: number): LedgerRecord | null;
export function startLedgerSink(port: number, file?: string): Promise<{ port: number; close: () => Promise<void> }>;
export function readLedger(file?: string): LedgerRecord[];
