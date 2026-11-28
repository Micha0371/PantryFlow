import { createContext } from 'react';

// Set by FormFooter for the buttons inside it: a button calls it after laying out its label, with
// true when the label needs more than one line (KAN-44 phone session 2026-11-28).
export const FooterFitContext = createContext<((wrapped: boolean) => void) | null>(null);
