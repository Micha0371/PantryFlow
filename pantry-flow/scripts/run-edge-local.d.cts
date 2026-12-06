export const sinkPort: number;
export const issuer: string;
export function sinkHost(): string;
export function setAdmission(paused: boolean): void;
export function repauseAdmission(): void;
export function startEdge(): { stop: () => void; sinkPort: number; diagnostics: () => void };
