import type { TranslationKey } from '@/lib/i18n/en';
import type { RecoveryRejection } from '@/lib/password-recovery';

// Every rejection that leaves a new-password form open maps to one text on the password field (no sign-out, no marker change).
// Shared by the reset and the change-password screens.
export const REJECTION_TEXT: Record<RecoveryRejection, TranslationKey> = {
  rejected_weak: 'err_password_unusable',
  rejected_weak_length: 'err_password_length',
  rejected_weak_pwned: 'err_password_pwned',
  rejected_weak_characters: 'err_password_characters',
  rejected_too_long: 'auth_password_too_long',
  rejected_same: 'reset_same_password',
  rejected_rate_limited: 'err_password_rate_limit',
  rejected_other: 'err_password_not_changed',
};
