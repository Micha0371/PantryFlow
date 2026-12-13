import type { DeletionNotice } from './account-deletion';
import type { TranslationKey } from './i18n/en';

// The text for what the deletion service reports after a rejection or a failed attempt (spec 5.2 Rejected). Codes the app does not
// know read as "nothing was deleted", which is true for every Rejected code: the server proved the request was refused.
export function rejectedKey(code: string): TranslationKey {
  switch (code) {
    case 'not_fresh': case 'reauthenticate': case 'unauthenticated': return 'deletion_rejected_password';
    case 'in_progress': return 'deletion_rejected_in_progress';
    case 'rate_limited': return 'deletion_rejected_rate_limited';
    case 'ineligible': return 'deletion_rejected_ineligible';
    case 'try_later': case 'maintenance': return 'deletion_rejected_try_later';
    default: return 'deletion_rejected_not_deleted';
  }
}

export function noticeKey(notice: DeletionNotice): TranslationKey {
  switch (notice.kind) {
    case 'rejected': return rejectedKey(notice.code);
    case 'not_deleted': return 'deletion_not_deleted';
    case 'sign_in_failed': return 'deletion_err_sign_in';
    case 'password_rejected': return 'deletion_err_password';
    case 'marker_failed': return 'deletion_err_marker';
    // A ticket refusal is a rejection with a known code (rate limit, ineligible account); anything else is a failed start.
    case 'ticket_failed': {
      const key = rejectedKey(notice.code);
      return key === 'deletion_rejected_not_deleted' ? 'deletion_err_ticket' : key;
    }
    case 'not_available': return notice.reason === 'busy' ? 'deletion_not_available_busy' : 'deletion_not_available_reconcile';
  }
}

// After these a new attempt makes sense; after the others (ineligible, rate limit, in progress) it does not, until things change.
export function canTryAgain(notice: DeletionNotice): boolean {
  if (notice.kind === 'not_deleted') return true;
  if (notice.kind !== 'rejected') return false;
  return ['not_fresh', 'reauthenticate', 'unauthenticated', 'not_deleted', 'try_later', 'maintenance'].includes(notice.code);
}
