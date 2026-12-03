import type { CredentialOp } from './auth-lifecycle';

// Where the app must be while a password reset is unfinished (package H1, spec 3.3). The tabs never render while a credential marker
// exists or the session is a recovery session, whatever else the session says.
//   'reset' - the reset route shows RecoveryPending or the FinalSignOut / cleanup progress;
//   'login' - the marker waits for a same-account sign-in (ReauthRequired);
//   null    - nothing is pending.
export type GateTarget = 'reset' | 'login' | null;

export function gateTarget(op: CredentialOp | null | undefined, recoverySession: boolean | undefined): GateTarget {
  if (op) return op.phase === 'reauth_required' ? 'login' : 'reset';
  return recoverySession ? 'reset' : null;
}
