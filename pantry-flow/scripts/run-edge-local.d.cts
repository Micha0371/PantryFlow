export const sinkPort: number;
export const issuer: string;
export function sinkHost(): string;
export function setAdmission(paused: boolean, run?: (args: string[], options: { input: string }) => { status: number | null }): void;
export function repauseAdmission(): void;
export function startEdge(): { stop: () => void; sinkPort: number; diagnostics: () => void };
export function admissionSql(paused: boolean): string;
